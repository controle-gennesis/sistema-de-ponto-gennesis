'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  List,
  Search,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import { MultiSelectSearchDropdown } from '@/components/ui/MultiSelectSearchDropdown';
import { AppSegmentedButton, AppSegmentedControl, AppTabButton } from '@/components/ui/AppTabButton';

/**
 * Visualização da Agenda de Pagamentos (cards, filtros, agenda e lista de títulos), usada no módulo
 * Agenda de Pagamentos e no Controle Gennesis. SOMENTE CONSULTA da consulta CONTASAPAGAR do TOTVS.
 * Nada aqui grava, edita ou exclui no TOTVS ou no Fluig. O TOTVS é lido às 02:00 e às 13:00
 * ou quando o usuário clica em Atualizar; a tela mostra a última leitura guardada no Conecta.
 */
export type AgendaPagamentosSnapshot = {
  fetchedAt: string | null;
  trigger: string | null;
  fetchedByName: string | null;
  rows: Record<string, unknown>[];
  rowCount: number;
  /** Cancelados no TOTVS (não aparecem na agenda). */
  canceladosOcultos?: number;
  lastError: string | null;
  lastErrorAt: string | null;
  atualizando: boolean;
};

/** Título a pagar já normalizado a partir das colunas da consulta. */
type Titulo = {
  id: string;
  /** Identifica o título no TOTVS: as linhas de rateio do mesmo título têm a mesma chave. */
  chave: string;
  vencimento: string | null; // YYYY-MM-DD
  valor: number;
  fornecedor: string;
  documento: string;
  centroCusto: string;
  natureza: string;
  filial: string;
  /** Polo da filial (coligada 1): DF, RS, RN, PB, GO. */
  polo: string;
  historico: string;
  /** Título já baixado no TOTVS (STATUSLAN 1 ou 3): fica fora dos valores em aberto. */
  pago: boolean;
  /** Data da baixa (YYYY-MM-DD), quando a consulta traz DATABAIXA. */
  dataBaixa: string | null;
  /** Parte desta linha (rateio) no valor baixado do título. */
  valorPago: number;
};

type Campo = 'vencimento' | 'valor' | 'fornecedor' | 'documento' | 'centroCusto' | 'natureza' | 'filial' | 'historico';

/** Nomes de coluna aceitos para cada campo, em ordem de preferência (comparação sem espaço/_/acento). */
const ALIASES: Record<Campo, string[]> = {
  vencimento: ['DATAVENCIMENTO', 'DTVENCIMENTO', 'VENCIMENTO', 'DATAVENC', 'DTVENC', 'DATAPREVBAIXA', 'DATAPAGAMENTO'],
  valor: [
    'SALDO', 'VALORSALDO', 'SALDOABERTO', 'VALORABERTO', 'VALOREMABERTO', 'VALORAPAGAR', 'VALORPAGAR',
    'VALORLIQUIDO', 'VALORORIGINAL', 'VALORTITULO', 'VALOR',
  ],
  fornecedor: [
    'NOMEFANTASIA', 'FORNECEDOR', 'NOMEFORNECEDOR', 'FORNECEDORNOME', 'NOMEFORN', 'NOMECFO', 'RAZAOSOCIAL', 'CLIENTEFORNECEDOR', 'CREDOR',
    'FAVORECIDO', 'NOME',
  ],
  documento: ['NUMERODOCUMENTO', 'DOCUMENTO', 'NUMDOCUMENTO', 'NUMDOC', 'NUMERODOC', 'NUMERO', 'IDLAN'],
  centroCusto: [
    'NOMECCUSTO', 'CENTROCUSTO', 'CENTRODECUSTO', 'NOMECENTROCUSTO', 'DESCCCUSTO', 'CCUSTO', 'CODCCUSTO', 'CONTRATO',
  ],
  natureza: [
    'NATUREZAORCAMENTARIA', 'NATUREZA', 'NATUREZAFINANCEIRA', 'DESCNATUREZA', 'NOMENATUREZA', 'DESCRICAONATUREZA', 'NOMETB1FLX', 'TB1FLX',
    'CODTB1FLX', 'CLASSIFICACAO',
  ],
  filial: ['NOMEFILIAL', 'FILIAL', 'CODFILIAL', 'NOMECOLIGADA', 'COLIGADA', 'CODCOLIGADA', 'EMPRESA'],
  historico: ['HISTORICO', 'OBSERVACAO', 'DESCRICAO', 'COMPLEMENTO'],
};

const ROTULO_CAMPO: Record<Campo, string> = {
  vencimento: 'Vencimento',
  valor: 'Valor',
  fornecedor: 'Fornecedor',
  documento: 'Documento',
  centroCusto: 'Centro de custo',
  natureza: 'Natureza',
  filial: 'Coligada / filial',
  historico: 'Histórico',
};

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

type Situacao = 'todos' | 'vencidos' | 'hoje' | 'semana';

const normKey = (k: string) =>
  k
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[\s_./-]/g, '');

/** Coluna da consulta usada para cada campo (a primeira que existir, na ordem dos aliases). */
function mapearColunas(rows: Record<string, unknown>[]): Partial<Record<Campo, string>> {
  const chaves = new Map<string, string>();
  for (const r of rows.slice(0, 50)) for (const k of Object.keys(r)) if (!chaves.has(normKey(k))) chaves.set(normKey(k), k);
  const out: Partial<Record<Campo, string>> = {};
  const usadas = new Set<string>();
  for (const campo of Object.keys(ALIASES) as Campo[]) {
    for (const alias of ALIASES[campo]) {
      const hit = chaves.get(alias);
      if (hit && !usadas.has(hit)) {
        out[campo] = hit;
        usadas.add(hit);
        break;
      }
    }
  }
  return out;
}

/** Polo de cada filial da coligada 1 (Gennesis). */
const POLO_POR_FILIAL: Record<string, string> = { '1': 'DF', '2': 'RS', '3': 'RN', '4': 'PB', '5': 'GO' };
const SEM_POLO = 'Sem polo';

function poloDe(coligada: string, filial: string): string {
  if (!filial) return SEM_POLO;
  if ((coligada === '' || coligada === '1') && POLO_POR_FILIAL[filial]) return POLO_POR_FILIAL[filial];
  return `Coligada ${coligada || '?'} · filial ${filial}`;
}

/** Primeira coluna da consulta que bate com um dos nomes (comparação sem espaço/_/acento). */
function colunaPor(rows: Record<string, unknown>[], aliases: string[]): string | undefined {
  const chaves = new Map<string, string>();
  for (const r of rows.slice(0, 50)) for (const k of Object.keys(r)) if (!chaves.has(normKey(k))) chaves.set(normKey(k), k);
  for (const a of aliases) {
    const hit = chaves.get(a);
    if (hit) return hit;
  }
  return undefined;
}

/** Título baixado: STATUSLAN 1 (baixado) ou 3 (baixado por acordo), ou situação "PAGO"/"BAIXADO". */
function linhaPaga(status: unknown, situacao: unknown, ativoCancelado: unknown): boolean {
  const st = String(status ?? '').trim();
  if (st === '1' || st === '3') return true;
  const s = `${texto(situacao)} ${texto(ativoCancelado)}`.toUpperCase();
  return /\bPAGO\b|\bBAIXADO\b/.test(s);
}

/** Quantidade de títulos distintos (as linhas de rateio de um título contam uma vez). */
const contar = (ts: { chave: string }[]) => new Set(ts.map((t) => t.chave)).size;

function numeroDe(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v ?? '').trim();
  if (!s) return 0;
  // "1.234,56" (pt-BR) ou "1234.56"
  const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : Number(s);
  return Number.isFinite(n) ? n : 0;
}

function dataDe(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

const texto = (v: unknown) => String(v ?? '').trim();

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function hojeYmd(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function somarDias(ymd: string, dias: number): string {
  const [a, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d + dias));
  return dt.toISOString().slice(0, 10);
}

const dataBr = (ymd: string | null) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '—');
const rotuloMes = (ym: string) => `${MESES[Number(ym.slice(5, 7)) - 1]}/${ym.slice(0, 4)}`;

export function fmtDataHora(iso: string | null): string {
  if (!iso) return 'Nunca';
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function opcoes(valores: string[]) {
  return [...new Set(valores.filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'pt-BR'))
    .map((v) => ({ value: v, label: v }));
}

type ColunaOrdem = 'baixa' | 'vencimento' | 'fornecedor' | 'documento' | 'centroCusto' | 'natureza' | 'historico' | 'valor';

/** Um título do TOTVS com as partes do rateio (centro de custo × natureza) agrupadas. */
type TituloAgrupado = {
  chave: string;
  vencimento: string | null;
  dataBaixa: string | null;
  fornecedor: string;
  documento: string;
  polo: string;
  historico: string;
  centros: string[];
  naturezas: string[];
  partes: { id: string; centroCusto: string; natureza: string; valor: number }[];
  valor: number;
};

const POR_PAGINA = 50;

function agruparTitulos(ts: Titulo[]): TituloAgrupado[] {
  const m = new Map<string, TituloAgrupado>();
  for (const t of ts) {
    let g = m.get(t.chave);
    if (!g) {
      g = {
        chave: t.chave,
        vencimento: t.vencimento,
        dataBaixa: t.dataBaixa,
        fornecedor: t.fornecedor,
        documento: t.documento,
        polo: t.polo,
        historico: t.historico,
        centros: [],
        naturezas: [],
        partes: [],
        valor: 0,
      };
      m.set(t.chave, g);
    }
    g.partes.push({ id: t.id, centroCusto: t.centroCusto, natureza: t.natureza, valor: t.valor });
    g.valor += t.valor;
    if (t.centroCusto && !g.centros.includes(t.centroCusto)) g.centros.push(t.centroCusto);
    if (t.natureza && !g.naturezas.includes(t.natureza)) g.naturezas.push(t.natureza);
  }
  return [...m.values()];
}

function diasEntre(de: string, ate: string): number {
  const [a1, m1, d1] = de.split('-').map(Number);
  const [a2, m2, d2] = ate.split('-').map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000);
}

function SituacaoBadge({ vencimento, hoje }: { vencimento: string | null; hoje: string }) {
  if (!vencimento) return <span className="text-xs text-gray-400">Sem vencimento</span>;
  const dias = diasEntre(vencimento, hoje);
  if (dias > 0)
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
        Vencido há {dias} dia{dias > 1 ? 's' : ''}
      </span>
    );
  if (dias === 0)
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
        Vence hoje
      </span>
    );
  return (
    <span className="inline-flex whitespace-nowrap rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
      A vencer em {-dias} dia{-dias > 1 ? 's' : ''}
    </span>
  );
}

/** Aba "Baixados": compara a data da baixa com o vencimento. */
function PagamentoBadge({ vencimento, dataBaixa }: { vencimento: string | null; dataBaixa: string | null }) {
  if (!vencimento || !dataBaixa) return <span className="text-xs text-gray-400">—</span>;
  const dias = diasEntre(vencimento, dataBaixa);
  if (dias > 0)
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
        Pago com {dias} dia{dias > 1 ? 's' : ''} de atraso
      </span>
    );
  if (dias === 0)
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
        Pago em dia
      </span>
    );
  return (
    <span className="inline-flex whitespace-nowrap rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
      Pago {-dias} dia{-dias > 1 ? 's' : ''} antes
    </span>
  );
}

const resumoLista = (itens: string[]) =>
  itens.length === 0 ? '—' : itens.length === 1 ? itens[0] : `${itens[0]} +${itens.length - 1}`;

/**
 * Aba "Títulos" (em aberto) ou "Baixados": um título por linha, com o rateio aberto ao clicar.
 * Em "Baixados" o valor de cada linha é o valor pago e a lista começa pela baixa mais recente.
 */
function ListaTitulos({ titulos, hoje, baixados = false }: { titulos: Titulo[]; hoje: string; baixados?: boolean }) {
  const [ordem, setOrdem] = useState<{ coluna: ColunaOrdem; asc: boolean }>({
    coluna: baixados ? 'baixa' : 'vencimento',
    asc: false,
  });
  const [pagina, setPagina] = useState(1);
  const [abertos, setAbertos] = useState<Set<string>>(new Set());

  const agrupados = useMemo(() => agruparTitulos(titulos), [titulos]);
  const ordenados = useMemo(() => {
    const dir = ordem.asc ? 1 : -1;
    const textoDe = (g: TituloAgrupado): string => {
      switch (ordem.coluna) {
        case 'fornecedor':
          return g.fornecedor;
        case 'documento':
          return g.documento;
        case 'centroCusto':
          return g.centros.join(' ');
        case 'natureza':
          return g.naturezas.join(' ');
        case 'historico':
          return g.historico;
        default:
          return '';
      }
    };
    return [...agrupados].sort((a, b) => {
      if (ordem.coluna === 'valor') return (a.valor - b.valor) * dir;
      if (ordem.coluna === 'vencimento' || ordem.coluna === 'baixa') {
        // Sem data sempre no fim.
        const da = ordem.coluna === 'baixa' ? a.dataBaixa : a.vencimento;
        const db = ordem.coluna === 'baixa' ? b.dataBaixa : b.vencimento;
        if (!da || !db) return da ? -1 : db ? 1 : 0;
        return da.localeCompare(db) * dir || b.valor - a.valor;
      }
      const ta = textoDe(a);
      const tb = textoDe(b);
      if (!ta || !tb) return ta ? -1 : tb ? 1 : 0;
      return ta.localeCompare(tb, 'pt-BR', { numeric: true }) * dir;
    });
  }, [agrupados, ordem]);

  const totalPaginas = Math.max(1, Math.ceil(ordenados.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const visiveis = ordenados.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA);
  const total = useMemo(() => agrupados.reduce((s, g) => s + g.valor, 0), [agrupados]);

  // Filtro mudou → volta para a primeira página.
  React.useEffect(() => setPagina(1), [titulos]);

  const ordenarPor = (coluna: ColunaOrdem) =>
    setOrdem((o) => (o.coluna === coluna ? { coluna, asc: !o.asc } : { coluna, asc: coluna !== 'valor' && coluna !== 'vencimento' && coluna !== 'baixa' }));
  const alternar = (chave: string) =>
    setAbertos((s) => {
      const n = new Set(s);
      if (n.has(chave)) n.delete(chave);
      else n.add(chave);
      return n;
    });

  const Cabecalho = ({ coluna, children, direita }: { coluna: ColunaOrdem; children: React.ReactNode; direita?: boolean }) => (
    <th className={`px-3 py-2 font-medium ${direita ? 'text-right' : 'text-left'}`}>
      <button
        type="button"
        onClick={() => ordenarPor(coluna)}
        className={`inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-gray-100 ${ordem.coluna === coluna ? 'text-gray-900 dark:text-gray-100' : ''}`}
      >
        {children}
        {ordem.coluna === coluna ? (
          ordem.asc ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-40" aria-hidden />
        )}
      </button>
    </th>
  );

  return (
    <div className="rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-400">
            <tr>
              <th className="w-8 px-2 py-2" aria-label="Rateio" />
              {baixados ? <Cabecalho coluna="baixa">Data da baixa</Cabecalho> : null}
              <Cabecalho coluna="vencimento">Vencimento</Cabecalho>
              <th className="px-3 py-2 text-left font-medium">Situação</th>
              <th className="px-3 py-2 text-left font-medium">Polo</th>
              <Cabecalho coluna="fornecedor">Fornecedor</Cabecalho>
              <Cabecalho coluna="documento">Documento</Cabecalho>
              <Cabecalho coluna="centroCusto">Centro de custo</Cabecalho>
              <Cabecalho coluna="natureza">Natureza</Cabecalho>
              <Cabecalho coluna="historico">Histórico</Cabecalho>
              <Cabecalho coluna="valor" direita>
                {baixados ? 'Valor pago' : 'Valor'}
              </Cabecalho>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {visiveis.length === 0 ? (
              <tr>
                <td colSpan={baixados ? 11 : 10} className="px-3 py-8 text-center text-gray-500 dark:text-gray-400">
                  {baixados ? 'Nenhum título baixado no mês com os filtros escolhidos.' : 'Nenhum título com os filtros escolhidos.'}
                </td>
              </tr>
            ) : null}
            {visiveis.map((g) => {
              const aberto = abertos.has(g.chave);
              const temRateio = g.partes.length > 1;
              return (
                <React.Fragment key={g.chave}>
                  <tr
                    className={`align-top text-gray-700 dark:text-gray-300 ${temRateio ? 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/40' : ''}`}
                    onClick={temRateio ? () => alternar(g.chave) : undefined}
                  >
                    <td className="px-2 py-2.5 text-gray-400">
                      {temRateio ? (
                        <ChevronRight
                          className={`h-4 w-4 transition-transform ${aberto ? 'rotate-90' : ''}`}
                          aria-label={aberto ? 'Fechar rateio' : 'Abrir rateio'}
                        />
                      ) : null}
                    </td>
                    {baixados ? (
                      <td className="whitespace-nowrap px-3 py-2.5 font-medium tabular-nums text-gray-900 dark:text-gray-100">
                        {dataBr(g.dataBaixa)}
                      </td>
                    ) : null}
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{dataBr(g.vencimento)}</td>
                    <td className="px-3 py-2.5">
                      {baixados ? (
                        <PagamentoBadge vencimento={g.vencimento} dataBaixa={g.dataBaixa} />
                      ) : (
                        <SituacaoBadge vencimento={g.vencimento} hoje={hoje} />
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">{g.polo}</td>
                    <td className="min-w-[12rem] px-3 py-2.5 font-medium text-gray-900 dark:text-gray-100">
                      {g.fornecedor || 'Sem fornecedor'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">{g.documento || '—'}</td>
                    <td className="min-w-[10rem] px-3 py-2.5" title={g.centros.join('\n')}>
                      {resumoLista(g.centros)}
                    </td>
                    <td className="min-w-[10rem] px-3 py-2.5" title={g.naturezas.join('\n')}>
                      {resumoLista(g.naturezas)}
                    </td>
                    <td className="min-w-[16rem] max-w-md px-3 py-2.5 text-xs text-gray-500 dark:text-gray-400">
                      <span className="line-clamp-2" title={g.historico}>
                        {g.historico || '—'}
                      </span>
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums ${
                        baixados ? 'text-emerald-700 dark:text-emerald-300' : 'text-gray-900 dark:text-gray-100'
                      }`}
                    >
                      {brl(g.valor)}
                    </td>
                  </tr>
                  {aberto
                    ? g.partes.map((pt) => (
                        <tr key={pt.id} className="bg-gray-50/70 text-xs text-gray-600 dark:bg-gray-900/30 dark:text-gray-400">
                          <td />
                          <td colSpan={baixados ? 6 : 5} className="px-3 py-1.5 text-right text-gray-400">
                            Rateio
                          </td>
                          <td className="px-3 py-1.5">{pt.centroCusto || '—'}</td>
                          <td className="px-3 py-1.5">{pt.natureza || '—'}</td>
                          <td />
                          <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{brl(pt.valor)}</td>
                        </tr>
                      ))
                    : null}
                </React.Fragment>
              );
            })}
          </tbody>
          <tfoot className="border-t border-gray-200 text-sm dark:border-gray-700">
            <tr>
              <td colSpan={baixados ? 10 : 9} className="px-3 py-2.5 text-right font-medium text-gray-600 dark:text-gray-300">
                {baixados ? 'Total pago' : 'Total'} · {agrupados.length.toLocaleString('pt-BR')} título(s)
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold tabular-nums text-gray-900 dark:text-gray-100">
                {brl(total)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {totalPaginas > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 px-4 py-3 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
          <span>
            {((paginaAtual - 1) * POR_PAGINA + 1).toLocaleString('pt-BR')}–
            {Math.min(paginaAtual * POR_PAGINA, ordenados.length).toLocaleString('pt-BR')} de{' '}
            {ordenados.length.toLocaleString('pt-BR')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPagina(paginaAtual - 1)}
              disabled={paginaAtual <= 1}
              className="rounded-lg border border-gray-300 p-1.5 text-gray-600 hover:bg-gray-50 disabled:opacity-40 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
              aria-label="Página anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span>
              Página {paginaAtual} de {totalPaginas}
            </span>
            <button
              type="button"
              onClick={() => setPagina(paginaAtual + 1)}
              disabled={paginaAtual >= totalPaginas}
              className="rounded-lg border border-gray-300 p-1.5 text-gray-600 hover:bg-gray-50 disabled:opacity-40 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
              aria-label="Próxima página"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Cards, filtros, agenda do mês e lista de títulos a partir das linhas da consulta CONTASAPAGAR. */
export function AgendaPagamentosView({
  rows: rowsProp,
  isLoading,
  canceladosOcultos = 0,
  diagnostico = true,
}: {
  rows: Record<string, unknown>[] | undefined;
  isLoading: boolean;
  /** Títulos cancelados no TOTVS que ficaram fora da agenda. */
  canceladosOcultos?: number;
  /** Mostra o quadro "Colunas da consulta usadas". */
  diagnostico?: boolean;
}) {
  const hoje = hojeYmd();
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null);
  const [situacao, setSituacao] = useState<Situacao>('todos');
  const [fornecedores, setFornecedores] = useState<string[]>([]);
  const [centros, setCentros] = useState<string[]>([]);
  const [naturezas, setNaturezas] = useState<string[]>([]);
  const [polos, setPolos] = useState<string[]>([]);
  const [busca, setBusca] = useState('');
  const [aba, setAba] = useState<'agenda' | 'titulos' | 'baixados'>('agenda');

  const rows = useMemo(() => rowsProp ?? [], [rowsProp]);
  const colunas = useMemo(() => mapearColunas(rows), [rows]);
  /**
   * A consulta traz uma linha por rateio (centro de custo × natureza), repetindo o saldo do título em todas.
   * Cada linha vale a sua parte do rateio, proporcional ao saldo em aberto; sem rateio, vale o saldo.
   */
  const colRateio = useMemo(
    () => ({
      rateado: colunaPor(rows, ['VALORRATEADOCC', 'VALORRATEADO', 'VALORRATEIO']),
      original: colunaPor(rows, ['VALORORIGINAL', 'VALORTITULO']),
      idlan: colunaPor(rows, ['IDLAN']),
      coligada: colunaPor(rows, ['CODCOLIGADA', 'COLIGADA']),
      codFilial: colunaPor(rows, ['CODFILIAL']),
    }),
    [rows]
  );
  /** Colunas da baixa: com elas a agenda separa os títulos pagos e mostra o valor pago em cada dia. */
  const colBaixa = useMemo(
    () => ({
      status: colunaPor(rows, ['STATUSLAN']),
      situacao: colunaPor(rows, ['SITUACAO']),
      ativoCancelado: colunaPor(rows, ['ATIVOCANCELADO']),
      data: colunaPor(rows, ['DATABAIXA', 'DTBAIXA', 'DATAPAGAMENTOEFETIVO']),
      valor: colunaPor(rows, ['VALORBAIXADO', 'VALORPAGO']),
    }),
    [rows]
  );
  const titulos = useMemo<Titulo[]>(
    () =>
      rows.map((r, i) => {
        const saldo = colunas.valor ? numeroDe(r[colunas.valor]) : 0;
        const rateadoBruto = colRateio.rateado ? r[colRateio.rateado] : null;
        const temRateio = rateadoBruto != null && String(rateadoBruto).trim() !== '';
        const original = colRateio.original ? numeroDe(r[colRateio.original]) : 0;
        const valor = temRateio
          ? original > 0
            ? numeroDe(rateadoBruto) * (saldo / original)
            : numeroDe(rateadoBruto)
          : saldo;
        const pago = linhaPaga(
          colBaixa.status ? r[colBaixa.status] : null,
          colBaixa.situacao ? r[colBaixa.situacao] : null,
          colBaixa.ativoCancelado ? r[colBaixa.ativoCancelado] : null
        );
        const baixado = colBaixa.valor ? numeroDe(r[colBaixa.valor]) : 0;
        // O valor baixado também é dividido pelo rateio, como o saldo.
        const valorPago = temRateio && original > 0 ? numeroDe(rateadoBruto) * (baixado / original) : baixado;
        const idlan = colRateio.idlan ? texto(r[colRateio.idlan]) : '';
        return {
        id: String(i),
        chave: idlan ? `${colRateio.coligada ? texto(r[colRateio.coligada]) : ''}-${idlan}` : `linha-${i}`,
        vencimento: colunas.vencimento ? dataDe(r[colunas.vencimento]) : null,
        valor,
        fornecedor: colunas.fornecedor ? texto(r[colunas.fornecedor]) : '',
        documento: colunas.documento ? texto(r[colunas.documento]) : '',
        centroCusto: colunas.centroCusto ? texto(r[colunas.centroCusto]) : '',
        natureza: colunas.natureza ? texto(r[colunas.natureza]) : '',
        filial: colunas.filial ? texto(r[colunas.filial]) : '',
        polo: colRateio.codFilial
          ? poloDe(colRateio.coligada ? texto(r[colRateio.coligada]) : '', texto(r[colRateio.codFilial]))
          : SEM_POLO,
        historico: colunas.historico ? texto(r[colunas.historico]) : '',
        pago,
        dataBaixa: colBaixa.data ? dataDe(r[colBaixa.data]) : null,
        valorPago,
        };
      }),
    [rows, colunas, colRateio, colBaixa]
  );

  const opFornecedor = useMemo(() => opcoes(titulos.map((t) => t.fornecedor)), [titulos]);
  const opCentro = useMemo(() => opcoes(titulos.map((t) => t.centroCusto)), [titulos]);
  const opNatureza = useMemo(() => opcoes(titulos.map((t) => t.natureza)), [titulos]);
  const opPolo = useMemo(() => opcoes(titulos.map((t) => t.polo)), [titulos]);

  const fim7 = somarDias(hoje, 7);
  /** Filtros de cadastro (polo, fornecedor, CC, natureza, busca) — valem para tudo, abertos e pagos. */
  const filtradosTodos = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return titulos.filter((t) => {
      if (polos.length && !polos.includes(t.polo)) return false;
      if (fornecedores.length && !fornecedores.includes(t.fornecedor)) return false;
      if (centros.length && !centros.includes(t.centroCusto)) return false;
      if (naturezas.length && !naturezas.includes(t.natureza)) return false;
      if (termo) {
        const alvo = `${t.fornecedor} ${t.documento} ${t.historico} ${t.centroCusto} ${t.natureza} ${t.polo}`.toLowerCase();
        if (!alvo.includes(termo)) return false;
      }
      return true;
    });
  }, [titulos, polos, fornecedores, centros, naturezas, busca]);
  /** Em aberto: tudo o que não foi baixado (cards, valores do calendário e aba Títulos). */
  const filtrados = useMemo(() => filtradosTodos.filter((t) => !t.pago), [filtradosTodos]);
  /** Baixas com data: pagamento integral ou parcial, contado no dia da baixa. */
  const pagos = useMemo(
    () => filtradosTodos.filter((t) => !!t.dataBaixa && t.valorPago > 0),
    [filtradosTodos]
  );
  const pagoPorDia = useMemo(() => {
    const m = new Map<string, { valor: number; chaves: Set<string> }>();
    for (const t of pagos) {
      const a = m.get(t.dataBaixa!) ?? { valor: 0, chaves: new Set<string>() };
      a.valor += t.valorPago;
      a.chaves.add(t.chave);
      m.set(t.dataBaixa!, a);
    }
    return m;
  }, [pagos]);
  /** Aba "Baixados": baixas do mês escolhido, com o valor pago no lugar do saldo. */
  const baixadosDoMes = useMemo(
    () => pagos.filter((t) => t.dataBaixa!.startsWith(mes)).map((t) => ({ ...t, valor: t.valorPago })),
    [pagos, mes]
  );
  const pagoNoMes = useMemo(() => {
    const doMes = pagos.filter((t) => t.dataBaixa!.startsWith(mes));
    return { valor: doMes.reduce((s, t) => s + t.valorPago, 0), qtd: contar(doMes) };
  }, [pagos, mes]);

  const naSituacao = useMemo(
    () =>
      filtrados.filter((t) => {
        if (situacao === 'todos') return true;
        if (!t.vencimento) return false;
        if (situacao === 'vencidos') return t.vencimento < hoje;
        if (situacao === 'hoje') return t.vencimento === hoje;
        return t.vencimento >= hoje && t.vencimento <= fim7;
      }),
    [filtrados, situacao, hoje, fim7]
  );

  const soma = (ts: Titulo[]) => ts.reduce((s, t) => s + t.valor, 0);
  const indicadores = useMemo(() => {
    const vencidos = filtrados.filter((t) => t.vencimento && t.vencimento < hoje);
    const venceHoje = filtrados.filter((t) => t.vencimento === hoje);
    const semana = filtrados.filter((t) => t.vencimento && t.vencimento >= hoje && t.vencimento <= fim7);
    const doMes = naSituacao.filter((t) => t.vencimento?.startsWith(mes));
    const porFornecedor = new Map<string, number>();
    for (const t of doMes) porFornecedor.set(t.fornecedor || 'Sem fornecedor', (porFornecedor.get(t.fornecedor || 'Sem fornecedor') ?? 0) + t.valor);
    const maior = [...porFornecedor.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      total: soma(filtrados),
      qtdTotal: contar(filtrados),
      vencido: soma(vencidos),
      qtdVencido: contar(vencidos),
      hoje: soma(venceHoje),
      qtdHoje: contar(venceHoje),
      semana: soma(semana),
      qtdSemana: contar(semana),
      mes: soma(doMes),
      qtdMes: contar(doMes),
      maior,
    };
  }, [filtrados, naSituacao, hoje, fim7, mes]);

  /** Total e quantidade por dia (considera filtros e situação). */
  const porDia = useMemo(() => {
    const m = new Map<string, { valor: number; qtd: number; chaves: Set<string> }>();
    for (const t of naSituacao) {
      if (!t.vencimento) continue;
      const a = m.get(t.vencimento) ?? { valor: 0, qtd: 0, chaves: new Set<string>() };
      a.valor += t.valor;
      a.chaves.add(t.chave);
      a.qtd = a.chaves.size;
      m.set(t.vencimento, a);
    }
    return m;
  }, [naSituacao]);

  // Grade do mês (domingo a sábado).
  const grade = useMemo(() => {
    const [a, m] = mes.split('-').map(Number);
    const primeiro = new Date(Date.UTC(a, m - 1, 1));
    const diasNoMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
    const celulas: (string | null)[] = Array(primeiro.getUTCDay()).fill(null);
    for (let d = 1; d <= diasNoMes; d++) celulas.push(`${mes}-${String(d).padStart(2, '0')}`);
    while (celulas.length % 7 !== 0) celulas.push(null);
    return celulas;
  }, [mes]);
  const maiorDoMes = useMemo(
    () => Math.max(0, ...grade.map((d) => (d ? porDia.get(d)?.valor ?? 0 : 0))),
    [grade, porDia]
  );

  const titulosDoDia = useMemo(
    () => (diaSelecionado ? naSituacao.filter((t) => t.vencimento === diaSelecionado).sort((x, y) => y.valor - x.valor) : []),
    [diaSelecionado, naSituacao]
  );
  const pagosDoDia = useMemo(
    () => (diaSelecionado ? pagos.filter((t) => t.dataBaixa === diaSelecionado).sort((x, y) => y.valorPago - x.valorPago) : []),
    [diaSelecionado, pagos]
  );

  const mudarMes = (delta: number) => {
    const [a, m] = mes.split('-').map(Number);
    const dt = new Date(Date.UTC(a, m - 1 + delta, 1));
    setMes(dt.toISOString().slice(0, 7));
    setDiaSelecionado(null);
  };

  const temFiltro =
    situacao !== 'todos' || polos.length > 0 || fornecedores.length > 0 || centros.length > 0 || naturezas.length > 0 || !!busca.trim();
  const limparFiltros = () => {
    setSituacao('todos');
    setFornecedores([]);
    setCentros([]);
    setNaturezas([]);
    setPolos([]);
    setBusca('');
  };

  const camposFaltando = rows.length > 0 ? (['vencimento', 'valor'] as Campo[]).filter((c) => !colunas[c]) : [];
  const semVencimento = titulos.filter((t) => !t.pago && !t.vencimento).length;

  return (
    <div className="space-y-6">
          {camposFaltando.length > 0 ? (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                Não foi possível reconhecer a coluna de {camposFaltando.map((c) => ROTULO_CAMPO[c].toLowerCase()).join(' e ')} na
                consulta CONTASAPAGAR. Colunas recebidas: {Object.keys(rows[0] ?? {}).join(', ')}.
              </p>
            </div>
          ) : null}

          {/* Indicadores */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            <FilterStatCard
              label="Total a pagar"
              count={brl(indicadores.total)}
              subtitle={`${indicadores.qtdTotal.toLocaleString('pt-BR')} título(s)`}
              icon={Wallet}
              iconBg="bg-sky-50 dark:bg-sky-950/40"
              iconColor="text-sky-600 dark:text-sky-400"
              loading={isLoading}
            />
            <FilterStatCard
              label="Vencido"
              count={brl(indicadores.vencido)}
              subtitle={`${indicadores.qtdVencido.toLocaleString('pt-BR')} título(s) antes de hoje`}
              icon={AlertTriangle}
              iconBg="bg-red-50 dark:bg-red-950/40"
              iconColor="text-red-600 dark:text-red-400"
              loading={isLoading}
              isActive={situacao === 'vencidos'}
              onClick={() => setSituacao((s) => (s === 'vencidos' ? 'todos' : 'vencidos'))}
            />
            <FilterStatCard
              label="Vence hoje"
              count={brl(indicadores.hoje)}
              subtitle={`${indicadores.qtdHoje.toLocaleString('pt-BR')} título(s) · ${dataBr(hoje)}`}
              icon={CalendarClock}
              iconBg="bg-amber-50 dark:bg-amber-950/40"
              iconColor="text-amber-600 dark:text-amber-400"
              loading={isLoading}
              isActive={situacao === 'hoje'}
              onClick={() => setSituacao((s) => (s === 'hoje' ? 'todos' : 'hoje'))}
            />
            <FilterStatCard
              label="Próximos 7 dias"
              count={brl(indicadores.semana)}
              subtitle={`${indicadores.qtdSemana.toLocaleString('pt-BR')} título(s) até ${dataBr(fim7)}`}
              icon={CalendarDays}
              iconBg="bg-violet-50 dark:bg-violet-950/40"
              iconColor="text-violet-600 dark:text-violet-400"
              loading={isLoading}
              isActive={situacao === 'semana'}
              onClick={() => setSituacao((s) => (s === 'semana' ? 'todos' : 'semana'))}
            />
            <FilterStatCard
              label={`No mês · ${rotuloMes(mes)}`}
              count={brl(indicadores.mes)}
              subtitle={`${indicadores.qtdMes.toLocaleString('pt-BR')} título(s)`}
              icon={FileText}
              iconBg="bg-emerald-50 dark:bg-emerald-950/40"
              iconColor="text-emerald-600 dark:text-emerald-400"
              loading={isLoading}
            />
            <FilterStatCard
              label="Maior credor do mês"
              count={indicadores.maior ? brl(indicadores.maior[1]) : '—'}
              subtitle={indicadores.maior ? indicadores.maior[0] : 'Sem títulos no mês'}
              icon={TrendingUp}
              iconBg="bg-rose-50 dark:bg-rose-950/40"
              iconColor="text-rose-600 dark:text-rose-400"
              loading={isLoading}
            />
          </div>

          {/* Filtros */}
          <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <AppSegmentedControl aria-label="Situação do vencimento">
                {(
                  [
                    ['todos', 'Todos'],
                    ['vencidos', 'Vencidos'],
                    ['hoje', 'Hoje'],
                    ['semana', 'Próximos 7 dias'],
                  ] as const
                ).map(([id, label]) => (
                  <AppSegmentedButton key={id} active={situacao === id} onClick={() => setSituacao(id)}>
                    {label}
                  </AppSegmentedButton>
                ))}
              </AppSegmentedControl>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
                <input
                  type="search"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar documento, fornecedor, histórico…"
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <MultiSelectSearchDropdown
                label="Polo"
                options={opPolo}
                selected={polos}
                onChange={setPolos}
                placeholder="Todos os polos"
                disabled={opPolo.length === 0}
              />
              <MultiSelectSearchDropdown
                label="Fornecedor"
                options={opFornecedor}
                selected={fornecedores}
                onChange={setFornecedores}
                placeholder="Todos os fornecedores"
                disabled={!colunas.fornecedor}
              />
              <MultiSelectSearchDropdown
                label="Centro de custo"
                options={opCentro}
                selected={centros}
                onChange={setCentros}
                placeholder="Todos os centros de custo"
                disabled={!colunas.centroCusto}
              />
              <MultiSelectSearchDropdown
                label="Natureza"
                options={opNatureza}
                selected={naturezas}
                onChange={setNaturezas}
                placeholder="Todas as naturezas"
                disabled={!colunas.natureza}
              />
            </div>
            {temFiltro ? (
              <button
                type="button"
                onClick={limparFiltros}
                className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline dark:text-red-300"
              >
                <X className="h-3.5 w-3.5" aria-hidden /> Limpar filtros
              </button>
            ) : null}
          </div>

          <nav aria-label="Visualização" role="tablist" className="flex justify-center gap-2">
            <AppTabButton
              active={aba === 'agenda'}
              onClick={() => setAba('agenda')}
              className="flex items-center gap-2 px-3 py-2 text-sm font-medium"
            >
              <CalendarDays className="h-4 w-4" aria-hidden /> Agenda
            </AppTabButton>
            <AppTabButton
              active={aba === 'titulos'}
              onClick={() => setAba('titulos')}
              className="flex items-center gap-2 px-3 py-2 text-sm font-medium"
            >
              <List className="h-4 w-4" aria-hidden /> Títulos
            </AppTabButton>
            <AppTabButton
              active={aba === 'baixados'}
              onClick={() => setAba('baixados')}
              className="flex items-center gap-2 px-3 py-2 text-sm font-medium"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Baixados
            </AppTabButton>
          </nav>

          {aba === 'titulos' ? <ListaTitulos titulos={naSituacao} hoje={hoje} /> : null}

          {aba === 'baixados' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-700 dark:bg-gray-800">
                <button
                  type="button"
                  onClick={() => mudarMes(-1)}
                  className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                  aria-label="Mês anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="text-center">
                  <p className="text-xl font-semibold text-gray-900 dark:text-gray-100">Baixados em {rotuloMes(mes)}</p>
                  <p className="text-sm text-emerald-700 dark:text-emerald-300">
                    Pago no mês: {brl(pagoNoMes.valor)} em {pagoNoMes.qtd.toLocaleString('pt-BR')} título(s)
                    {mes !== hoje.slice(0, 7) ? (
                      <button
                        type="button"
                        onClick={() => setMes(hoje.slice(0, 7))}
                        className="ml-2 font-medium text-red-700 hover:underline dark:text-red-300"
                      >
                        ir para o mês atual
                      </button>
                    ) : null}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Pela data da baixa no TOTVS; os filtros de cima também valem aqui.</p>
                </div>
                <button
                  type="button"
                  onClick={() => mudarMes(1)}
                  className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                  aria-label="Próximo mês"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <ListaTitulos titulos={baixadosDoMes} hoje={hoje} baixados />
            </div>
          ) : null}

          {/* Agenda do mês */}
          {aba === 'agenda' ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800 xl:col-span-2">
              <div className="mb-3 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => mudarMes(-1)}
                  className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                  aria-label="Mês anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="text-center">
                  <p className="text-xl font-semibold text-gray-900 dark:text-gray-100">{rotuloMes(mes)}</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {brl(indicadores.mes)} em {indicadores.qtdMes.toLocaleString('pt-BR')} título(s)
                    {/* Só títulos em aberto: o que vence no mês e o que já venceu e não foi pago (baixados ficam fora). */}
                    {' '}(a pagar + vencidos não pagos)
                    {pagoNoMes.valor > 0 ? (
                      <span className="text-emerald-700 dark:text-emerald-300">
                        {' '}· pago no mês {brl(pagoNoMes.valor)} ({pagoNoMes.qtd.toLocaleString('pt-BR')})
                      </span>
                    ) : null}
                    {mes !== hoje.slice(0, 7) ? (
                      <button
                        type="button"
                        onClick={() => {
                          setMes(hoje.slice(0, 7));
                          setDiaSelecionado(null);
                        }}
                        className="ml-2 font-medium text-red-700 hover:underline dark:text-red-300"
                      >
                        ir para hoje
                      </button>
                    ) : null}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => mudarMes(1)}
                  className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                  aria-label="Próximo mês"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1.5 text-center text-sm font-semibold uppercase text-gray-500 dark:text-gray-400">
                {DIAS_SEMANA.map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {grade.map((dia, i) => {
                  if (!dia) return <div key={`v${i}`} className="min-h-[7rem] rounded-lg bg-gray-50/60 dark:bg-gray-900/30" />;
                  const info = porDia.get(dia);
                  const vencido = dia < hoje && !!info;
                  const ehHoje = dia === hoje;
                  const selecionado = dia === diaSelecionado;
                  const intensidade = info && maiorDoMes > 0 ? 0.08 + 0.42 * (info.valor / maiorDoMes) : 0;
                  // Valor pago no dia (data da baixa), só nos dias que já passaram e em hoje.
                  const pagoDia = dia <= hoje ? pagoPorDia.get(dia) : undefined;
                  return (
                    <button
                      key={dia}
                      type="button"
                      onClick={() => setDiaSelecionado(selecionado ? null : dia)}
                      className={`flex min-h-[7rem] flex-col items-stretch rounded-lg border p-2 text-left transition-colors ${
                        selecionado
                          ? 'border-red-500 ring-2 ring-red-500/40'
                          : ehHoje
                            ? 'border-amber-400'
                            : 'border-gray-200 hover:border-gray-400 dark:border-gray-700 dark:hover:border-gray-500'
                      }`}
                      style={
                        info
                          ? { backgroundColor: vencido ? `rgba(239,68,68,${intensidade})` : `rgba(14,165,233,${intensidade})` }
                          : undefined
                      }
                    >
                      <span className="flex items-start justify-between gap-1">
                        <span
                          className={`shrink-0 text-sm font-semibold ${
                            ehHoje ? 'text-amber-600 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400'
                          }`}
                        >
                          {Number(dia.slice(8, 10))}
                          {ehHoje ? ' · hoje' : ''}
                        </span>
                        {pagoDia ? (
                          <span
                            className="min-w-0 truncate rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200"
                            title={`Pago neste dia: ${brl(pagoDia.valor)} em ${pagoDia.chaves.size} título(s)`}
                          >
                            Pago {brl(pagoDia.valor)}
                          </span>
                        ) : null}
                      </span>
                      {info ? (
                        <span className="mt-auto">
                          <span
                            className={`block truncate text-sm font-bold tabular-nums sm:text-base ${
                              vencido ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-gray-100'
                            }`}
                            title={brl(info.valor)}
                          >
                            {brl(info.valor)}
                          </span>
                          <span className="block text-xs text-gray-600 dark:text-gray-300">
                            {info.qtd} título{info.qtd > 1 ? 's' : ''}
                          </span>
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500 dark:text-gray-400">
                <span className="inline-flex items-center gap-1">
                  <span className="h-3 w-3 rounded bg-sky-400/60" /> a pagar (cor mais forte = valor maior)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-3 w-3 rounded bg-red-400/60" /> vencido
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-3 w-3 rounded border-2 border-amber-400" /> hoje
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-3 w-3 rounded bg-emerald-400/70" /> pago no dia (canto superior direito)
                </span>
              </p>
            </div>

            {/* Títulos do dia */}
            <div className="flex max-h-[44rem] flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
              <div className="border-b border-gray-200 px-4 py-3 dark:border-gray-700">
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {diaSelecionado ? `Pagamentos de ${dataBr(diaSelecionado)}` : 'Pagamentos do dia'}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {diaSelecionado
                    ? `${brl(soma(titulosDoDia))} em ${contar(titulosDoDia)} título(s) em aberto`
                    : 'Clique em um dia da agenda para ver os títulos.'}
                </p>
                {pagosDoDia.length > 0 ? (
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    Pago neste dia: {brl(pagosDoDia.reduce((s, t) => s + t.valorPago, 0))} em {contar(pagosDoDia)} título(s)
                  </p>
                ) : null}
              </div>
              <ul className="flex-1 divide-y divide-gray-100 overflow-y-auto dark:divide-gray-700">
                {titulosDoDia.map((t) => (
                  <li key={t.id} className="px-4 py-2.5 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 font-medium text-gray-900 dark:text-gray-100">{t.fornecedor || 'Sem fornecedor'}</p>
                      <p className="shrink-0 font-semibold tabular-nums text-gray-900 dark:text-gray-100">{brl(t.valor)}</p>
                    </div>
                    <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                      {[t.documento && `Doc. ${t.documento}`, t.polo !== SEM_POLO && `Polo ${t.polo}`, t.centroCusto, t.natureza].filter(Boolean).join(' · ')}
                    </p>
                    {t.historico ? <p className="mt-0.5 text-xs italic text-gray-500 dark:text-gray-400">{t.historico}</p> : null}
                  </li>
                ))}
                {pagosDoDia.length > 0 ? (
                  <li className="bg-emerald-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                    Pagos neste dia
                  </li>
                ) : null}
                {pagosDoDia.map((t) => (
                  <li key={`pago-${t.id}`} className="px-4 py-2.5 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 font-medium text-gray-900 dark:text-gray-100">{t.fornecedor || 'Sem fornecedor'}</p>
                      <p className="shrink-0 font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">{brl(t.valorPago)}</p>
                    </div>
                    <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                      {[
                        t.documento && `Doc. ${t.documento}`,
                        t.vencimento && `Venc. ${dataBr(t.vencimento)}`,
                        t.polo !== SEM_POLO && `Polo ${t.polo}`,
                        t.centroCusto,
                        t.natureza,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {t.historico ? <p className="mt-0.5 text-xs italic text-gray-500 dark:text-gray-400">{t.historico}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          ) : null}

          {diagnostico && rows.length > 0 ? (
            <details className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-xs text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400">
              <summary className="cursor-pointer font-medium">Colunas da consulta usadas</summary>
              <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
                {(Object.keys(ROTULO_CAMPO) as Campo[]).map((c) => (
                  <li key={c}>
                    {ROTULO_CAMPO[c]}: <span className="font-mono">{colunas[c] ?? 'não encontrada'}</span>
                  </li>
                ))}
              </ul>
              {semVencimento > 0 ? <p className="mt-2">{semVencimento} título(s) sem data de vencimento.</p> : null}
              {canceladosOcultos ? (
                <p className="mt-2">
                  {canceladosOcultos.toLocaleString('pt-BR')} título(s) cancelado(s) no TOTVS não aparecem na agenda.
                </p>
              ) : null}
            </details>
          ) : null}
    </div>
  );
}
