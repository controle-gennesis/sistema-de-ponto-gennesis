'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronDown, ClipboardList, Filter, Pencil, Search, StickyNote, ChevronRight, Lock, Plus, Trash2, Unlock } from 'lucide-react';
import { Checkbox } from '@/components/ui/Checkbox';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import {
  gradeTableCls,
  gradeTableRowTrCls,
  gradeTableViewportCls,
  gradeThStickyCls,
  gradeTituloSubtituloRowTrCls,
  inputGradeCls,
  selectGradeSemSetaCls,
} from './orcamentoGradeCellClasses';

/** Um boletim de medição (BM) do contrato. */
export type BoletimMedicao = {
  id: string;
  /** Número do BM (1, 2, 3…). */
  numero: number;
  /** Nome que a pessoa deu ao boletim; vazio = «BM {numero}». */
  nome?: string;
  /** Texto do período (legado, ou montado a partir das datas). */
  periodo: string;
  /** Datas do período (AAAA-MM-DD). */
  periodoInicio?: string;
  periodoFim?: string;
  /** Observação do boletim. */
  obs?: string;
  /** Boletim fechado não aceita mais lançamentos. */
  fechado?: boolean;
  fechadoPor?: string;
  fechadoEm?: string;
};

/** Medições do orçamento (guardadas em `meta.medicoes`). */
export type MedicoesOrcamento = {
  boletins: BoletimMedicao[];
  /** Quantidade medida por item e por boletim: `qtd[itemKey][boletimId]`. */
  qtd: Record<string, Record<string, number>>;
  /**
   * Quantidade medida por linha do memorial de cálculo do item (lançada na aba Memória de Medições):
   * `qtdLinha[itemKey][idx da linha][boletimId]`. A quantidade do item em `qtd` é a soma destas linhas.
   */
  qtdLinha?: Record<string, Record<string, Record<string, number>>>;
  /** Tipo do item (SERVIÇO, MARCENARIA…): o total do boletim sai separado por tipo. */
  tipo: Record<string, string>;
  /** Observação da fiscalização por item e por boletim: `obs[itemKey][boletimId]`. */
  obs: Record<string, Record<string, string>>;
};

/** Totais do boletim ativo — a página mostra na barra de baixo. */
export type ResumoMedicao = {
  numero: number | null;
  /** Nome do boletim, se foi renomeado. */
  nome?: string | null;
  contratoBdi: number;
  nesteSemBdi: number;
  bdiNeste: number;
  nesteBdi: number;
  acumBdi: number;
  pctExecutado: number;
  /** Valor com BDI medido em cada boletim (todos, na ordem), para a barra de baixo da página. */
  boletins?: { id: string; rotulo: string; valorBdi: number; ativo: boolean }[];
  /** Soma de todos os boletins (com BDI) e o que ainda falta medir do contrato. */
  totalMedidoBdi?: number;
  saldoBdi?: number;
};

/** «01/03/2026 a 31/03/2026», «a partir de …» ou «até …». */
export function textoPeriodo(inicio?: string, fim?: string): string {
  const br = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : '');
  const i = br(inicio);
  const f = br(fim);
  if (i && f) return `${i} a ${f}`;
  if (i) return `a partir de ${i}`;
  if (f) return `até ${f}`;
  return '';
}

/** Nome mostrado do boletim: o que a pessoa escreveu ou «BM n». */
export const rotuloBoletim = (b: { numero: number; nome?: string }) => b.nome?.trim() || `BM ${b.numero}`;

export const MEDICOES_VAZIAS: MedicoesOrcamento = { boletins: [], qtd: {}, tipo: {}, obs: {} };

/** Item do orçamento que pode ser medido (já com desconto e BDI do contrato). */
export type ItemMedivel = {
  key: string;
  numero: string;
  codigo: string;
  descricao: string;
  und: string;
  /** Quantidade contratada. */
  qtd: number;
  /** Preço unitário com desconto, sem BDI (coluna H da planilha de medição). */
  puDesc: number;
  /** Preço unitário com desconto e BDI (coluna J da planilha de medição). */
  puBdiDesc: number;
  servico: string;
  servicoNumero: string;
  subtitulo: string;
  subtituloNumero: string;
};

const TIPOS_PADRAO = ['SERVIÇO', 'MARCENARIA'];
/** A coluna Tipo está escondida; troque para true para voltar a classificar os itens (SERVIÇO, MARCENARIA…). */
const MOSTRAR_COLUNA_TIPO = false;

const brl = (n: number) =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (n: number, casas = 2) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas });
const pct = (n: number) =>
  `${(n * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const EPS = 1e-6;

function Moeda({ valor, className }: { valor: number; className?: string }) {
  return (
    <div className={`flex w-full items-baseline justify-between gap-1.5 px-0.5 tabular-nums ${className ?? ''}`}>
      <span className="shrink-0 opacity-80">R$</span>
      <span className="shrink-0 whitespace-nowrap text-right">
        {r2(valor).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </span>
    </div>
  );
}

function lerNumero(txt: string): number | null {
  const t = txt.trim().replace(/\./g, '').replace(',', '.');
  if (t === '') return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

type Props = {
  itens: ItemMedivel[];
  medicoes: MedicoesOrcamento;
  onChange: (next: MedicoesOrcamento) => void;
  bdiPercentual: number;
  descontoPercentual: number;
  somenteLeitura?: boolean;
  /** As quantidades vêm da Memória de Medições: aqui os campos de quantidade e % só mostram o resultado. */
  quantidadePelaMemoria?: boolean;
  /** Os boletins são criados na Memória de Medições: aqui não há «+» nem «Criar BM 1». */
  boletimCriadoNaMemoria?: boolean;
  usuarioNome?: string;
  onResumo?: (r: ResumoMedicao) => void;
  /** Cores das linhas de serviço (título) e subtítulo — as mesmas da aba Orçamento. */
  estiloTitulo?: { className: string; style?: React.CSSProperties };
  estiloSubtitulo?: { className: string; style?: React.CSSProperties };
};

export function OrcamentoMedicoesBoletimPainel({
  itens,
  medicoes,
  onChange,
  bdiPercentual,
  descontoPercentual,
  somenteLeitura,
  quantidadePelaMemoria,
  boletimCriadoNaMemoria,
  usuarioNome,
  onResumo,
  estiloTitulo,
  estiloSubtitulo,
}: Props) {
  const boletins = medicoes.boletins;
  const [ativoId, setAtivoId] = useState<string | null>(null);
  const [fechados, setFechados] = useState<Set<string>>(new Set());
  const [soComSaldo, setSoComSaldo] = useState(false);
  const [busca, setBusca] = useState('');
  const [ocultarAnteriores, setOcultarAnteriores] = useState(false);
  const [filtroAberto, setFiltroAberto] = useState(false);
  /** Boletim aberto na janela de edição (nome, período e observação). */
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState({ nome: '', inicio: '', fim: '', obs: '', periodoTexto: '' });
  /** Campo de % ou quantidade em digitação (o outro campo e os valores acompanham ao vivo). */
  const [edicao, setEdicao] = useState<{ key: string; campo: 'pct' | 'qtd'; texto: string } | null>(null);

  const ativo = boletins.find((b) => b.id === ativoId) ?? boletins[boletins.length - 1] ?? null;
  const idxAtivo = ativo ? boletins.findIndex((b) => b.id === ativo.id) : -1;
  const idsAnteriores = useMemo(() => (idxAtivo > 0 ? boletins.slice(0, idxAtivo).map((b) => b.id) : []), [boletins, idxAtivo]);
  /** Boletins anteriores ao ativo: cada um ganha três colunas (qtd, % e valor) para ver em qual medição foi lançado. */
  const boletinsAnteriores = useMemo(() => (idxAtivo > 0 ? boletins.slice(0, idxAtivo) : []), [boletins, idxAtivo]);
  const bloqueado = !!somenteLeitura || !!ativo?.fechado;

  const medidoNoBoletim = (key: string, boletimId: string) => medicoes.qtd[key]?.[boletimId] ?? 0;
  const medidoAnterior = (key: string) => idsAnteriores.reduce((s, id) => s + medidoNoBoletim(key, id), 0);

  /** `abrirJanela === true` (botão «+»): já abre a janela para dar nome, período e observação. */
  const novoBoletim = (abrirJanela?: boolean) => {
    const numero = boletins.reduce((m, b) => Math.max(m, b.numero), 0) + 1;
    const id = `bm-${Date.now().toString(36)}`;
    onChange({ ...medicoes, boletins: [...boletins, { id, numero, periodo: '' }] });
    setAtivoId(id);
    if (abrirJanela === true) {
      setRascunho({ nome: '', inicio: '', fim: '', obs: '', periodoTexto: '' });
      setEditandoId(id);
    }
  };

  const mudarBoletim = (id: string, patch: Partial<BoletimMedicao>) =>
    onChange({ ...medicoes, boletins: boletins.map((b) => (b.id === id ? { ...b, ...patch } : b)) });

  const abrirEdicao = (b: BoletimMedicao) => {
    if (somenteLeitura || b.fechado) return;
    setAtivoId(b.id);
    setRascunho({
      nome: b.nome?.trim() || '',
      inicio: b.periodoInicio ?? '',
      fim: b.periodoFim ?? '',
      obs: b.obs ?? '',
      // Período escrito à mão em boletins antigos.
      periodoTexto: b.periodoInicio || b.periodoFim ? '' : b.periodo,
    });
    setEditandoId(b.id);
  };

  const salvarEdicao = () => {
    const b = boletins.find((x) => x.id === editandoId);
    if (!b) return;
    const texto = rascunho.nome.trim().slice(0, 40);
    const nome = !texto || texto === `BM ${b.numero}` ? undefined : texto;
    const inicio = rascunho.inicio || undefined;
    const fim = rascunho.fim || undefined;
    mudarBoletim(b.id, {
      nome,
      periodoInicio: inicio,
      periodoFim: fim,
      obs: rascunho.obs.trim() || undefined,
      periodo: inicio || fim ? textoPeriodo(inicio, fim) : rascunho.periodoTexto.trim(),
    });
    setEditandoId(null);
  };

  const excluirBoletim = (id: string) => {
    const b = boletins.find((x) => x.id === id);
    if (!b) return;
    if (!window.confirm(`Excluir ${rotuloBoletim(b)} e tudo o que foi lançado nele?`)) return;
    const qtd: MedicoesOrcamento['qtd'] = {};
    for (const [k, porBm] of Object.entries(medicoes.qtd)) {
      const { [id]: _removido, ...resto } = porBm;
      void _removido;
      if (Object.keys(resto).length) qtd[k] = resto;
    }
    const obs: MedicoesOrcamento['obs'] = {};
    for (const [k, porBm] of Object.entries(medicoes.obs)) {
      const { [id]: _removido, ...resto } = porBm;
      void _removido;
      if (Object.keys(resto).length) obs[k] = resto;
    }
    onChange({ ...medicoes, boletins: boletins.filter((x) => x.id !== id), qtd, obs });
    setAtivoId(null);
  };

  const lancarQtd = (key: string, valor: number | null) => {
    if (!ativo || bloqueado) return;
    const atual = { ...(medicoes.qtd[key] ?? {}) };
    if (valor == null || valor === 0) delete atual[ativo.id];
    else atual[ativo.id] = valor;
    const qtd = { ...medicoes.qtd };
    if (Object.keys(atual).length) qtd[key] = atual;
    else delete qtd[key];
    onChange({ ...medicoes, qtd });
  };

  const lancarObs = (key: string, texto: string) => {
    if (!ativo || bloqueado) return;
    const atual = { ...(medicoes.obs[key] ?? {}) };
    if (texto.trim() === '') delete atual[ativo.id];
    else atual[ativo.id] = texto;
    const obs = { ...medicoes.obs };
    if (Object.keys(atual).length) obs[key] = atual;
    else delete obs[key];
    onChange({ ...medicoes, obs });
  };

  const mudarTipo = (key: string, tipo: string) => {
    if (bloqueado) return;
    const t = { ...medicoes.tipo };
    if (!tipo || tipo === TIPOS_PADRAO[0]) delete t[key];
    else t[key] = tipo;
    onChange({ ...medicoes, tipo: t });
  };

  /** Linhas calculadas (todas as contas saem daqui; a planilha repete essas fórmulas em cada aba). */
  const linhas = useMemo(
    () =>
      itens.map((it) => {
        const anterior = medidoAnterior(it.key);
        const neste = ativo ? medidoNoBoletim(it.key, ativo.id) : 0;
        const acumulado = anterior + neste;
        const saldo = it.qtd - acumulado;
        return {
          it,
          anterior,
          neste,
          acumulado,
          saldo,
          pctNeste: it.qtd > 0 ? neste / it.qtd : 0,
          pctAcum: it.qtd > 0 ? acumulado / it.qtd : 0,
          valorNeste: neste * it.puDesc,
          valorNesteBdi: neste * it.puBdiDesc,
          valorAcumBdi: acumulado * it.puBdiDesc,
          valorContratoBdi: it.qtd * it.puBdiDesc,
          excedeu: acumulado - it.qtd > EPS,
          completo: it.qtd > 0 && Math.abs(acumulado - it.qtd) <= EPS,
          tipo: medicoes.tipo[it.key] ?? TIPOS_PADRAO[0],
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [itens, medicoes, ativo?.id, idsAnteriores]
  );

  const totais = useMemo(() => {
    let contratoBdi = 0;
    let acumBdi = 0;
    let anteriorBdi = 0;
    let nesteSemBdi = 0;
    let nesteBdi = 0;
    const porTipo = new Map<string, { semBdi: number; comBdi: number }>();
    for (const l of linhas) {
      contratoBdi += l.valorContratoBdi;
      acumBdi += l.valorAcumBdi;
      anteriorBdi += l.anterior * l.it.puBdiDesc;
      nesteSemBdi += l.valorNeste;
      nesteBdi += l.valorNesteBdi;
      if (l.neste !== 0) {
        const t = porTipo.get(l.tipo) ?? { semBdi: 0, comBdi: 0 };
        t.semBdi += l.valorNeste;
        t.comBdi += l.valorNesteBdi;
        porTipo.set(l.tipo, t);
      }
    }
    return {
      contratoBdi,
      acumBdi,
      anteriorBdi,
      nesteSemBdi,
      nesteBdi,
      bdiNeste: nesteBdi - nesteSemBdi,
      porTipo: Array.from(porTipo.entries()),
      pctExecutado: contratoBdi > 0 ? acumBdi / contratoBdi : 0,
      pctNeste: contratoBdi > 0 ? nesteBdi / contratoBdi : 0,
      saldoBdi: contratoBdi - acumBdi,
    };
  }, [linhas]);

  const resumoBoletins = useMemo(
    () =>
      boletins.map((b) => ({
        id: b.id,
        rotulo: rotuloBoletim(b),
        valorBdi: itens.reduce((soma, it) => soma + (medicoes.qtd[it.key]?.[b.id] ?? 0) * it.puBdiDesc, 0),
        ativo: b.id === ativo?.id,
      })),
    [boletins, itens, medicoes.qtd, ativo?.id]
  );

  useEffect(() => {
    const totalMedidoBdi = resumoBoletins.reduce((soma, b) => soma + b.valorBdi, 0);
    onResumo?.({
      numero: ativo?.numero ?? null,
      nome: ativo?.nome?.trim() || null,
      contratoBdi: totais.contratoBdi,
      nesteSemBdi: totais.nesteSemBdi,
      bdiNeste: totais.bdiNeste,
      nesteBdi: totais.nesteBdi,
      acumBdi: totais.acumBdi,
      pctExecutado: totais.pctExecutado,
      boletins: resumoBoletins,
      totalMedidoBdi,
      saldoBdi: totais.contratoBdi - totalMedidoBdi,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totais, resumoBoletins, ativo?.numero, ativo?.nome]);

  const problemas = useMemo(() => linhas.filter((l) => l.excedeu), [linhas]);

  /** Grupos: serviço → subtítulo → itens, com subtotal medido de cada grupo. */
  const grupos = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const filtradas = linhas.filter((l) => {
      if (soComSaldo && l.saldo <= EPS) return false;
      if (!termo) return true;
      return (
        l.it.numero.toLowerCase().includes(termo) ||
        l.it.descricao.toLowerCase().includes(termo) ||
        l.it.codigo.toLowerCase().includes(termo)
      );
    });
    type Soma = { contrato: number; acum: number; neste: number; nesteSem: number; porBm: Record<string, number> };
    type Sub = Soma & { numero: string; nome: string; linhas: typeof linhas };
    type Serv = Soma & { servico: string; servicoNumero: string; subs: Sub[] };
    const mapa = new Map<string, Serv>();
    const somar = (x: Soma, l: (typeof linhas)[number]) => {
      x.contrato += l.valorContratoBdi;
      x.acum += l.valorAcumBdi;
      x.neste += l.valorNesteBdi;
      x.nesteSem += l.valorNeste;
      for (const b of boletinsAnteriores) {
        x.porBm[b.id] = (x.porBm[b.id] ?? 0) + medidoNoBoletim(l.it.key, b.id) * l.it.puBdiDesc;
      }
    };
    for (const l of filtradas) {
      const k = `${l.it.servicoNumero}|${l.it.servico}`;
      let g = mapa.get(k);
      if (!g) {
        g = { servico: l.it.servico, servicoNumero: l.it.servicoNumero, subs: [], contrato: 0, acum: 0, neste: 0, nesteSem: 0, porBm: {} };
        mapa.set(k, g);
      }
      let sb = g.subs.find((x) => x.numero === l.it.subtituloNumero && x.nome === l.it.subtitulo);
      if (!sb) {
        sb = { numero: l.it.subtituloNumero, nome: l.it.subtitulo, linhas: [], contrato: 0, acum: 0, neste: 0, nesteSem: 0, porBm: {} };
        g.subs.push(sb);
      }
      sb.linhas.push(l);
      somar(g, l);
      somar(sb, l);
    }
    return Array.from(mapa.values());
  }, [linhas, soComSaldo, busca, boletinsAnteriores]);

  const alternarGrupo = (k: string) =>
    setFechados((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const tiposDisponiveis = useMemo(() => {
    const s = new Set(TIPOS_PADRAO);
    for (const t of Object.values(medicoes.tipo)) s.add(t);
    return Array.from(s);
  }, [medicoes.tipo]);

  // O BM 1 já nasce criado: quem pode editar não precisa clicar em «Criar BM 1».
  const criouBm1 = useRef(false);
  useEffect(() => {
    if (boletimCriadoNaMemoria || criouBm1.current || somenteLeitura || boletins.length > 0 || itens.length === 0) return;
    criouBm1.current = true;
    novoBoletim();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [somenteLeitura, boletins.length, itens.length]);

  if (boletins.length === 0) {
    return (
      <div className="flex h-full min-h-[60vh] w-full flex-1 items-center justify-center p-3 sm:p-4">
        <div role="status" className="flex flex-col items-center justify-center px-5 py-12 text-center">
          <div className="mb-5 flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-red-600/[0.12] ring-1 ring-red-600/20 dark:bg-red-500/15 dark:ring-red-500/25">
            <ClipboardList className="h-7 w-7 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
          </div>
          <h3 className="text-base font-semibold tracking-tight text-gray-900 dark:text-gray-50">
            Nenhum boletim de medição criado
          </h3>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-gray-600 dark:text-gray-400">
            {boletimCriadoNaMemoria
              ? 'Crie o boletim na aba Memória de Medições. Depois, o resultado aparece aqui.'
              : 'Crie um boletim para registrar as medições deste orçamento.'}
          </p>
          {!somenteLeitura && !boletimCriadoNaMemoria && (
            <button
              type="button"
              onClick={() => novoBoletim()}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-red-900/15 transition hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden />
              Criar BM 1
            </button>
          )}
        </div>
      </div>
    );
  }

  const thBase = `${gradeThStickyCls} w-[1%] min-w-[6rem] max-w-[10rem] whitespace-normal break-words px-2 py-1.5 text-center text-[11px] font-semibold uppercase leading-tight tracking-wide`;
  const thLinha = '!shadow-[inset_1px_0_0_0_rgb(209_213_219),inset_0_-1px_0_0_rgb(209_213_219)] dark:!shadow-[inset_1px_0_0_0_rgb(75_85_99),inset_0_-1px_0_0_rgb(75_85_99)]';
  const thSemLinhaEsq = '!shadow-[inset_0_-1px_0_0_rgb(209_213_219)] dark:!shadow-[inset_0_-1px_0_0_rgb(75_85_99)]';
  const th = `${thBase} ${thLinha}`;
  const thItem = `${thBase} ${thSemLinhaEsq}`;
  /** Segunda linha do cabeçalho: fica logo abaixo da primeira ao rolar (2rem). */
  const thSub = `${th} !top-8`;
  const tdBase = 'px-3 py-2.5 align-middle text-sm tabular-nums whitespace-nowrap text-gray-900 dark:text-gray-100';
  const bTitulo = 'border-l border-red-500/30 dark:border-red-900/40';
  const bSub = 'border-l border-gray-200 dark:border-gray-700';
  const td = 'px-3 py-2 text-sm tabular-nums whitespace-nowrap text-gray-900 dark:text-gray-50';
  const borda = 'border-b border-gray-200 dark:border-gray-700';
  const tdInput = 'p-0 border-b border-gray-200 dark:border-gray-700';
  const botao =
    'inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';
  const campo =
    'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 disabled:opacity-60 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-50';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Modal
        isOpen={editandoId !== null}
        onClose={() => setEditandoId(null)}
        title="Editar boletim"
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" onClick={() => setEditandoId(null)}>
              Cancelar
            </Button>
            <Button variant="error" onClick={salvarEdicao}>
              Salvar
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Nome</label>
            <input
              type="text"
              value={rascunho.nome}
              maxLength={40}
              placeholder={(() => {
                const b = boletins.find((x) => x.id === editandoId);
                return b ? `BM ${b.numero}` : 'BM';
              })()}
              onChange={(e) => setRascunho((r) => ({ ...r, nome: e.target.value }))}
              className={`${campo} w-full`}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Data inicial</label>
              <DatePickerField
                value={rascunho.inicio}
                onChange={(v) => setRascunho((r) => ({ ...r, inicio: v }))}
                placeholder="dd/mm/aaaa"
                max={rascunho.fim || undefined}
                aria-label="Data inicial"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Data final</label>
              <DatePickerField
                value={rascunho.fim}
                onChange={(v) => setRascunho((r) => ({ ...r, fim: v }))}
                placeholder="dd/mm/aaaa"
                min={rascunho.inicio || undefined}
                aria-label="Data final"
              />
            </div>
          </div>
          {rascunho.periodoTexto ? (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Período atual escrito à mão: {rascunho.periodoTexto}. Escolher as datas acima substitui esse texto.
            </p>
          ) : null}
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Observação</label>
            <textarea
              value={rascunho.obs}
              maxLength={300}
              rows={3}
              onChange={(e) => setRascunho((r) => ({ ...r, obs: e.target.value }))}
              placeholder="Opcional"
              className={`${campo} w-full`}
            />
          </div>
        </div>
      </Modal>

      {/* Boletins + ações numa linha só */}
      <div className="flex flex-wrap items-center gap-2">
        {boletins.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setAtivoId(b.id)}
            onDoubleClick={() => {
              if (!boletimCriadoNaMemoria) abrirEdicao(b);
            }}
            title={somenteLeitura || b.fechado || boletimCriadoNaMemoria ? undefined : 'Duplo clique para editar o boletim'}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-4 text-sm font-semibold ${
              ativo?.id === b.id && !somenteLeitura && !b.fechado && !boletimCriadoNaMemoria ? '!pr-[5px]' : ''
            } ${
              ativo?.id === b.id
                ? 'border-red-600 bg-red-600 text-white'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200'
            }`}
          >
            {b.fechado && <Lock className="h-3.5 w-3.5" />} {rotuloBoletim(b)}
            {ativo?.id === b.id && !somenteLeitura && !b.fechado && !boletimCriadoNaMemoria ? (
              <span
                role="button"
                tabIndex={0}
                aria-label="Editar boletim"
                title="Editar nome, período e observação"
                onClick={(e) => {
                  e.stopPropagation();
                  abrirEdicao(b);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation();
                    abrirEdicao(b);
                  }
                }}
                className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-md bg-white/20 text-white transition-colors hover:bg-white/30"
              >
                <Pencil className="h-3.5 w-3.5" />
              </span>
            ) : null}
          </button>
        ))}
        {!somenteLeitura && !boletimCriadoNaMemoria && (
          <button
            type="button"
            onClick={() => novoBoletim(true)}
            title="Novo boletim"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-dashed border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
          >
            <Plus className="h-4 w-4" />
          </button>
        )}
        {ativo && (
          <>
            {!boletimCriadoNaMemoria && <span className="mx-1 hidden h-6 w-px bg-gray-200 sm:block dark:bg-gray-700" />}
            {boletimCriadoNaMemoria ? null : ativo.periodo.trim() || ativo.obs?.trim() ? (
              (() => {
                const item =
                  'inline-flex h-10 min-w-0 items-center gap-2 text-sm text-gray-700 dark:text-gray-200';
                const temPeriodo = !!ativo.periodo.trim();
                const temObs = !!ativo.obs?.trim();
                return (
                  <>
                    {temPeriodo ? (
                      <div className={`${item} shrink-0 font-medium`}>
                        <CalendarDays className="h-4 w-4 shrink-0" />
                        <span className="whitespace-nowrap">{ativo.periodo.trim()}</span>
                      </div>
                    ) : null}
                    {temPeriodo && temObs ? (
                      <span className="mx-1 hidden h-6 w-px bg-gray-200 sm:block dark:bg-gray-700" />
                    ) : null}
                    {temObs ? (
                      <div className={`${item} max-w-[22rem]`} title={ativo.obs!.trim()}>
                        <StickyNote className="h-4 w-4 shrink-0" />
                        <span className="min-w-0 truncate">{ativo.obs!.trim()}</span>
                      </div>
                    ) : null}
                  </>
                );
              })()
            ) : !bloqueado ? (
              <button
                type="button"
                onClick={() => abrirEdicao(ativo)}
                className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
              >
                <CalendarDays className="h-4 w-4" />
                Definir período
              </button>
            ) : null}
            <div className="ml-auto flex items-center gap-1.5">
              <div className="relative w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar item"
                className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 disabled:opacity-60 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
              />
              </div>
              <button
                type="button"
                onClick={() => setFiltroAberto(true)}
                className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                  soComSaldo || ocultarAnteriores
                    ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                }`}
                aria-label="Abrir filtro"
                title="Filtro"
              >
                <Filter className="h-4 w-4" aria-hidden />
                {soComSaldo || ocultarAnteriores ? (
                  <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
                ) : null}
              </button>
              {!somenteLeitura && !boletimCriadoNaMemoria && (
                <button
                  type="button"
                  title={ativo.fechado ? 'Reabrir boletim' : 'Fechar boletim'}
                  onClick={() =>
                    mudarBoletim(
                      ativo.id,
                      ativo.fechado
                        ? { fechado: false, fechadoPor: undefined, fechadoEm: undefined }
                        : { fechado: true, fechadoPor: usuarioNome, fechadoEm: new Date().toISOString() }
                    )
                  }
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  {ativo.fechado ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                </button>
              )}
              {!somenteLeitura && !ativo.fechado && !boletimCriadoNaMemoria && (
                <button
                  type="button"
                  title="Excluir boletim"
                  onClick={() => excluirBoletim(ativo.id)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-red-300 bg-white text-red-600 hover:bg-red-50 dark:border-red-800 dark:bg-gray-800 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {MOSTRAR_COLUNA_TIPO && totais.porTipo.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
          {totais.porTipo.map(([tipo, v]) => (
            <span key={tipo} className="rounded-md bg-gray-100 px-2 py-1 tabular-nums dark:bg-gray-800">
              {tipo}: {brl(r2(v.comBdi))} <span className="text-xs text-gray-500">({brl(r2(v.semBdi))} s/ BDI)</span>
            </span>
          ))}
        </div>
      )}

      {problemas.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {problemas.length} {problemas.length === 1 ? 'item passou' : 'itens passaram'} da quantidade contratada:{' '}
            {problemas
              .slice(0, 8)
              .map((p) => p.it.numero)
              .join(', ')}
            {problemas.length > 8 ? '…' : ''}. Confira o acumulado (linha em vermelho).
          </span>
        </div>
      )}

      {/* Grade — mesmo padrão da aba Orçamento: título vermelho, subtítulo cinza, itens brancos */}
      <div className={gradeTableViewportCls}>
        <table className={`${gradeTableCls} min-w-full border-collapse bg-white dark:bg-gray-900`}>
          <thead>
            <tr className={`${gradeTableRowTrCls} [&>th]:!h-8 [&>th]:!min-h-0`}>
              <th rowSpan={2} className={`${thItem} w-[6.5rem] min-w-[6.5rem]`}>Item</th>
              <th rowSpan={2} className={`${th} min-w-[260px] text-left`}>Descrição</th>
              <th rowSpan={2} className={th}>Unidade</th>
              <th rowSpan={2} className={th}>Quantidade</th>
              <th rowSpan={2} className={th}>Preço unitário</th>
              {!ocultarAnteriores &&
                boletinsAnteriores.map((b) => (
                  <th key={`h-${b.id}`} colSpan={3} className={`${th} max-w-none`}>
                    {rotuloBoletim(b)}
                  </th>
                ))}
              <th colSpan={3} className={`${th} max-w-none`}>
                {ativo ? rotuloBoletim(ativo) : 'BM'}
              </th>
              <th colSpan={2} className={`${th} max-w-none`}>Acumulado</th>
              {!ocultarAnteriores && <th colSpan={2} className={`${th} max-w-none`}>Saldo</th>}
              {MOSTRAR_COLUNA_TIPO && <th rowSpan={2} className={th}>Tipo</th>}
              <th rowSpan={2} className={`${th} min-w-[14rem] max-w-none text-left`}>Observação</th>
            </tr>
            <tr className={`${gradeTableRowTrCls} [&>th]:!h-8 [&>th]:!min-h-0`}>
              {!ocultarAnteriores &&
                boletinsAnteriores.map((b) => (
                  <React.Fragment key={`h2-${b.id}`}>
                    <th className={thSub}>Quantidade</th>
                    <th className={thSub}>Porcentagem</th>
                    <th className={thSub}>Valor</th>
                  </React.Fragment>
                ))}
              <th className={thSub}>Quantidade</th>
              <th className={thSub}>Porcentagem</th>
              <th className={thSub}>Valor</th>
              <th className={thSub}>Quantidade</th>
              <th className={thSub}>Porcentagem</th>
              {!ocultarAnteriores && <th className={thSub}>Quantidade</th>}
              {!ocultarAnteriores && <th className={thSub}>Valor (R$)</th>}
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => {
              const kS = `s:${g.servicoNumero}|${g.servico}`;
              const servicoAberto = !fechados.has(kS);
              const resumoGrupo = (x: { contrato: number; acum: number; neste: number; nesteSem: number; porBm: Record<string, number> }, cls: string, bl: string) => (
                <>
                  {!ocultarAnteriores &&
                    boletinsAnteriores.map((b) => (
                      <React.Fragment key={`g-${b.id}`}>
                        <td className={`${bl} px-2 py-2.5`} />
                        <td className={`${bl} px-2 py-2.5 text-center text-sm font-semibold tabular-nums ${cls}`}>
                          {pct(x.contrato > 0 ? (x.porBm[b.id] ?? 0) / x.contrato : 0)}
                        </td>
                        <td className={`${bl} px-2 py-2.5 text-sm`}>
                          <Moeda valor={x.porBm[b.id] ?? 0} className={`font-semibold ${cls}`} />
                        </td>
                      </React.Fragment>
                    ))}
                  <td className={`${bl} px-2 py-2.5`} />
                  <td className={`${bl} px-2 py-2.5`} />
                  <td className={`${bl} px-2 py-2.5 text-sm`}>
                    <Moeda valor={x.neste} className={`font-semibold ${cls}`} />
                  </td>
                  <td className={`${bl} px-2 py-2.5`} />
                  <td className={`${bl} px-2 py-2.5 text-center text-sm font-semibold tabular-nums ${cls}`}>
                    {pct(x.contrato > 0 ? x.acum / x.contrato : 0)}
                  </td>
                  {!ocultarAnteriores && <td className={`${bl} px-2 py-2.5`} />}
                  {!ocultarAnteriores && (
                    <td className={`${bl} px-2 py-2.5 text-sm`}>
                      <Moeda valor={x.contrato - x.acum} className={`font-semibold ${cls}`} />
                    </td>
                  )}
                  {MOSTRAR_COLUNA_TIPO && <td className={`${bl} px-2 py-2.5`} />}
                  <td className={`${bl} px-2 py-2.5`} />
                </>
              );
              return (
                <React.Fragment key={kS}>
                  <tr
                    className={`${estiloTitulo?.className ?? 'bg-red-600 dark:bg-red-950/90'} ${gradeTableRowTrCls} ${gradeTituloSubtituloRowTrCls} cursor-pointer`}
                    style={estiloTitulo?.style}
                    onClick={() => alternarGrupo(kS)}
                  >
                    <td className="px-3 py-2.5 text-center text-sm font-bold tabular-nums text-white">{g.servicoNumero}</td>
                    <td colSpan={4} className={`px-3 py-2.5 ${bTitulo}`}>
                      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-white">
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 transition-transform duration-200 ${servicoAberto ? 'rotate-0' : '-rotate-90'}`}
                          aria-hidden
                        />
                        {g.servico}
                      </span>
                    </td>
                    {resumoGrupo(g, 'text-white', bTitulo)}
                  </tr>
                  {servicoAberto &&
                    g.subs.map((sb, sbIdx) => {
                      const kB = `b:${g.servicoNumero}|${sb.numero}|${sb.nome}`;
                      const subAberto = !fechados.has(kB);
                      return (
                        <React.Fragment key={kB}>
                          <tr
                            className={`${estiloSubtitulo?.className ?? 'border-b border-gray-200/90 bg-slate-200/90 dark:border-gray-800 dark:bg-gray-900'} ${sbIdx === 0 ? '!border-t-0 [&>td]:!border-t-0' : ''} ${gradeTableRowTrCls} ${gradeTituloSubtituloRowTrCls} cursor-pointer`}
                            style={estiloSubtitulo?.style}
                            onClick={() => alternarGrupo(kB)}
                          >
                            <td className="px-3 py-2.5 text-center text-xs font-semibold tabular-nums text-gray-800 dark:text-gray-200">
                              {sb.numero}
                            </td>
                            <td colSpan={4} className={`px-3 py-2.5 ${bSub}`}>
                              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-800 sm:text-xs dark:text-gray-200">
                                <ChevronDown
                                  className={`h-4 w-4 shrink-0 transition-transform duration-200 ${subAberto ? 'rotate-0' : '-rotate-90'}`}
                                  aria-hidden
                                />
                                {sb.nome}
                              </span>
                            </td>
                            {resumoGrupo(sb, 'text-gray-900 dark:text-gray-100', bSub)}
                          </tr>
                          {subAberto &&
                            sb.linhas.map((l) => (
                              <tr
                                key={l.it.key}
                                className={`border-b border-gray-100/90 hover:bg-gray-50/90 dark:border-gray-700/90 dark:hover:bg-gray-800/95 [&>td]:border-b [&>td]:border-gray-200 dark:[&>td]:border-gray-700 ${gradeTableRowTrCls} ${
                                  l.excedeu
                                    ? 'bg-red-50 dark:bg-red-950/40'
                                    : l.completo
                                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                                      : 'bg-white dark:bg-gray-800'
                                }`}
                              >
                                <td className={`${tdBase} text-center font-medium`}>{l.it.numero}</td>
                                <td
                                  className={`${tdBase} ${bSub} min-w-[260px] max-w-[min(520px,55vw)] truncate`}
                                  title={l.it.descricao}
                                >
                                  {l.it.descricao}
                                </td>
                                <td className={`${tdBase} ${bSub} text-center`}>{l.it.und}</td>
                                <td className={`${tdBase} ${bSub} text-center`}>{num(l.it.qtd, 4)}</td>
                                <td className={`${tdBase} ${bSub}`}>
                                  <Moeda valor={l.it.puBdiDesc} />
                                </td>
                                {!ocultarAnteriores &&
                                  boletinsAnteriores.map((b) => {
                                    const q = medidoNoBoletim(l.it.key, b.id);
                                    return (
                                      <React.Fragment key={`c-${l.it.key}-${b.id}`}>
                                        <td className={`${tdBase} ${bSub} text-center`}>{q ? num(q, 4) : '0,00'}</td>
                                        <td className={`${tdBase} ${bSub} text-center`}>
                                          {q && l.it.qtd > 0 ? pct(q / l.it.qtd) : '0,00%'}
                                        </td>
                                        <td className={`${tdBase} ${bSub}`}>
                                          <Moeda valor={q * l.it.puBdiDesc} />
                                        </td>
                                      </React.Fragment>
                                    );
                                  })}
                                <td className={`p-0 ${bSub}`}>
                                  <input
                                    value={
                                      edicao?.key === l.it.key && edicao.campo === 'qtd'
                                        ? edicao.texto
                                        : l.neste
                                          ? num(l.neste, 4)
                                          : ''
                                    }
                                    disabled={bloqueado || !!quantidadePelaMemoria}
                                    title={quantidadePelaMemoria ? 'Lance na aba Memória de Medições' : undefined}
                                    inputMode="decimal"
                                    onFocus={() =>
                                      setEdicao({ key: l.it.key, campo: 'qtd', texto: l.neste ? num(l.neste, 4) : '' })
                                    }
                                    onChange={(e) => {
                                      const texto = e.target.value;
                                      setEdicao({ key: l.it.key, campo: 'qtd', texto });
                                      lancarQtd(l.it.key, lerNumero(texto));
                                    }}
                                    onBlur={() => setEdicao(null)}
                                    className={`${inputGradeCls} min-w-[6.5rem] text-center tabular-nums disabled:cursor-not-allowed disabled:opacity-50`}
                                  />
                                </td>
                                <td className={`p-0 ${bSub}`}>
                                  <input
                                    value={
                                      edicao?.key === l.it.key && edicao.campo === 'pct'
                                        ? edicao.texto
                                        : l.neste
                                          ? num(l.pctNeste * 100, 2)
                                          : ''
                                    }
                                    disabled={bloqueado || !!quantidadePelaMemoria || l.it.qtd <= 0}
                                    title={quantidadePelaMemoria ? 'Lance na aba Memória de Medições' : undefined}
                                    inputMode="decimal"
                                    onFocus={() =>
                                      setEdicao({ key: l.it.key, campo: 'pct', texto: l.neste ? num(l.pctNeste * 100, 2) : '' })
                                    }
                                    onChange={(e) => {
                                      const texto = e.target.value;
                                      setEdicao({ key: l.it.key, campo: 'pct', texto });
                                      const v = lerNumero(texto);
                                      lancarQtd(l.it.key, v == null ? null : (v / 100) * l.it.qtd);
                                    }}
                                    onBlur={() => setEdicao(null)}
                                    className={`${inputGradeCls} min-w-[5rem] text-center tabular-nums disabled:cursor-not-allowed disabled:opacity-50`}
                                  />
                                </td>
                                <td className={`${tdBase} ${bSub}`}>
                                  <Moeda valor={l.valorNesteBdi} className="font-semibold" />
                                </td>
                                <td className={`${tdBase} ${bSub} text-center`}>
                                  <span className="inline-flex items-center gap-1">
                                    {l.excedeu && <AlertTriangle className="h-3.5 w-3.5 text-red-600" />}
                                    {l.completo && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                                    {num(l.acumulado, 4)}
                                  </span>
                                </td>
                                <td
                                  className={`${tdBase} ${bSub} text-center ${l.excedeu ? 'font-bold text-red-700 dark:text-red-300' : ''}`}
                                >
                                  {pct(l.pctAcum)}
                                </td>
                                {!ocultarAnteriores && (
                                  <td
                                    className={`${tdBase} ${bSub} text-center ${l.saldo < -EPS ? 'text-red-700 dark:text-red-300' : ''}`}
                                  >
                                    {num(l.saldo, 4)}
                                  </td>
                                )}
                                {!ocultarAnteriores && (
                                  <td className={`${tdBase} ${bSub}`}>
                                    <Moeda valor={l.saldo * l.it.puBdiDesc} />
                                  </td>
                                )}
                                {MOSTRAR_COLUNA_TIPO && (
                                <td className={`p-0 ${bSub}`}>
                                  <StringSingleSelectDropdown
                                    className="h-full w-full"
                                    triggerClassName={`${selectGradeSemSetaCls} min-w-[7rem] !text-sm !font-normal`}
                                    hideChevron
                                    disableSearch
                                    allowEmpty={false}
                                    matchTriggerWidth
                                    disabled={bloqueado}
                                    value={l.tipo}
                                    onChange={(v) => mudarTipo(l.it.key, v)}
                                    options={tiposDisponiveis}
                                  />
                                </td>
                                )}
                                <td className={`p-0 ${bSub}`}>
                                  <input
                                    key={`o-${l.it.key}-${ativo?.id}`}
                                    defaultValue={ativo ? (medicoes.obs[l.it.key]?.[ativo.id] ?? '') : ''}
                                    disabled={bloqueado}
                                    onBlur={(e) => lancarObs(l.it.key, e.target.value)}
                                    className={`${inputGradeCls} min-w-[14rem] disabled:cursor-not-allowed disabled:opacity-50`}
                                  />
                                </td>
                              </tr>
                            ))}
                        </React.Fragment>
                      );
                    })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <Modal isOpen={filtroAberto} onClose={() => setFiltroAberto(false)} title="Filtros" size="md">
        <div className="space-y-4">
          <Checkbox checked={soComSaldo} onChange={setSoComSaldo} label="Só itens com saldo" />
          <Checkbox checked={ocultarAnteriores} onChange={setOcultarAnteriores} label="Ocultar colunas de anterior e saldo" />
          <div className="flex justify-end gap-3 border-t border-gray-200 pt-4 dark:border-gray-700">
            <button
              type="button"
              onClick={() => {
                setSoComSaldo(false);
                setOcultarAnteriores(false);
              }}
              disabled={!soComSaldo && !ocultarAnteriores}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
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
    </div>
  );
}
