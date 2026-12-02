'use client';

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Filter, Lock, LockOpen } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { Checkbox, TableCheckbox } from '@/components/ui/Checkbox';
import { TabelaJanelaSpacer } from './useOrcamentoTabelaJanela';
import {
  gradeTableCls,
  gradeTableRowTrCls,
  gradeTableViewportCls,
  gradeThStickyCls,
  gradeTituloSubtituloRowTrCls,
} from './orcamentoGradeCellClasses';

/** Cor da faixa de serviço/subtítulo, a mesma da grade do orçamento. */
export type FaixaDetalhado = { className: string; style?: React.CSSProperties };

/** Estado da caixa de uma composição: todos, nenhum ou parte dos insumos com desconto. */
export type MarcacaoDesconto = 'todos' | 'nenhum' | 'parcial';

export type LinhaOrcamentoDetalhado =
  | {
      kind: 'titulo' | 'subtitulo';
      key: string;
      numero: string;
      texto: string;
      semDesconto: number;
      desconto: number;
    }
  | {
      kind: 'composicao';
      key: string;
      item: string;
      codigo: string;
      banco: string;
      descricao: string;
      und: string;
      quant: number;
      valorUnit: number;
      semDesconto: number;
      desconto: number;
      marcacao: MarcacaoDesconto;
      /** Chaves que a caixa da composição liga/desliga (insumos, ou a própria composição sem analítico). */
      chaves: string[];
      /** Valor digitado à mão na aba Orçamento: o desconto do detalhado não muda essa linha. */
      temValorDigitado: boolean;
    }
  | {
      kind: 'insumo';
      key: string;
      item: string;
      codigo: string;
      banco: string;
      descricao: string;
      und: string;
      quant: number;
      valorUnit: number;
      semDesconto: number;
      desconto: number;
      marcado: boolean;
    };

/** Insumos: quantidade e valor unitário sem arredondar (como no Orçafascio, até 7 casas). */
const exato = (v: number) =>
  (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 7 });
const moeda = (v: number) =>
  (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numero = (v: number) =>
  (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** Banco sem UF e sem acento: "SINAPI/DF" → "SINAPI", "Próprio" → "PROPRIO". */
function normalizarBanco(b: string): string {
  return String(b || '')
    .split('/')[0]!
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

const TH = `${gradeThStickyCls} whitespace-nowrap px-3 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wide border-l border-gray-300 first:border-l-0 dark:border-gray-600`;
const TD = 'border-b border-l border-gray-200 px-3 py-1.5 first:border-l-0 dark:border-gray-700';
const TD_CENTRO = `${TD} break-words text-center tabular-nums`;
const BOTAO_ICONE =
  'relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors';
const BOTAO_ICONE_NEUTRO =
  'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';
const COLUNAS = 11;
/**
 * Larguras fixas (rem), na ordem das colunas; a Descrição (0) fica com o que sobra. A tabela só desenha
 * as linhas visíveis: sem isso, cada rolagem recalculava a largura pelo conteúdo da vez.
 */
const LARGURAS = [5.5, 10, 7.5, 0, 5.5, 8, 9, 10.5, 9, 8.5, 10.5];

/**
 * Altura de cada tipo de linha (px). Fixa e conhecida: a tabela só desenha as linhas visíveis e precisa
 * saber exatamente quanto as outras ocupam; estimando, a lista pulava durante a rolagem.
 */
const ALTURA = { titulo: 44, subtitulo: 44, composicao: 76, insumo: 56 } as const;
/** Folga desenhada acima e abaixo da área visível (px). */
const FOLGA = 900;

/** Só monta as linhas perto da área visível. */
function useJanelaPorAltura(linhas: LinhaOrcamentoDetalhado[]) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [vista, setVista] = useState({ topo: 0, altura: 900 });
  const posicoes = useMemo(() => {
    const out = [0];
    for (const l of linhas) out.push(out[out.length - 1]! + ALTURA[l.kind]);
    return out;
  }, [linhas]);

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    let quadro = 0;
    const medir = () => {
      quadro = 0;
      setVista((v) =>
        v.topo === el.scrollTop && v.altura === el.clientHeight ? v : { topo: el.scrollTop, altura: el.clientHeight }
      );
    };
    const agendar = () => {
      if (!quadro) quadro = requestAnimationFrame(medir);
    };
    medir();
    el.addEventListener('scroll', agendar, { passive: true });
    window.addEventListener('resize', agendar);
    return () => {
      el.removeEventListener('scroll', agendar);
      window.removeEventListener('resize', agendar);
      cancelAnimationFrame(quadro);
    };
  }, []);

  let start = 0;
  while (start < linhas.length && posicoes[start + 1]! < vista.topo - FOLGA) start++;
  let end = start;
  while (end < linhas.length && posicoes[end]! < vista.topo + vista.altura + FOLGA) end++;
  return {
    viewportRef,
    start,
    end,
    topPad: posicoes[start]!,
    bottomPad: posicoes[linhas.length]! - posicoes[end]!,
  };
}

/** Só as composições do banco Próprio (com seus insumos); serviços e subtítulos somam só o que aparece. */
function somenteComposicoesProprias(linhas: LinhaOrcamentoDetalhado[]): LinhaOrcamentoDetalhado[] {
  type Cabecalho = Extract<LinhaOrcamentoDetalhado, { kind: 'titulo' | 'subtitulo' }>;
  const out: LinhaOrcamentoDetalhado[] = [];
  let titulo: Cabecalho | null = null;
  let subtitulo: Cabecalho | null = null;
  // Cabeçalho pendente: só entra quando aparece a primeira composição própria dele.
  let tituloNaLista = false;
  let subtituloNaLista = false;
  let dentro = false;
  for (const l of linhas) {
    if (l.kind === 'titulo') {
      titulo = { ...l, semDesconto: 0, desconto: 0 };
      subtitulo = null;
      tituloNaLista = false;
      dentro = false;
    } else if (l.kind === 'subtitulo') {
      subtitulo = { ...l, semDesconto: 0, desconto: 0 };
      subtituloNaLista = false;
      dentro = false;
    } else if (l.kind === 'composicao') {
      dentro = normalizarBanco(l.banco) === 'PROPRIO';
      if (!dentro) continue;
      if (titulo && !tituloNaLista) {
        out.push(titulo);
        tituloNaLista = true;
      }
      if (subtitulo && !subtituloNaLista) {
        out.push(subtitulo);
        subtituloNaLista = true;
      }
      for (const cab of [titulo, subtitulo]) {
        if (!cab) continue;
        cab.semDesconto += l.semDesconto;
        cab.desconto += l.desconto;
      }
      out.push(l);
    } else if (dentro) {
      out.push(l);
    }
  }
  return out;
}

/** «R$» à esquerda e valor à direita, como na grade do orçamento. */
function Dinheiro({ valor, texto, sinal }: { valor?: number; texto?: string; sinal?: boolean }) {
  return (
    <div className="flex w-full items-baseline justify-between gap-1.5 whitespace-nowrap px-0.5 tabular-nums">
      <span className="shrink-0 opacity-80">{sinal ? '− R$' : 'R$'}</span>
      <span className="text-right">{texto ?? moeda(valor ?? 0)}</span>
    </div>
  );
}

function CaixaDesconto({
  marcacao,
  disabled,
  onChange,
  rotulo,
}: {
  marcacao: MarcacaoDesconto;
  disabled: boolean;
  onChange: (aplicar: boolean) => void;
  rotulo: string;
}) {
  return (
    <div className="flex justify-center">
      <TableCheckbox
        checked={marcacao === 'todos'}
        indeterminate={marcacao === 'parcial'}
        disabled={disabled}
        onChange={onChange}
        ariaLabel={rotulo}
      />
    </div>
  );
}

/**
 * Aba «Orçamento detalhado»: cada composição aberta em insumos, com a caixa para tirar do desconto
 * do contrato. Informação interna — as exportações mostram só os valores finais.
 */
export function OrcamentoDetalhadoPainel({
  linhas,
  descontoPct,
  editavel,
  motivoBloqueio,
  totais,
  onAlternar,
  configFinalizada,
  podeFinalizarConfig,
  onFinalizarConfig,
  onReabrirConfig,
  faixaTitulo,
  faixaSubtitulo,
  faixaComposicao,
}: {
  faixaTitulo: FaixaDetalhado;
  faixaSubtitulo: FaixaDetalhado;
  /** Cor da linha de composição, a mesma do Analítico. */
  faixaComposicao: FaixaDetalhado;
  linhas: LinhaOrcamentoDetalhado[];
  descontoPct: number;
  editavel: boolean;
  motivoBloqueio: string | null;
  totais: { semDesconto: number; desconto: number; comDesconto: number };
  onAlternar: (chaves: string[], aplicar: boolean) => void;
  /** Configuração do desconto finalizada (marcações travadas). */
  configFinalizada?: { por: string; em: string } | null;
  /** Orçamento editável: dá para finalizar ou reabrir a configuração. */
  podeFinalizarConfig?: boolean;
  onFinalizarConfig?: () => void;
  onReabrirConfig?: () => void;
}) {
  // --- Filtro por banco (do insumo; composição sem insumos usa o próprio banco) ---
  const [bancoFiltro, setBancoFiltro] = useState('');
  const [filtroAberto, setFiltroAberto] = useState(false);
  const [soProprias, setSoProprias] = useState(false);
  const linhasBase = useMemo(
    () => (soProprias ? somenteComposicoesProprias(linhas) : linhas),
    [linhas, soProprias]
  );
  const bancosOpcoes = useMemo(() => {
    const set = new Set<string>();
    for (const l of linhasBase) {
      if (l.kind === 'insumo') set.add(normalizarBanco(l.banco));
      else if (l.kind === 'composicao' && l.chaves.length === 1 && l.chaves[0] === l.key) set.add(normalizarBanco(l.banco));
    }
    set.delete('');
    return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [linhasBase]);
  const filtroAtivo = !!bancoFiltro && bancosOpcoes.includes(bancoFiltro);

  /**
   * Linhas exibidas: com filtro, só os insumos do banco, com a composição (e o título/subtítulo) acima.
   * A caixa da composição passa a valer só para os insumos visíveis. `alvos` = caixas afetadas pelos botões.
   */
  const { linhasVisiveis, alvos, totaisFiltro } = useMemo(() => {
    const alvosLista: { key: string; marcado: boolean }[] = [];
    if (!filtroAtivo) {
      for (const l of linhasBase) {
        if (l.kind === 'insumo') alvosLista.push({ key: l.key, marcado: l.marcado });
        else if (l.kind === 'composicao' && l.chaves.length === 1 && l.chaves[0] === l.key) {
          alvosLista.push({ key: l.key, marcado: l.marcacao === 'todos' });
        }
      }
      return { linhasVisiveis: linhasBase, alvos: alvosLista, totaisFiltro: null };
    }
    const out: LinhaOrcamentoDetalhado[] = [];
    let tituloPend: LinhaOrcamentoDetalhado | null = null;
    let subtituloPend: LinhaOrcamentoDetalhado | null = null;
    let sem = 0;
    let desc = 0;
    const emitirCabecalhos = () => {
      if (tituloPend) {
        out.push(tituloPend);
        tituloPend = null;
      }
      if (subtituloPend) {
        out.push(subtituloPend);
        subtituloPend = null;
      }
    };
    for (let i = 0; i < linhasBase.length; i++) {
      const l = linhasBase[i]!;
      if (l.kind === 'titulo') {
        tituloPend = l;
        subtituloPend = null;
        continue;
      }
      if (l.kind === 'subtitulo') {
        subtituloPend = l;
        continue;
      }
      if (l.kind !== 'composicao') continue;
      const insumos: Extract<LinhaOrcamentoDetalhado, { kind: 'insumo' }>[] = [];
      for (let j = i + 1; j < linhasBase.length; j++) {
        const prox = linhasBase[j]!;
        if (prox.kind !== 'insumo') break;
        insumos.push(prox);
      }
      const semInsumos = l.chaves.length === 1 && l.chaves[0] === l.key;
      if (semInsumos) {
        if (normalizarBanco(l.banco) !== bancoFiltro) continue;
        emitirCabecalhos();
        out.push(l);
        alvosLista.push({ key: l.key, marcado: l.marcacao === 'todos' });
        sem += l.semDesconto;
        desc += l.desconto;
        continue;
      }
      const doBanco = insumos.filter((ins) => normalizarBanco(ins.banco) === bancoFiltro);
      if (doBanco.length === 0) continue;
      emitirCabecalhos();
      const marcados = doBanco.filter((ins) => ins.marcado).length;
      out.push({
        ...l,
        chaves: doBanco.map((ins) => ins.key),
        marcacao: marcados === 0 ? 'nenhum' : marcados === doBanco.length ? 'todos' : 'parcial',
      });
      for (const ins of doBanco) {
        out.push(ins);
        alvosLista.push({ key: ins.key, marcado: ins.marcado });
        sem += ins.semDesconto;
        desc += ins.desconto;
      }
    }
    return { linhasVisiveis: out, alvos: alvosLista, totaisFiltro: { semDesconto: sem, desconto: desc } };
  }, [linhasBase, filtroAtivo, bancoFiltro]);

  const algumFiltro = filtroAtivo || soProprias;
  /** Totais do que está na tela quando há filtro. */
  const totaisRecorte =
    totaisFiltro ??
    (soProprias
      ? linhasBase.reduce(
          (acc, l) =>
            l.kind === 'composicao'
              ? { semDesconto: acc.semDesconto + l.semDesconto, desconto: acc.desconto + l.desconto }
              : acc,
          { semDesconto: 0, desconto: 0 }
        )
      : null);
  const nomeRecorte = [soProprias ? 'Composições próprias' : '', filtroAtivo ? bancoFiltro : ''].filter(Boolean).join(' · ');

  const chavesDesmarcar = alvos.filter((a) => a.marcado).map((a) => a.key);
  const chavesMarcar = alvos.filter((a) => !a.marcado).map((a) => a.key);
  const caixasLiberadas = editavel && descontoPct > 0;

  const janela = useJanelaPorAltura(linhasVisiveis);
  const pctTexto = (descontoPct * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="mb-2 flex shrink-0 flex-col gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2 lg:flex-row lg:items-center lg:justify-between dark:border-gray-700 dark:bg-gray-800">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            {descontoPct > 0 ? `Desconto do contrato: ${pctTexto}%` : 'Contrato sem desconto cadastrado'}
          </h3>
          <p className="text-xs text-gray-600 dark:text-gray-400">
            {descontoPct > 0 ? 'Desmarque os insumos que não recebem desconto. ' : 'Nada a configurar. '}
            Uso interno: as exportações mostram só os valores finais.
          </p>
          {configFinalizada ? (
            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              Configuração do desconto finalizada
              {configFinalizada.por ? ` por ${configFinalizada.por}` : ''}
              {configFinalizada.em ? ` em ${new Date(configFinalizada.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}.
            </p>
          ) : motivoBloqueio ? (
            <p className="text-xs font-medium text-gray-600 dark:text-gray-400">{motivoBloqueio}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
          <dl className="mr-2 flex flex-wrap divide-x divide-gray-200 dark:divide-gray-700">
            {[
              { rotulo: 'Sem desconto', valor: `R$ ${moeda(totais.semDesconto)}`, cor: 'text-gray-900 dark:text-gray-100' },
              { rotulo: 'Desconto aplicado', valor: `− R$ ${moeda(totais.desconto)}`, cor: 'text-red-600 dark:text-red-400' },
              { rotulo: 'Com desconto', valor: `R$ ${moeda(totais.comDesconto)}`, cor: 'text-emerald-700 dark:text-emerald-400' },
            ].map((total) => (
              <div key={total.rotulo} className="px-4 text-right first:pl-0">
                <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">{total.rotulo}</dt>
                <dd className={`whitespace-nowrap text-sm font-semibold tabular-nums ${total.cor}`}>{total.valor}</dd>
              </div>
            ))}
          </dl>
          {podeFinalizarConfig && (configFinalizada ? onReabrirConfig : onFinalizarConfig) ? (
            <button
              type="button"
              onClick={configFinalizada ? onReabrirConfig : onFinalizarConfig}
              className={`${BOTAO_ICONE} ${BOTAO_ICONE_NEUTRO}`}
              title={configFinalizada ? 'Reabrir configuração do desconto' : 'Finalizar configuração do desconto'}
              aria-label={configFinalizada ? 'Reabrir configuração do desconto' : 'Finalizar configuração do desconto'}
            >
              {configFinalizada ? <LockOpen className="h-4 w-4" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setFiltroAberto(true)}
            className={`${BOTAO_ICONE} ${
              algumFiltro
                ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                : BOTAO_ICONE_NEUTRO
            }`}
            aria-label="Abrir filtro"
            title={algumFiltro ? `Filtro (${nomeRecorte})` : 'Filtro'}
          >
            <Filter className="h-4 w-4" aria-hidden />
            {algumFiltro ? (
              <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
            ) : null}
          </button>
        </div>
      </div>

      {totaisRecorte ? (
        <p className="mb-2 shrink-0 text-right text-xs text-gray-600 dark:text-gray-400">
          {nomeRecorte}: sem desconto <strong className="tabular-nums text-gray-900 dark:text-gray-100">R$ {moeda(totaisRecorte.semDesconto)}</strong>
          {' · '}desconto{' '}
          <strong className="tabular-nums text-red-600 dark:text-red-400">− R$ {moeda(totaisRecorte.desconto)}</strong>
          {' · '}com desconto{' '}
          <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
            R$ {moeda(totaisRecorte.semDesconto - totaisRecorte.desconto)}
          </strong>
        </p>
      ) : null}

      <Modal isOpen={filtroAberto} onClose={() => setFiltroAberto(false)} title="Filtros" size="md" contentOverflowVisible>
        <div className="space-y-4">
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Banco</label>
            <StringSingleSelectDropdown
              value={filtroAtivo ? bancoFiltro : ''}
              onChange={setBancoFiltro}
              options={bancosOpcoes.map((b) => ({ value: b, label: b }))}
              allowEmpty
              emptyOptionLabel="Todos os bancos"
              placeholder="Todos os bancos"
              searchPlaceholder="Pesquisar banco..."
              emptyOptionsMessage="Nenhum banco disponível."
              className="w-full"
            />
          </div>

          <Checkbox checked={soProprias} onChange={setSoProprias} label="Mostrar só composições próprias" />

          <div>
            <p className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
              Desconto {filtroAtivo ? `dos insumos ${bancoFiltro}` : soProprias ? 'dos insumos' : 'de todos os insumos'}
              {soProprias ? ' das composições próprias' : ''}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onAlternar(chavesDesmarcar, false)}
                disabled={!caixasLiberadas || chavesDesmarcar.length === 0}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                Desmarcar todos ({chavesDesmarcar.length})
              </button>
              <button
                type="button"
                onClick={() => onAlternar(chavesMarcar, true)}
                disabled={!caixasLiberadas || chavesMarcar.length === 0}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                Marcar todos ({chavesMarcar.length})
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-gray-200 pt-4 dark:border-gray-700">
            <button
              type="button"
              onClick={() => {
                setBancoFiltro('');
                setSoProprias(false);
              }}
              disabled={!algumFiltro} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700">
              Limpar
            </button>
            <button
              type="button"
              onClick={() => setFiltroAberto(false)}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700"
            >
              Fechar
            </button>
          </div>
        </div>
      </Modal>

      {/* Sem a ancoragem automática do navegador: ela mexe na rolagem quando as linhas são trocadas. */}
      <div ref={janela.viewportRef} className={gradeTableViewportCls} style={{ overflowAnchor: 'none' }}>
        <table className={`w-full min-w-[102rem] table-fixed border-separate border-spacing-0 text-sm text-gray-900 dark:text-gray-100 ${gradeTableCls}`}>
          <colgroup>
            {LARGURAS.map((rem, i) => (
              <col key={i} style={rem ? { width: `${rem}rem` } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr className={gradeTableRowTrCls}>
              <th className={TH}>Item</th>
              <th className={TH}>Código</th>
              <th className={TH}>Banco</th>
              <th className={`${TH} !text-left`}>Descrição</th>
              <th className={TH}>Unidade</th>
              <th className={TH}>Quantidade</th>
              <th className={TH}>Valor unitário</th>
              <th className={TH}>Total sem desconto</th>
              <th className={TH}>Aplica desconto</th>
              <th className={TH}>Desconto</th>
              <th className={TH}>Total com desconto</th>
            </tr>
          </thead>
          <tbody>
            <TabelaJanelaSpacer height={janela.topPad} colSpan={COLUNAS} />
            {linhasVisiveis.slice(janela.start, janela.end).map((l) => {
              if (l.kind === 'titulo' || l.kind === 'subtitulo') {
                const faixa = l.kind === 'titulo' ? faixaTitulo : faixaSubtitulo;
                const celula = 'px-3 py-2.5 whitespace-nowrap font-semibold';
                return (
                  <tr
                    key={l.key}
                    className={`${faixa.className} ${gradeTableRowTrCls} ${gradeTituloSubtituloRowTrCls} ${
                      l.kind === 'titulo' && !faixa.style ? 'text-white' : ''
                    }`}
                    style={{ ...faixa.style, height: ALTURA[l.kind] }}
                  >
                    <td className="whitespace-nowrap px-3 py-2.5 text-center font-bold tabular-nums">{l.numero}</td>
                    <td colSpan={6} className="px-3 py-2.5 text-xs font-bold uppercase tracking-wide">
                      <div className="truncate" title={l.texto}>
                        {l.texto}
                      </div>
                    </td>
                    <td className={celula}>
                      <Dinheiro valor={l.semDesconto} />
                    </td>
                    <td />
                    <td className={celula}>
                      {l.desconto > 0 ? <Dinheiro valor={l.desconto} sinal /> : <div className="text-center">—</div>}
                    </td>
                    <td className={celula}>
                      <Dinheiro valor={l.semDesconto - l.desconto} />
                    </td>
                  </tr>
                );
              }
              if (l.kind === 'composicao') {
                return (
                  <tr
                    key={l.key}
                    className={`${faixaComposicao.className} ${gradeTableRowTrCls}`}
                    style={{ ...faixaComposicao.style, height: ALTURA.composicao }}
                  >
                    <td className={`${TD_CENTRO} font-semibold`}>{l.item}</td>
                    <td className={`${TD_CENTRO} font-medium`}>
                    <div className="line-clamp-2 leading-4" title={l.codigo}>{l.codigo}</div>
                  </td>
                    <td className={`${TD_CENTRO} font-medium`}>
                    <div className="line-clamp-2 leading-4" title={l.banco}>{l.banco}</div>
                  </td>
                    <td className={TD}>
                      <div className="line-clamp-3 font-semibold uppercase leading-5" title={l.descricao}>
                      {l.descricao}
                      {l.temValorDigitado ? (
                        <span
                          className="ml-2 inline-flex rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold normal-case text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                          title="Há valor digitado à mão nesta linha da aba Orçamento: o desconto daqui não altera esse valor."
                        >
                          valor digitado na aba Orçamento
                        </span>
                      ) : null}
                      </div>
                    </td>
                    <td className={`${TD_CENTRO} font-medium uppercase`}>{l.und}</td>
                    <td className={`${TD_CENTRO} font-medium`}>{numero(l.quant)}</td>
                    <td className={`${TD} font-medium`}>
                      <Dinheiro valor={l.valorUnit} />
                    </td>
                    <td className={`${TD} font-semibold`}>
                      <Dinheiro valor={l.semDesconto} />
                    </td>
                    <td className={TD}>
                      <CaixaDesconto
                        marcacao={l.marcacao}
                        disabled={!editavel || descontoPct <= 0}
                        onChange={(aplicar) => onAlternar(l.chaves, aplicar)}
                        rotulo={`Aplicar desconto em todos os insumos de ${l.item}`}
                      />
                    </td>
                    <td className={`${TD} text-red-600 dark:text-red-400`}>
                      {l.desconto > 0.004 ? <Dinheiro valor={l.desconto} sinal /> : <div className="text-center">—</div>}
                    </td>
                    <td className={`${TD} font-semibold`}>
                      <Dinheiro valor={l.semDesconto - l.desconto} />
                    </td>
                  </tr>
                );
              }
              if (l.kind !== 'insumo') return null;
              return (
                <tr
                  key={l.key}
                  className={`bg-white text-gray-700 dark:bg-gray-900 dark:text-gray-300 ${gradeTableRowTrCls}`}
                  style={{ height: ALTURA.insumo }}
                >
                  <td className={TD_CENTRO}>{l.item}</td>
                  <td className={`${TD_CENTRO} text-gray-500 dark:text-gray-400`}>
                    <div className="line-clamp-2 leading-4" title={l.codigo}>{l.codigo}</div>
                  </td>
                  <td className={`${TD_CENTRO} text-gray-500 dark:text-gray-400`}>
                    <div className="line-clamp-2 leading-4" title={l.banco}>{l.banco}</div>
                  </td>
                  <td className={TD}>
                    <div className="line-clamp-2 uppercase leading-5" title={l.descricao}>
                      {l.descricao}
                    </div>
                  </td>
                  <td className={`${TD_CENTRO} uppercase text-gray-500 dark:text-gray-400`}>{l.und}</td>
                  <td className={TD_CENTRO}>{exato(l.quant)}</td>
                  <td className={TD}>
                    <Dinheiro texto={exato(l.valorUnit)} />
                  </td>
                  <td className={TD}>
                    <Dinheiro valor={l.semDesconto} />
                  </td>
                  <td className={TD}>
                    <CaixaDesconto
                      marcacao={l.marcado ? 'todos' : 'nenhum'}
                      disabled={!editavel || descontoPct <= 0}
                      onChange={(aplicar) => onAlternar([l.key], aplicar)}
                      rotulo={`Aplicar desconto no insumo ${l.item}`}
                    />
                  </td>
                  <td className={`${TD} text-red-600 dark:text-red-400`}>
                    {l.desconto > 0.004 ? (
                      <Dinheiro valor={l.desconto} sinal />
                    ) : (
                      <div className="text-center">{l.marcado ? '—' : 'sem desconto'}</div>
                    )}
                  </td>
                  <td className={TD}>
                    <Dinheiro valor={l.semDesconto - l.desconto} />
                  </td>
                </tr>
              );
            })}
            <TabelaJanelaSpacer height={janela.bottomPad} colSpan={COLUNAS} />
          </tbody>
        </table>
      </div>
    </div>
  );
}
