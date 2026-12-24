'use client';

import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ListPlus, Merge, Plus, Trash2, X } from 'lucide-react';
import {
  type CampoFormulaMedicao,
  type DimensoesItem,
  type LinhaMedicao,
  type TipoUnidadeFormula
} from './orcamentoMedicaoTypes';
import {
  areaExibidaLinha,
  ajudaFuncaoAberta,
  avaliarFormulaMedicao,
  calcularQuantidadeLinha,
  prefixoFuncaoNoCursor,
  sugestoesFuncaoFormula,
  type AjudaFuncaoFormula,
  linhasMedicaoEfetivas,
  volumeExibidoLinha,
} from './orcamentoMedicaoCalc';
import type { CampoExplicacaoMedicao } from './orcamentoMedicaoCalc';
import {
  gradeTableCls,
  gradeTableRowTrCls,
  inputGradeCls
} from './orcamentoGradeCellClasses';
import { ActionMenuOverlay } from '@/components/ui/ActionMenuOverlay';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { MultiSelectSearchDropdown } from '@/components/ui/MultiSelectSearchDropdown';

/** Painel de medições (C, L, H, %, N, A, V) — aba Memorial de cálculo (layout em tabela, padrão das demais abas). */
type Props = {
  rowKey: string;
  tipoUnidade: TipoUnidadeFormula;
  /** Número do item na ordem do orçamento (ex.: 1.2.3), como na planilha analítica. */
  itemRotulo: string;
  itemDescricao: string;
  /** Unidade da composição (cadastro) ou derivada do tipo de medição. */
  unidadeMedida: string;
  /** Quantidade efetiva no orçamento (UN) — inclui regras como caçamba 4 m³ derivada da carga. */
  quantidadeUn?: number;
  /** Valor unitário do serviço sem BDI, mostrado no cabeçalho do item. */
  precoUnitarioSemBdi?: number | null;
  /** Caçamba 4 m³: quantidade vem da carga de entulho; não editar aqui. */
  quantidadeUnReadOnly?: boolean;
  onQuantidadeUnChange?: (n: number) => void;
  /**
   * Itens "un" no orçamento com `usarMemoriaCalculo`: em vez do campo único de quantidade,
   * mostra uma lista de quantidades por local (soma simples, sem fórmula C×L×H).
   */
  modoContagemLista?: boolean;
  onAddLinhaContagem?: (inserirAposIdx?: number) => void;
  onUpdateLinhaContagem?: (idx: number, campo: 'descricao' | 'quantidade', valor: string | number) => void;
  onRemoveLinhaContagem?: (idx: number) => void;
  dim: DimensoesItem;
  updateLinhaMedicao: (
    itemKey: string,
    idx: number,
    campo: keyof LinhaMedicao,
    valor: number | string,
    opts?: { formulaRaw?: string }
  ) => void;
  updateRotuloColunaMedicao?: (
    campo: 'descricao' | 'C' | 'L' | 'H' | 'N' | 'pct' | 'detalhes',
    rotulo: string
  ) => void;
  updateObservacaoMedicao?: (texto: string) => void;
  addLinhaMedicao: (itemKey: string, inserirAposIdx?: number) => void;
  /** Insere várias linhas de uma vez (a colagem cria as que não existem abaixo). `aposIdx` -1 insere no início. */
  inserirLinhasMedicao: (itemKey: string, aposIdx: number, quantidade: number) => void;
  addLinhaCabecalhoSecaoMedicao: (
    itemKey: string,
    inserirAposIdx?: number,
    descricao?: string | string[]
  ) => void;
  removeLinhaMedicao: (itemKey: string, idx: number) => void;
  /** Mescla (span > 1) ou desfaz (span <= 1) células de Descrição/Detalhes a partir da linha `idx`. */
  definirMesclagemMedicao: (itemKey: string, campo: 'mesclaDescricao' | 'mesclaDetalhes', idx: number, span: number) => void;
  estiloTitulo?: React.CSSProperties;
  /** Bloqueia edição (orçamento/memorial travados). */
  readOnly?: boolean;
  /**
   * Dentro do quadrante do serviço: remove borda/raio externos para não ficar
   * card-dentro-de-card.
   */
  embedded?: boolean;
  /** Outras memórias que podem entrar como linha desta composição. */
  memoriasDisponiveis?: { key: string; rotulo: string; descricao: string; unidade?: string }[];
  onMemoriasIncluidasChange?: (chaves: string[]) => void;
  /**
   * Resolve `{rótulo!linha!coluna}` de outra composição (linha 1-based na memória dela).
   * Colunas: C, L, H, N, %, A, V, SUB.
   */
  resolverFormulaExterna?: (rotulo: string, linha: number, campo: string) => number | null;
  /** Volta a memória deste item para um snapshot (Ctrl+Z / Ctrl+Y). */
  restaurarDimensoes?: (dim: DimensoesItem) => void;
};

/**
 * Larguras da grade: a 1ª linha do thead (item) ocupa a coluna Descrição + colSpan no restante;
 * `<colgroup>` define a grade de fato (w-* nas células sozinho não segura o layout).
 */
const COLS_MEDIC_PCT = { item: 6, desc: 35, med: 6.5 } as const;

const colDesc = 'min-w-[18rem] sm:min-w-[22rem]';
const colMed = 'min-w-[2.75rem] max-w-[4.25rem]';

/** Altura fixa igual em rótulos, dados e total (a faixa do item pode crescer com o texto). */
const MEMORIAL_ROW_H = 'h-[2.75rem] max-h-[2.75rem] box-border';
const MEMORIAL_TITLE_ROW_MIN_H = 'min-h-[2.75rem] box-border';
/** Sticky da 2ª linha do thead — `top` vem da altura real da faixa do item. */
const memorialThStickySecondBase =
  'sticky z-[19] bg-[var(--orc-header-bg,#f9fafb)] text-[var(--orc-header-fg,#4b5563)] !shadow-none';
const thFirst =
  `${MEMORIAL_ROW_H} px-3 sm:px-3.5 py-0 text-left text-[11px] font-bold uppercase tracking-wide bg-[var(--orc-header-bg,#f9fafb)] text-[var(--orc-header-fg,#4b5563)] border-b border-r border-gray-200 dark:border-gray-600 ${colDesc}`;
const thRest =
  `${MEMORIAL_ROW_H} px-2 sm:px-3 py-0 text-center text-[11px] font-bold uppercase tracking-wide bg-[var(--orc-header-bg,#f9fafb)] text-[var(--orc-header-fg,#4b5563)] border-b border-r border-gray-200 dark:border-gray-600 ${colMed}`;
/** Só no thead da grade de colunas (não reutilizar em linhas de seção do tbody). */
const thFirstSticky = `${memorialThStickySecondBase} ${thFirst}`;
const thRestSticky = `${memorialThStickySecondBase} ${thRest}`;
/** Coluna estreita à esquerda (nº do item): células vazias abaixo da faixa do item. */
const tdItemCol = `${MEMORIAL_ROW_H} border-b border-r border-gray-200 bg-white p-0 dark:border-gray-600 dark:bg-gray-900`;
const tdFirst =
  `${MEMORIAL_ROW_H} px-3 sm:px-3.5 py-0 align-middle text-left border-b border-r border-gray-200 bg-white dark:border-gray-600 dark:bg-gray-900 ${colDesc}`;
const tdRest =
  `${MEMORIAL_ROW_H} px-2 sm:px-3 py-0 align-middle border-b border-r border-gray-200 bg-white text-center dark:border-gray-600 dark:bg-gray-900 ${colMed}`;
/** Corpo da tabela: sem padding no td para o input cobrir a célula inteira (borda de foco = borda da célula). */
const tdFirstBody =
  `${MEMORIAL_ROW_H} relative p-0 align-middle text-left border-b border-r border-gray-200 bg-white dark:border-gray-600 dark:bg-gray-900 ${colDesc}`;
/** Descrição da memória: a linha cresce para a descrição quebrar em vez de ficar cortada. */
const tdFirstBodyQuebra = tdFirstBody.replace(' max-h-[2.75rem]', '');
const tdRestBody =
  `${MEMORIAL_ROW_H} relative p-0 align-middle border-b border-r border-gray-200 bg-white text-center focus-within:z-[4] dark:border-gray-600 dark:bg-gray-900 ${colMed}`;
const tdCalc =
  `${MEMORIAL_ROW_H} px-2 sm:px-3 py-0 text-center tabular-nums text-sm font-bold text-gray-900 dark:text-gray-100 border-b border-r border-gray-200 bg-white dark:border-gray-600 dark:bg-gray-900 ${colMed}`;
const tdCalcBody =
  `${MEMORIAL_ROW_H} relative p-0 text-center tabular-nums text-sm font-bold text-gray-900 focus-within:z-[4] dark:text-gray-100 border-b border-r border-gray-200 bg-white dark:border-gray-600 dark:bg-gray-900 ${colMed}`;
const inputCls = `${inputGradeCls} !min-h-0 !h-full !py-0 focus:!bg-transparent dark:focus:!bg-transparent`;
/** O foco global zera o box-shadow do input; a borda vermelha fica no contêiner. */
const caixaFocoDescricaoQuebraCls =
  'relative min-h-[2.75rem] w-full focus-within:z-[3] focus-within:shadow-[inset_0_0_0_2px_#dc2626] dark:focus-within:shadow-[inset_0_0_0_2px_#f87171]';
/** Célula mesclada: o anel de foco fica no <td> inteiro (o campo cobre as linhas unidas). */
const CLASSE_FOCO_MESCLADA =
  'focus-within:z-[3] focus-within:shadow-[inset_0_0_0_2px_#dc2626] dark:focus-within:shadow-[inset_0_0_0_2px_#f87171]';
const caixaFocoDescricaoCls =
  'relative h-full w-full focus-within:z-[3] focus-within:shadow-[inset_0_0_0_2px_#dc2626] dark:focus-within:shadow-[inset_0_0_0_2px_#f87171]';
/** Texto editável com a mesma leitura visual do &lt;th&gt; da coluna Descrição (memória). */
const inputThDescricaoCls =
  'box-border h-full min-h-0 w-full min-w-0 border-0 rounded-none bg-transparent px-3 py-0 text-left text-[11px] font-bold uppercase tracking-wide text-[var(--orc-header-fg,#4b5563)] shadow-none outline-none ring-0 placeholder:text-gray-400 dark:placeholder:text-slate-500 sm:px-3.5 focus:z-[1] focus:bg-transparent focus:shadow-none focus:outline-none focus:ring-0 dark:focus:bg-transparent disabled:cursor-not-allowed disabled:opacity-60';
const inputThRotuloCls =
  'box-border h-full min-h-0 w-full min-w-0 border-0 rounded-none bg-transparent px-1 py-0 text-center text-[11px] font-bold tracking-wide text-[var(--orc-header-fg,#374151)] shadow-none outline-none ring-0 placeholder:text-gray-400 dark:placeholder:text-slate-500 focus:z-[1] focus:bg-transparent focus:shadow-none focus:outline-none focus:ring-0 dark:focus:bg-transparent disabled:cursor-not-allowed disabled:opacity-60';
const rotuloFixoCls =
  'flex h-full w-full cursor-cell select-none items-center justify-center px-1 text-[11px] font-bold uppercase tracking-wide text-[var(--orc-header-fg,#4b5563)] outline-none';

const MEMORIAL_COMMIT_MS = 180;

/** Tokens clicáveis na fórmula. Na mesma linha: C, L, H, N, %, A, V, SUB. */
type FormulaPickToken = 'C' | 'L' | 'H' | 'N' | '%' | 'A' | 'V' | 'SUB';

type FormulaRowCtx = {
  C: number;
  L: number;
  H: number;
  N: number;
  empolamento: number;
  A: number;
  V: number;
  SUB: number;
};

type FormulaPickSession = {
  itemKey: string;
  idx: number;
  campo: string;
  /** Texto atual da fórmula, para marcar só as células já escolhidas. */
  formula: string;
  insert: (token: string) => void;
};

type FormulaPickApi = {
  session: FormulaPickSession | null;
  setSession: (session: FormulaPickSession | null) => void;
  setFormula: (itemKey: string, formula: string) => void;
  clearIf: (itemKey: string) => void;
};

const MemorialFormulaPickContext = React.createContext<FormulaPickApi | null>(null);

/** Uma sessão de fórmula compartilhada por todas as memórias da aba. */
export function MemorialFormulaPickProvider({ children }: { children: React.ReactNode }) {
  const [session, setSessionState] = useState<FormulaPickSession | null>(null);
  const setSession = useCallback((next: FormulaPickSession | null) => {
    setSessionState(next);
  }, []);
  const setFormula = useCallback((itemKey: string, formula: string) => {
    setSessionState(cur => {
      if (!cur || cur.itemKey !== itemKey || cur.formula === formula) return cur;
      return { ...cur, formula };
    });
  }, []);
  const clearIf = useCallback((itemKey: string) => {
    setSessionState(cur => (cur?.itemKey === itemKey ? null : cur));
  }, []);
  const value = useMemo(
    () => ({ session, setSession, setFormula, clearIf }),
    [session, setSession, setFormula, clearIf]
  );
  return (
    <MemorialFormulaPickContext.Provider value={value}>
      <style>{`html.medicao-selecionando, html.medicao-selecionando * { user-select: none !important; cursor: cell !important; }
@keyframes medicao-tracejado-corre { to { stroke-dashoffset: -10; } }
.medicao-tracejado-corre { animation: medicao-tracejado-corre 0.45s linear infinite; }
@media (prefers-reduced-motion: reduce) { .medicao-tracejado-corre { animation: none; } }`}</style>
      {children}
    </MemorialFormulaPickContext.Provider>
  );
}

function useMemorialFormulaPick() {
  return React.useContext(MemorialFormulaPickContext);
}

/** Colunas da grade na ordem da tela: descrição, C, L, H, %, N, A, V, subtotal. */
const COLUNAS_MEDICAO = ['detalhes', 'descricao', 'C', 'L', 'H', 'empol', 'N', 'A', 'V', 'subtotal'] as const;
/** Índice da coluna Descrição (a coluna 0 é Detalhes). */
const COL_DESC = 1;
type ColunaMedicao = (typeof COLUNAS_MEDICAO)[number];

type FaixaMedicao = { idxIni: number; idxFim: number; colIni: number; colFim: number };

type TipoLinhaCopiaMedicao = 'rotulos' | 'secao' | 'dados';

type CopiaCelulaMedicao = {
  rowKey: string;
  rotulo: string;
  faixa: FaixaMedicao;
  /** Posição da primeira linha entre as linhas de dados (a mesma numeração das referências). */
  linhaDados: number;
  /** Linhas × colunas, na ordem da faixa (rótulos, seção ou dados). */
  celulas: string[][];
  /** Uma entrada por linha de `celulas`. */
  tiposLinha?: TipoLinhaCopiaMedicao[];
  texto: string;
};

/** Linha dos rótulos das colunas (DESCRIÇÃO, C, L, H…). Não é uma linha de medição. */
const LINHA_ROTULOS = -1;

function normalizarFaixa(a: { idx: number; col: number }, b: { idx: number; col: number }): FaixaMedicao {
  return {
    idxIni: Math.min(a.idx, b.idx),
    idxFim: Math.max(a.idx, b.idx),
    colIni: Math.min(a.col, b.col),
    colFim: Math.max(a.col, b.col),
  };
}

function faixaContem(f: FaixaMedicao | null | undefined, idx: number, col: number) {
  return !!f && idx >= f.idxIni && idx <= f.idxFim && col >= f.colIni && col <= f.colFim;
}

/** A área de transferência do Windows troca \n por \r\n e pode acrescentar uma quebra no fim. */
function mesmoTextoCopiado(colado: string, copiado: string) {
  const norm = (s: string) => s.replace(/\r/g, '').replace(/\n+$/, '');
  return norm(colado) === norm(copiado);
}

/** Texto colado de planilha: linhas por quebra, colunas por tab. */
function blocoDoTexto(texto: string): string[][] {
  const linhas = String(texto ?? '').replace(/\r/g, '').split('\n');
  if (linhas.length > 1 && linhas[linhas.length - 1] === '') linhas.pop();
  return linhas.map(l => l.split('\t'));
}

/** A mesma cópia em tabela HTML, para o Excel e afins manterem o cabeçalho destacado. */
function htmlDaCopia(copia: CopiaCelulaMedicao) {
  const limpar = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const borda = 'border:1px solid #cbd5e1;padding:2px 8px';
  const linhas = copia.celulas.map((linha, i) => {
    const cabecalho = (copia.tiposLinha?.[i] ?? 'dados') !== 'dados';
    const tag = cabecalho ? 'th' : 'td';
    const estilo = cabecalho ? `${borda};background:#e2e8f0;color:#475569;font-weight:bold` : borda;
    return `<tr>${linha.map(c => `<${tag} style="${estilo}">${limpar(c)}</${tag}>`).join('')}</tr>`;
  });
  return `<table style="border-collapse:collapse">${linhas.join('')}</table>`;
}

type CaixaContorno = { left: number; top: number; width: number; height: number };

/** Cantos da faixa. O cabeçalho sticky entra sempre que a seleção o inclui. */
function celulasCantoFaixa(raiz: HTMLElement, faixa: FaixaMedicao): HTMLElement[] {
  const { idxIni, idxFim, colIni, colFim } = faixa;
  const linhas = idxIni === idxFim ? [idxIni] : [idxIni, idxFim];
  const cols = colIni === colFim ? [colIni] : [colIni, colFim];
  const els: HTMLElement[] = [];
  for (const idx of linhas) {
    const tr = raiz.querySelector<HTMLElement>(`[data-linha-medicao="${idx}"]`);
    if (!tr) continue;
    for (const col of cols) {
      const el = tr.querySelector<HTMLElement>(`[data-col-medicao="${col}"]`);
      if (el) els.push(el);
    }
  }
  return els;
}

/** Botão «Mesclar células» junto da seleção de Descrição/Detalhes. */
function BotaoMesclarSelecao({
  raiz,
  faixa,
  onMesclar,
}: {
  raiz: HTMLElement | null;
  faixa: FaixaMedicao;
  onMesclar: () => void;
}) {
  const [pos, setPos] = useState<{ right: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const colocar = () => {
      if (!raiz) {
        setPos(null);
        return;
      }
      let right = -Infinity;
      let bottom = -Infinity;
      for (const el of celulasCantoFaixa(raiz, faixa)) {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        right = Math.max(right, r.right);
        bottom = Math.max(bottom, r.bottom);
      }
      if (!Number.isFinite(right)) {
        setPos(null);
        return;
      }
      setPos({ right: Math.min(right, window.innerWidth - 8), top: Math.min(bottom + 6, window.innerHeight - 64) });
    };
    colocar();
    window.addEventListener('scroll', colocar, true);
    window.addEventListener('resize', colocar);
    return () => {
      window.removeEventListener('scroll', colocar, true);
      window.removeEventListener('resize', colocar);
    };
  }, [raiz, faixa.idxIni, faixa.idxFim, faixa.colIni, faixa.colFim]);

  if (!pos) return null;
  return createPortal(
    <div
      className="pointer-events-none fixed z-[80] -translate-x-full"
      style={{ left: pos.right, top: pos.top }}
      role="status"
    >
      <div
        data-soma-tooltip
        className="rounded-md border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-600 dark:bg-gray-900"
      >
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onMesclar}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-red-700"
        >
          <Merge className="h-3.5 w-3.5" aria-hidden />
          Mesclar células
        </button>
      </div>
    </div>,
    document.body
  );
}

/** Caixa no conteúdo da tabela. Assim o traço rola com as células, sem perseguir o scroll. */
function caixaDaFaixa(raiz: HTMLElement, faixa: FaixaMedicao): CaixaContorno | null {
  const els = celulasCantoFaixa(raiz, faixa);
  if (!els.length) return null;
  const port = raiz.getBoundingClientRect();
  const sl = raiz.scrollLeft;
  const st = raiz.scrollTop;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  let achou = false;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const bl = el.clientLeft;
    const bt = el.clientTop;
    const br = Math.max(0, el.offsetWidth - el.clientWidth - bl);
    const bb = Math.max(0, el.offsetHeight - el.clientHeight - bt);
    achou = true;
    left = Math.min(left, r.left - port.left + sl + bl);
    top = Math.min(top, r.top - port.top + st + bt);
    right = Math.max(right, r.right - port.left + sl - br);
    bottom = Math.max(bottom, r.bottom - port.top + st - bb);
  }
  if (!achou) return null;
  const width = right - left;
  const height = bottom - top;
  if (width < 4 || height < 4) return null;
  return { left, top, width, height };
}

/**
 * Retângulo contínuo em volta da faixa, dentro da tabela (z acima do cabeçalho sticky).
 * Fica no fluxo do scroll: o navegador move o traço junto com as células.
 */
function ContornoFaixa({
  faixa,
  tipo,
  raizRef,
}: {
  faixa: FaixaMedicao;
  tipo: 'selecao' | 'copia';
  raizRef: React.RefObject<HTMLDivElement | null>;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const rectRef = useRef<SVGRectElement | null>(null);
  const aplicarRef = useRef<(() => void) | null>(null);
  const faixaRef = useRef(faixa);
  faixaRef.current = faixa;
  const { idxIni, idxFim, colIni, colFim } = faixa;
  const tracejado = tipo === 'copia';
  const traco = 2;

  useLayoutEffect(() => {
    const svg = svgRef.current;
    const rect = rectRef.current;
    const raiz = raizRef.current;
    if (!svg || !rect || !raiz) return;

    const aplicar = () => {
      const box = caixaDaFaixa(raiz, faixaRef.current);
      if (!box) {
        svg.style.visibility = 'hidden';
        return;
      }
      svg.style.visibility = 'visible';
      svg.style.left = `${box.left}px`;
      svg.style.top = `${box.top}px`;
      svg.style.width = `${box.width}px`;
      svg.style.height = `${box.height}px`;
      rect.setAttribute('width', String(Math.max(0, box.width - traco)));
      rect.setAttribute('height', String(Math.max(0, box.height - traco)));
    };

    aplicarRef.current = aplicar;
    aplicar();
    // O contorno acompanha qualquer mudança de tamanho: a tabela, as linhas e as células dos cantos
    // (ao arrastar, o texto quebra e a altura/largura mudam depois do primeiro cálculo).
    const obs = new ResizeObserver(aplicar);
    obs.observe(raiz);
    const tabela = raiz.querySelector('table');
    if (tabela) obs.observe(tabela);
    for (const el of celulasCantoFaixa(raiz, faixaRef.current)) obs.observe(el);
    window.addEventListener('resize', aplicar);
    const raf = requestAnimationFrame(aplicar);
    return () => {
      cancelAnimationFrame(raf);
      obs.disconnect();
      window.removeEventListener('resize', aplicar);
    };
  }, [colFim, colIni, idxFim, idxIni, raizRef, traco]);

  // Reposiciona a cada renderização (conteúdo/linhas mudam sem alterar a faixa).
  useLayoutEffect(() => {
    aplicarRef.current?.();
  });

  return (
    <svg
      ref={svgRef}
      aria-hidden
      className="pointer-events-none absolute z-[32] overflow-visible text-red-600 dark:text-red-400"
    >
      <rect
        ref={rectRef}
        x={traco / 2}
        y={traco / 2}
        fill="none"
        stroke="currentColor"
        strokeWidth={traco}
        strokeDasharray={tracejado ? '6 4' : undefined}
        className={tracejado ? 'medicao-tracejado-corre' : undefined}
        strokeLinejoin="miter"
      />
    </svg>
  );
}

let copiaCelulaMedicao: CopiaCelulaMedicao | null = null;
const ouvintesCopiaMedicao = new Set<() => void>();

function definirCopiaCelulaMedicao(next: CopiaCelulaMedicao | null) {
  copiaCelulaMedicao = next;
  ouvintesCopiaMedicao.forEach(fn => fn());
}

function useCopiaCelulaMedicao() {
  return React.useSyncExternalStore(
    fn => {
      ouvintesCopiaMedicao.add(fn);
      return () => {
        ouvintesCopiaMedicao.delete(fn);
      };
    },
    () => copiaCelulaMedicao,
    () => null
  );
}

/**
 * Referências a linhas andam junto com a linha ao copiar/arrastar, como no Excel: vale para a própria composição
 * e para as outras ({1.1.1!3!N} vira {1.1.1!4!N} na linha de baixo). A linha T (total) não muda.
 */
function deslocarFormulaLinhas(formula: string, _rotulo: string, delta: number): string {
  if (!delta || !formula.trimStart().startsWith('=')) return formula;
  return formula.replace(
    /\{([^{}!]+)!(\d+|T)!(SUB|C|L|H|N|%|A|V)\}/gi,
    (bruto, r: string, lin: string, col: string) => {
      if (/^t$/i.test(lin)) return bruto;
      return `{${r}!${Math.max(1, Number(lin) + delta)}!${col}}`;
    }
  );
}

/** Exibição fixa com duas casas, no mesmo formato dos valores do orçamento (0,00). */
function formatMedicaoCentavos(n: number): string {
  const v = Number.isFinite(n) ? n : 0;
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Campo vazio mostra o placeholder. Só escreve o número quando há valor. */
function formatMedicaoCampo(n: number): string {
  if (!Number.isFinite(n) || n === 0) return '';
  return formatMedicaoCentavos(n);
}

function parseMedicaoBlurNumber(
  raw: string,
  rowCtx?: FormulaRowCtx,
  resolverExterna?: (rotulo: string, linha: number, campo: string) => number | null
): number | null {
  return avaliarFormulaMedicao(raw, rowCtx, resolverExterna);
}

function parseDraftKeyMedicao(draftKey: string): { idx: number; campo: string } | null {
  const parts = draftKey.split('|');
  if (parts.length < 2) return null;
  const campo = parts[parts.length - 1]!;
  const idx = Number(parts[parts.length - 2]);
  if (!Number.isFinite(idx)) return null;
  return { idx, campo };
}

function tokenDoCampoMedicao(campo: string): FormulaPickToken | null {
  if (campo === 'C' || campo === 'L' || campo === 'H' || campo === 'N') return campo;
  if (campo === 'empol') return '%';
  if (campo === 'A' || campo === 'V') return campo;
  if (campo === 'subtotal') return 'SUB';
  return null;
}

const COR_FATOR_EXPLICACAO: Record<CampoExplicacaoMedicao, { celula: string; texto: string }> = {
  C: {
    celula: '!bg-sky-100 ring-2 ring-inset ring-sky-500 dark:!bg-sky-950/80 dark:ring-sky-400',
    texto: '!text-sky-800 dark:!text-sky-200',
  },
  L: {
    celula: '!bg-emerald-100 ring-2 ring-inset ring-emerald-500 dark:!bg-emerald-950/80 dark:ring-emerald-400',
    texto: '!text-emerald-800 dark:!text-emerald-200',
  },
  H: {
    celula: '!bg-amber-100 ring-2 ring-inset ring-amber-500 dark:!bg-amber-950/80 dark:ring-amber-400',
    texto: '!text-amber-800 dark:!text-amber-200',
  },
  N: {
    celula: '!bg-violet-100 ring-2 ring-inset ring-violet-500 dark:!bg-violet-950/80 dark:ring-violet-400',
    texto: '!text-violet-800 dark:!text-violet-200',
  },
};

export const PALETA_FORMULA: { celula: string; texto: string }[] = [
  COR_FATOR_EXPLICACAO.C,
  COR_FATOR_EXPLICACAO.L,
  COR_FATOR_EXPLICACAO.H,
  COR_FATOR_EXPLICACAO.N,
  {
    celula: '!bg-rose-100 ring-2 ring-inset ring-rose-500 dark:!bg-rose-950/80 dark:ring-rose-400',
    texto: '!text-rose-800 dark:!text-rose-200',
  },
  {
    celula: '!bg-cyan-100 ring-2 ring-inset ring-cyan-500 dark:!bg-cyan-950/80 dark:ring-cyan-400',
    texto: '!text-cyan-800 dark:!text-cyan-200',
  },
  {
    celula: '!bg-orange-100 ring-2 ring-inset ring-orange-500 dark:!bg-orange-950/80 dark:ring-orange-400',
    texto: '!text-orange-800 dark:!text-orange-200',
  },
  {
    celula: '!bg-fuchsia-100 ring-2 ring-inset ring-fuchsia-500 dark:!bg-fuchsia-950/80 dark:ring-fuchsia-400',
    texto: '!text-fuchsia-800 dark:!text-fuchsia-200',
  },
];

const COR_FIXA_TOKEN: Record<string, number> = { C: 0, L: 1, H: 2, N: 3 };

export type SegmentoFormulaVisivel = {
  texto: string;
  classe: string;
  /** Índice inclusivo no texto da fórmula guardada. */
  iniFormula: number;
  /** Índice exclusivo no texto da fórmula guardada. */
  fimFormula: number;
};

type FormulaMapEdicao = {
  segmentos: SegmentoFormulaVisivel[];
  formula: string;
};

const formulaMapPorInput = new WeakMap<HTMLInputElement, { current: FormulaMapEdicao | null }>();

function mapaFormulaDoInput(el: HTMLInputElement | null): FormulaMapEdicao | null {
  if (!el) return null;
  return formulaMapPorInput.get(el)?.current ?? null;
}

/** Caret no texto que aparece na tela → posição na fórmula (token inteiro vira uma borda). */
function posVisivelParaFormula(segmentos: SegmentoFormulaVisivel[], pos: number): number {
  let vis = 0;
  for (const seg of segmentos) {
    const len = seg.texto.length;
    const atomico = len !== seg.fimFormula - seg.iniFormula;
    if (pos <= vis + len) {
      const local = pos - vis;
      if (!atomico) return seg.iniFormula + local;
      if (local <= 0) return seg.iniFormula;
      if (local >= len) return seg.fimFormula;
      return local * 2 < len ? seg.iniFormula : seg.fimFormula;
    }
    vis += len;
  }
  const ultimo = segmentos[segmentos.length - 1];
  return ultimo ? ultimo.fimFormula : pos;
}

function posFormulaParaVisivel(segmentos: SegmentoFormulaVisivel[], pos: number): number {
  let vis = 0;
  for (const seg of segmentos) {
    if (pos <= seg.iniFormula) return vis;
    if (pos < seg.fimFormula) {
      const span = seg.fimFormula - seg.iniFormula;
      if (seg.texto.length === span) return vis + (pos - seg.iniFormula);
      return vis + seg.texto.length;
    }
    vis += seg.texto.length;
  }
  return vis;
}

function posVisivelExato(segmentos: SegmentoFormulaVisivel[], pos: number): number {
  let vis = 0;
  for (const seg of segmentos) {
    const len = seg.texto.length;
    if (pos <= vis + len) {
      const local = pos - vis;
      const span = seg.fimFormula - seg.iniFormula;
      if (len === span) return seg.iniFormula + local;
      if (local <= 0) return seg.iniFormula;
      return seg.fimFormula;
    }
    vis += len;
  }
  const ultimo = segmentos[segmentos.length - 1];
  return ultimo ? ultimo.fimFormula : pos;
}

/** Edição no texto colorido volta para a fórmula, sem partir uma referência no meio. */
function aplicarEdicaoVisivel(
  formula: string,
  segmentos: SegmentoFormulaVisivel[],
  antes: string,
  depois: string,
): string {
  if (antes === depois) return formula;
  if (!segmentos.length) return depois;
  let i = 0;
  const minLen = Math.min(antes.length, depois.length);
  while (i < minLen && antes[i] === depois[i]) i += 1;
  let suf = 0;
  while (
    suf < antes.length - i &&
    suf < depois.length - i &&
    antes[antes.length - 1 - suf] === depois[depois.length - 1 - suf]
  ) {
    suf += 1;
  }
  let iniVis = i;
  let fimVis = antes.length - suf;
  let vis = 0;
  for (const seg of segmentos) {
    const v0 = vis;
    const v1 = vis + seg.texto.length;
    vis = v1;
    const atomico = seg.texto.length !== seg.fimFormula - seg.iniFormula;
    if (!atomico) continue;
    const caretNaBorda = iniVis === fimVis && (iniVis === v0 || iniVis === v1);
    if (!caretNaBorda && iniVis < v1 && fimVis > v0) {
      iniVis = Math.min(iniVis, v0);
      fimVis = Math.max(fimVis, v1);
    }
  }
  const sufAntes = antes.length - fimVis;
  const meio = depois.slice(iniVis, Math.max(iniVis, depois.length - sufAntes));
  const iniF = posVisivelExato(segmentos, iniVis);
  const fimF = posVisivelExato(segmentos, fimVis);
  return formula.slice(0, iniF) + meio + formula.slice(fimF);
}

function chaveTokenLocal(token: string): string {
  const tok = token.toUpperCase() === '%' ? '%' : token.toUpperCase();
  return `L:${tok}`;
}

function chaveTokenExterno(rotulo: string, linha: string, campo: string): string {
  const lin = /^t$/i.test(linha) ? 'T' : String(Number(linha));
  const col = campo.toUpperCase() === '%' ? '%' : campo.toUpperCase();
  return `E:${rotulo.trim()}!${lin}!${col}`;
}

const RE_TOKEN_FORMULA =
  /\{([^{}!]+)!(\d+|T)!(SUB|C|L|H|N|%|A|V)\}|(?<![A-Za-zÀ-ÿ0-9_.])SUB(?![A-Za-zÀ-ÿ0-9_.])|%|(?<![A-Za-zÀ-ÿ0-9_.])[CLHNAV](?![A-Za-zÀ-ÿ0-9_.])/gi;

function mapaCoresFormula(formula: string): Map<string, number> {
  const map = new Map<string, number>();
  const usadas = new Set<number>();
  const demais: string[] = [];
  const re = new RegExp(RE_TOKEN_FORMULA.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = re.exec(formula))) {
    const bruto = match[0];
    const chave = bruto.startsWith('{')
      ? chaveTokenExterno(match[1]!, match[2]!, match[3]!)
      : chaveTokenLocal(bruto);
    if (map.has(chave) || demais.includes(chave)) continue;
    const tok = bruto.startsWith('{') ? '' : bruto.toUpperCase() === '%' ? '%' : bruto.toUpperCase();
    if (tok && tok in COR_FIXA_TOKEN) {
      const idxCor = COR_FIXA_TOKEN[tok]!;
      map.set(chave, idxCor);
      usadas.add(idxCor);
    } else {
      demais.push(chave);
    }
  }
  let cursor = 0;
  for (const chave of demais) {
    while (usadas.has(cursor) && cursor < PALETA_FORMULA.length - 1) cursor += 1;
    map.set(chave, cursor);
    usadas.add(cursor);
    cursor += 1;
  }
  return map;
}

function classeCelulaFormula(formula: string, chave: string): string {
  const idxCor = mapaCoresFormula(formula).get(chave);
  if (idxCor == null) return '';
  return PALETA_FORMULA[idxCor]?.celula ?? '';
}

function valorTokenLocal(ctx: FormulaRowCtx, token: string): number | null {
  const tok = token.toUpperCase() === '%' ? '%' : token.toUpperCase();
  if (tok === 'C') return ctx.C;
  if (tok === 'L') return ctx.L;
  if (tok === 'H') return ctx.H;
  if (tok === 'N') return ctx.N;
  if (tok === '%') return ctx.empolamento;
  if (tok === 'A') return ctx.A;
  if (tok === 'V') return ctx.V;
  if (tok === 'SUB') return ctx.SUB;
  return null;
}

function segmentosFormulaVisivel(
  formula: string,
  rowCtx: FormulaRowCtx | undefined,
  resolver?: (rotulo: string, linha: number, campo: string) => number | null
): SegmentoFormulaVisivel[] {
  const mapa = mapaCoresFormula(formula);
  const re = new RegExp(RE_TOKEN_FORMULA.source, 'gi');
  const out: SegmentoFormulaVisivel[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(formula))) {
    if (match.index > last) {
      out.push({
        texto: formula.slice(last, match.index),
        classe: 'text-gray-900 dark:text-gray-100',
        iniFormula: last,
        fimFormula: match.index,
      });
    }
    const bruto = match[0];
    const externo = bruto.startsWith('{');
    const chave = externo
      ? chaveTokenExterno(match[1]!, match[2]!, match[3]!)
      : chaveTokenLocal(bruto);
    const cor = PALETA_FORMULA[mapa.get(chave) ?? 0];
    let texto = bruto;
    if (externo && resolver) {
      const linhaNum = /^t$/i.test(match[2]!) ? 0 : Number(match[2]);
      const col = match[3]!.toUpperCase() === '%' ? '%' : match[3]!.toUpperCase();
      const n = resolver(match[1]!.trim(), linhaNum, col);
      if (n != null && Number.isFinite(n)) texto = formatMedicaoCentavos(n);
    } else if (rowCtx) {
      const n = valorTokenLocal(rowCtx, bruto);
      if (n != null && Number.isFinite(n)) texto = formatMedicaoCentavos(n);
    }
    out.push({
      texto,
      classe: cor?.texto ?? '',
      iniFormula: match.index,
      fimFormula: match.index + bruto.length,
    });
    last = match.index + bruto.length;
  }
  if (last < formula.length) {
    out.push({
      texto: formula.slice(last),
      classe: 'text-gray-900 dark:text-gray-100',
      iniFormula: last,
      fimFormula: formula.length,
    });
  }
  return out;
}

/** Enquanto o nome da função está sendo digitado, essas letras continuam na tela. */
function preservarPrefixoDigitado(
  formula: string,
  segmentos: SegmentoFormulaVisivel[],
  ini: number,
  fim: number
): SegmentoFormulaVisivel[] {
  if (fim <= ini) return segmentos;
  return segmentos.map((seg) => {
    if (seg.fimFormula <= ini || seg.iniFormula >= fim) return seg;
    const cru = formula.slice(seg.iniFormula, seg.fimFormula);
    if (cru === seg.texto) return seg;
    return { ...seg, texto: cru, classe: 'text-gray-900 dark:text-gray-100' };
  });
}

export function DicaFormulaCompleta({
  ancora,
  segmentos,
  texto,
}: {
  ancora: HTMLElement;
  segmentos: SegmentoFormulaVisivel[] | null;
  texto: string;
}) {
  const caixaRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const colocar = () => {
      const rect = ancora.getBoundingClientRect();
      const largura = caixaRef.current?.offsetWidth ?? 0;
      const margem = 8;
      let left = rect.left + rect.width / 2 - largura / 2;
      if (largura > 0) {
        left = Math.max(margem, Math.min(left, window.innerWidth - margem - largura));
      } else {
        left = rect.left;
      }
      setPos({ left, top: rect.top - 6 });
    };
    colocar();
    window.addEventListener('scroll', colocar, true);
    window.addEventListener('resize', colocar);
    return () => {
      window.removeEventListener('scroll', colocar, true);
      window.removeEventListener('resize', colocar);
    };
  }, [ancora, texto]);

  return createPortal(
    <div
      ref={caixaRef}
      className="pointer-events-none fixed z-[80] max-w-[min(36rem,calc(100vw-1rem))] -translate-y-full"
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}
    >
      <div className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-left text-sm font-bold tabular-nums text-gray-900 shadow-lg dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100">
        <span className="whitespace-pre-wrap break-all">
          {segmentos && segmentos.length > 0
            ? segmentos.map((parte, i) => (
                <span key={i} className={parte.classe}>
                  {parte.texto}
                </span>
              ))
            : texto}
        </span>
      </div>
    </div>,
    document.body
  );
}

function pxAtePosicao(el: HTMLInputElement, pos: number) {
  const estilo = window.getComputedStyle(el);
  const probe = document.createElement('span');
  probe.textContent = el.value.slice(0, Math.max(0, pos));
  probe.style.position = 'absolute';
  probe.style.visibility = 'hidden';
  probe.style.whiteSpace = 'pre';
  probe.style.font = estilo.font;
  probe.style.letterSpacing = estilo.letterSpacing;
  document.body.appendChild(probe);
  const largura = probe.getBoundingClientRect().width;
  probe.remove();
  return largura;
}

/** Mantém o cursor dentro da área visível quando a fórmula é mais larga que a célula. */
function rolarInputAteCaret(el: HTMLInputElement) {
  const pos = el.selectionStart ?? el.value.length;
  const x = pxAtePosicao(el, pos);
  const estilo = window.getComputedStyle(el);
  const padL = parseFloat(estilo.paddingLeft) || 0;
  const padR = parseFloat(estilo.paddingRight) || 0;
  const visivel = Math.max(0, el.clientWidth - padL - padR);
  const margem = 10;
  let scroll = el.scrollLeft;
  if (x > scroll + visivel - margem) scroll = x - visivel + margem;
  if (x < scroll + margem) scroll = Math.max(0, x - margem);
  if (Math.abs(el.scrollLeft - scroll) > 0.5) el.scrollLeft = scroll;
  return el.scrollLeft;
}

let alcaMedicaoArrastando = false;

const CURSOR_MAIS = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><path fill='black' stroke='white' stroke-width='1.2' d='M9 1.5h2v6h6v2h-6v6H9v-6H3v-2h6z'/></svg>`
)}") 10 10, crosshair`;

function linhaMedicaoNoPonto(tabela: HTMLElement | null, y: number): HTMLElement | null {
  if (!tabela) return null;
  const linhas = tabela.querySelectorAll<HTMLElement>('[data-linha-medicao]');
  for (const linha of linhas) {
    const rect = linha.getBoundingClientRect();
    if (y >= rect.top && y <= rect.bottom) return linha;
  }
  return null;
}

function AlcaArrastarFormula({
  ancoraRef,
  onArrastarAbaixo,
  onTerminou,
  copiarLinha = false,
}: {
  ancoraRef: React.RefObject<HTMLDivElement | null>;
  onArrastarAbaixo: (ateIdx: number) => void;
  onTerminou?: () => void;
  /** A prévia marca a linha de destino inteira (cópia do cabeçalho). */
  copiarLinha?: boolean;
}) {
  const [canto, setCanto] = useState<{ left: number; top: number } | null>(null);
  const [faixa, setFaixa] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const limparArrastoRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => limparArrastoRef.current?.();
  }, []);

  const posicionar = useCallback(() => {
    const el = ancoraRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setCanto({ left: rect.right, top: rect.bottom });
  }, [ancoraRef]);

  useLayoutEffect(() => {
    posicionar();
    window.addEventListener('scroll', posicionar, true);
    window.addEventListener('resize', posicionar);
    return () => {
      window.removeEventListener('scroll', posicionar, true);
      window.removeEventListener('resize', posicionar);
    };
  }, [posicionar]);

  const iniciar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    alcaMedicaoArrastando = true;
    setArrastando(true);
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* o ponteiro segue pelos listeners da janela */
    }
    document.documentElement.classList.add('medicao-arraste-formula');
    const origem = ancoraRef.current?.getBoundingClientRect();
    const tabela = ancoraRef.current?.closest('table') ?? null;

    const atualizarFaixa = (y: number) => {
      const ancora = ancoraRef.current;
      const celula = ancora?.getBoundingClientRect();
      const origemFaixa = copiarLinha ? ancora?.closest('tr')?.getBoundingClientRect() ?? celula : origem;
      if (!origemFaixa) return;
      const linha = linhaMedicaoNoPonto(tabela, y);
      if (!linha) {
        setFaixa(null);
        return;
      }
      const rect = linha.getBoundingClientRect();
      if (copiarLinha) {
        setFaixa({ left: origemFaixa.left, top: rect.top, width: origemFaixa.width, height: rect.height });
        return;
      }
      const topo = Math.min(origemFaixa.top, rect.top);
      const base = Math.max(origemFaixa.bottom, rect.bottom);
      setFaixa({ left: origemFaixa.left, top: topo, width: origemFaixa.width, height: base - topo });
    };

    const mover = (ev: PointerEvent) => {
      atualizarFaixa(ev.clientY);
    };
    const encerrar = (ev: Event | null) => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', encerrar);
      window.removeEventListener('pointercancel', encerrar);
      limparArrastoRef.current = null;
      document.documentElement.classList.remove('medicao-arraste-formula');
      setFaixa(null);
      setArrastando(false);
      const ponto = ev instanceof PointerEvent ? ev : null;
      const linha = ponto ? linhaMedicaoNoPonto(tabela, ponto.clientY) : null;
      const ate = Number(linha?.getAttribute('data-linha-medicao'));
      window.setTimeout(() => {
        alcaMedicaoArrastando = false;
      }, 0);
      if (ponto && Number.isFinite(ate)) onArrastarAbaixo(ate);
      if (ponto) onTerminou?.();
    };
    limparArrastoRef.current = () => encerrar(null);
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', encerrar);
    window.addEventListener('pointercancel', encerrar);
  };

  if (!canto || typeof document === 'undefined') return null;

  return createPortal(
    <>
      {arrastando ? (
        <style>{`html.medicao-arraste-formula, html.medicao-arraste-formula * { cursor: ${CURSOR_MAIS} !important; }`}</style>
      ) : null}
      {faixa ? (
        <div
          className="pointer-events-none fixed z-[75] border-2 border-red-600 bg-red-500/10 dark:border-red-400"
          style={{ left: faixa.left, top: faixa.top, width: faixa.width, height: faixa.height }}
        />
      ) : null}
      <div
        role="button"
        data-alca-medicao=""
        aria-label={copiarLinha ? 'Arrastar para copiar a linha' : 'Arrastar fórmula para as células de baixo'}
        title={copiarLinha ? 'Arrastar para copiar a linha' : 'Arrastar para copiar a fórmula'}
        onPointerDown={iniciar}
        className="fixed z-[76] h-[18px] w-[18px] touch-none"
        style={{ left: canto.left - 9, top: canto.top - 9, cursor: CURSOR_MAIS }}
      >
        <span className="pointer-events-none absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 border border-white bg-red-600 shadow-sm dark:border-gray-900 dark:bg-red-400" />
      </div>
    </>,
    document.body
  );
}

/** Célula de cabeçalho: borda vermelha no clique e alça para copiar a linha inteira. */
function CelulaCabecalho({
  as: Tag,
  col,
  className,
  style,
  title,
  marca,
  alca,
  readOnly,
  onCopiarLinha,
  children,
}: {
  as: 'th' | 'td';
  col: number;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  marca?: React.ReactNode;
  alca?: boolean;
  readOnly?: boolean;
  onCopiarLinha?: (ateIdx: number) => void;
  children: React.ReactNode;
}) {
  const caixaRef = useRef<HTMLDivElement>(null);
  const [foco, setFoco] = useState(false);
  const mostrarAlca = !readOnly && !!onCopiarLinha && (foco || !!alca);
  const jaPosicionada = className?.includes('sticky');
  return (
    <Tag
      data-col-medicao={col}
      className={`${jaPosicionada ? 'focus-within:z-[22]' : 'relative focus-within:z-[4]'} !p-0 align-middle ${className ?? ''}`}
      style={style}
      title={title}
      onFocusCapture={() => setFoco(true)}
      onBlurCapture={e => {
        if (alcaMedicaoArrastando) return;
        const prox = e.relatedTarget;
        if (prox instanceof Node && e.currentTarget.contains(prox)) return;
        setFoco(false);
      }}
    >
      {marca}
      <div ref={caixaRef} className={caixaFocoDescricaoCls}>
        {children}
      </div>
      {mostrarAlca ? (
        <AlcaArrastarFormula
          ancoraRef={caixaRef}
          copiarLinha
          onArrastarAbaixo={onCopiarLinha}
          onTerminou={() => {
            requestAnimationFrame(() => {
              const el = caixaRef.current?.querySelector('input, [tabindex]') as HTMLElement | null;
              el?.focus({ preventScroll: true });
            });
          }}
        />
      ) : null}
    </Tag>
  );
}

function teclaHistoricoEdicao(
  e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }
): 'undo' | 'redo' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) return 'undo';
  if (k === 'y' || (k === 'z' && e.shiftKey)) return 'redo';
  return null;
}

function clonarDimensoesMemorial(dim: DimensoesItem): DimensoesItem {
  return JSON.parse(JSON.stringify(dim)) as DimensoesItem;
}

/** Qual painel da memória estava em uso — Ctrl+Z fora do campo (foco no body) volta nele. */
let memorialPainelUndoAtivo: string | null = null;

type GestoEdicaoMemorial = {
  aoFocar: () => void;
  aoEditar: () => void;
  aoSair: () => void;
  suspenderCommitRef: React.MutableRefObject<boolean>;
};

const GestoEdicaoMemorialCtx = React.createContext<GestoEdicaoMemorial | null>(null);

/**
 * Célula da memória com o orçamento travado: dá para entrar nela e ver a fórmula (só leitura).
 * Sem foco mostra o valor; com foco mostra a fórmula. Nada é gravado.
 */
function CampoFormulaBloqueado({
  valor,
  formula,
  className,
  title,
}: {
  valor: string | undefined;
  formula: string | undefined;
  className?: string;
  title?: string;
}) {
  const [ver, setVer] = useState(false);
  const valorTexto = valor ?? '';
  const formulaTexto = formula ?? '';
  const temFormula = formulaTexto.trim().startsWith('=');
  return (
    <div className="relative h-full w-full focus-within:z-[3] focus-within:shadow-[inset_0_0_0_2px_#dc2626] dark:focus-within:shadow-[inset_0_0_0_2px_#f87171]">
      <input
        type="text"
        readOnly
        autoComplete="off"
        value={ver && temFormula ? formulaTexto : valorTexto}
        title={title ?? (temFormula ? `Fórmula: ${formulaTexto}` : 'Orçamento travado — somente leitura')}
        className={`${className ?? ''} pointer-events-auto cursor-cell select-text !caret-transparent`}
        onFocus={() => setVer(true)}
        onBlur={() => setVer(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
        }}
      />
    </div>
  );
}

function CampoNumeroFormula({
  value,
  segmentos,
  className,
  inputRef,
  onChange,
  onFocus,
  onBlur,
  onKeyDown,
  onKeyUp,
  onSelect,
  onClick,
  onArrastarAbaixo,
  editando = true,
  onSubstituir,
  onCopiar,
  onColar,
  onDesfazer,
  onRefazer,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & {
  segmentos: SegmentoFormulaVisivel[] | null;
  inputRef?: (el: HTMLInputElement | null) => void;
  onArrastarAbaixo?: (ateIdx: number) => void;
  /** Sem edição aberta, a célula só fica selecionada: sem cursor, e digitar troca o conteúdo. */
  editando?: boolean;
  onSubstituir?: (texto: string) => void;
  onCopiar?: () => string;
  onColar?: (texto: string) => void;
  onDesfazer?: () => boolean;
  onRefazer?: () => boolean;
}) {
  const formula = String(value ?? '');
  const [cursorPos, setCursorPos] = useState(0);
  const [indiceAjuda, setIndiceAjuda] = useState(0);
  const [ajudaFechada, setAjudaFechada] = useState(false);
  /** Token escolhido clicando na célula não é nome de função sendo digitado: mostra o valor. */
  const prefixoAjuda =
    editando && formula !== ultimaFormulaPorClique ? prefixoFuncaoNoCursor(formula, cursorPos) : null;
  const segmentosExibir =
    segmentos && segmentos.length > 0 && formula.trimStart().startsWith('=')
      ? prefixoAjuda?.prefixo
        ? preservarPrefixoDigitado(
            formula,
            segmentos,
            prefixoAjuda.inicio,
            prefixoAjuda.inicio + prefixoAjuda.prefixo.length
          )
        : segmentos
      : null;
  const colorido = Boolean(segmentosExibir && segmentosExibir.length > 0);
  const funcaoAberta = editando ? ajudaFuncaoAberta(formula, cursorPos) : null;
  const sugestoes =
    prefixoAjuda && !ajudaFechada && (prefixoAjuda.prefixo.length > 0 || !funcaoAberta)
      ? sugestoesFuncaoFormula(prefixoAjuda.prefixo)
      : [];
  const dicaFuncao = funcaoAberta && sugestoes.length === 0 ? funcaoAberta : null;
  const prefixoChave = `${prefixoAjuda?.inicio ?? -1}:${prefixoAjuda?.prefixo ?? ''}`;
  useEffect(() => {
    setIndiceAjuda(0);
    setAjudaFechada(false);
  }, [prefixoChave]);
  const textoVisivel = colorido ? segmentosExibir!.map(s => s.texto).join('') : formula;
  const mapHolder = React.useRef<FormulaMapEdicao | null>(null);
  mapHolder.current = colorido ? { segmentos: segmentosExibir!, formula } : null;
  const inputElRef = useRef<HTMLInputElement | null>(null);
  const caixaRef = useRef<HTMLDivElement>(null);
  const cursorNaFormula = (el: HTMLInputElement) => {
    const vis = el.selectionStart ?? el.value.length;
    const mapa = mapHolder.current;
    if (mapa?.segmentos.length) return posVisivelParaFormula(mapa.segmentos, vis);
    return vis;
  };
  const marcarCursor = (el: HTMLInputElement) => {
    setCursorPos(cursorNaFormula(el));
  };
  useEffect(() => {
    if (!editando) return;
    const id = window.setTimeout(() => {
      const el = inputElRef.current;
      if (!el || document.activeElement !== el) return;
      const vis = el.selectionStart ?? el.value.length;
      const mapa = mapaFormulaDoInput(el);
      setCursorPos(mapa?.segmentos.length ? posVisivelParaFormula(mapa.segmentos, vis) : vis);
    }, 0);
    return () => window.clearTimeout(id);
  }, [editando, formula, textoVisivel]);
  const copiaPendenteRef = useRef<string | null>(null);
  const [focado, setFocado] = useState(false);
  const [estoura, setEstoura] = useState(false);
  /** Largura (px) da caixa quando a fórmula não cabe na célula: ela cresce para a direita enquanto edita. */
  const [larguraExp, setLarguraExp] = useState<number | null>(null);
  const [rolagem, setRolagem] = useState(0);
  const estouraRef = useRef(false);

  const aoMudar = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!onChange) return;
    if (!colorido || !segmentosExibir) {
      onChange(e);
      return;
    }
    const formulaNova = aplicarEdicaoVisivel(formula, segmentosExibir, textoVisivel, e.target.value);
    onChange({
      ...e,
      target: { ...e.target, value: formulaNova },
      currentTarget: { ...e.currentTarget, value: formulaNova },
    } as React.ChangeEvent<HTMLInputElement>);
  };

  useLayoutEffect(() => {
    const el = inputElRef.current;
    if (!el || !focado) {
      setEstoura(false);
      setLarguraExp(null);
      return;
    }
    const texto = el.value;
    if (!texto.trim().startsWith('=')) {
      setEstoura(false);
      setLarguraExp(null);
      return;
    }
    const estilo = window.getComputedStyle(el);
    const probe = document.createElement('span');
    probe.textContent = texto;
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.whiteSpace = 'pre';
    probe.style.font = estilo.font;
    probe.style.letterSpacing = estilo.letterSpacing;
    document.body.appendChild(probe);
    const largura = probe.getBoundingClientRect().width;
    probe.remove();
    const folga =
      (parseFloat(estilo.paddingLeft) || 0) + (parseFloat(estilo.paddingRight) || 0);
    const caixa = caixaRef.current;
    const base = caixa?.clientWidth ?? el.clientWidth;
    const precisa = largura + folga + 6;
    if (precisa <= base + 1) {
      estouraRef.current = false;
      setEstoura(false);
      setLarguraExp(null);
      setRolagem(0);
      return;
    }
    // Não cabe: a caixa cresce para a direita (até a borda da tela) e só rola se ainda assim não couber.
    const esquerda = caixa?.getBoundingClientRect().left ?? 0;
    const disponivel = window.innerWidth - esquerda - 12;
    const expandida = Math.max(base, Math.min(precisa, disponivel));
    setLarguraExp(expandida);
    const naoCabe = precisa > expandida + 1;
    estouraRef.current = naoCabe;
    setEstoura(naoCabe);
    if (!naoCabe) setRolagem(0);
  }, [focado, textoVisivel]);

  /** O texto colorido segue a rolagem real do campo; o navegador é quem mantém o cursor à vista. */
  const acompanharCursor = (el: HTMLInputElement) => {
    requestAnimationFrame(() => {
      if (!estouraRef.current && el.scrollLeft !== 0) el.scrollLeft = 0;
      setRolagem(el.scrollLeft);
    });
  };

  useLayoutEffect(() => {
    const el = inputElRef.current;
    if (!el || !focado) return;
    if (estoura) rolarInputAteCaret(el);
    else if (el.scrollLeft !== 0) el.scrollLeft = 0;
    setRolagem(el.scrollLeft);
  }, [focado, estoura, textoVisivel]);

  const aceitarAjuda = (item: AjudaFuncaoFormula) => {
    if (!prefixoAjuda || !onChange) return;
    const abre = item.nome === 'PI' ? 'PI()' : `${item.nome}(`;
    const proximo = formula.slice(0, prefixoAjuda.inicio) + abre + formula.slice(cursorPos);
    const pos = prefixoAjuda.inicio + abre.length;
    onChange({
      target: { value: proximo },
      currentTarget: { value: proximo },
    } as React.ChangeEvent<HTMLInputElement>);
    requestAnimationFrame(() => {
      const el = inputElRef.current;
      if (!el) return;
      el.focus();
      const mapa = mapaFormulaDoInput(el);
      const vis = mapa?.segmentos.length ? posFormulaParaVisivel(mapa.segmentos, pos) : pos;
      el.setSelectionRange(vis, vis);
      setCursorPos(pos);
    });
  };

  const indiceVisivel = Math.min(indiceAjuda, Math.max(0, sugestoes.length - 1));

  return (
    <div
      ref={caixaRef}
      className="relative h-full w-full overflow-visible focus-within:z-[3] focus-within:shadow-[inset_0_0_0_2px_#dc2626] dark:focus-within:shadow-[inset_0_0_0_2px_#f87171]"
    >
      {larguraExp ? (
        <div
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 z-[2] h-full bg-white shadow-[inset_0_0_0_2px_#dc2626,0_6px_18px_rgba(0,0,0,0.2)] dark:bg-gray-900 dark:shadow-[inset_0_0_0_2px_#f87171,0_6px_18px_rgba(0,0,0,0.5)]"
          style={{ width: larguraExp }}
        />
      ) : null}
      {colorido ? (
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-0 z-0 box-border !flex !items-center overflow-hidden whitespace-pre ${className ?? ''} !bg-transparent !shadow-none !ring-0 ${
            estoura ? '!justify-start !text-left' : ''
          } ${larguraExp ? '!z-[3]' : ''}`}
          style={larguraExp ? { right: 'auto', width: larguraExp } : undefined}
        >
          <span
            className={`whitespace-pre ${estoura ? 'w-max' : 'block w-full min-w-0'}`}
            style={estoura ? { transform: `translateX(-${rolagem}px)` } : undefined}
          >
            {segmentosExibir!.map((parte, i) => (
              <span key={i} className={parte.classe}>
                {parte.texto}
              </span>
            ))}
          </span>
        </div>
      ) : null}
      <input
        {...rest}
        ref={el => {
          inputElRef.current = el;
          if (el) formulaMapPorInput.set(el, mapHolder);
          inputRef?.(el);
        }}
        value={textoVisivel}
        style={
          larguraExp
            ? { ...(rest as { style?: React.CSSProperties }).style, position: 'absolute', left: 0, top: 0, height: '100%', width: larguraExp, zIndex: 4 }
            : (rest as { style?: React.CSSProperties }).style
        }
        onChange={e => {
          aoMudar(e);
          marcarCursor(e.currentTarget);
          acompanharCursor(e.currentTarget);
        }}
        onScroll={e => setRolagem(e.currentTarget.scrollLeft)}
        onKeyDown={e => {
          if (sugestoes.length > 0) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              e.stopPropagation();
              setIndiceAjuda((i) => (i + 1) % sugestoes.length);
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              e.stopPropagation();
              setIndiceAjuda((i) => (i - 1 + sugestoes.length) % sugestoes.length);
              return;
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault();
              e.stopPropagation();
              aceitarAjuda(sugestoes[indiceVisivel]!);
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setAjudaFechada(true);
              return;
            }
          }
          const historico = teclaHistoricoEdicao(e);
          if (historico === 'undo' && onDesfazer?.()) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (historico === 'redo' && onRefazer?.()) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          const atalho = e.ctrlKey || e.metaKey;
          if (!editando && !e.altKey) {
            if (atalho && e.key.toLowerCase() === 'c' && onCopiar) {
              copiaPendenteRef.current = onCopiar();
              void navigator.clipboard?.writeText(copiaPendenteRef.current).catch(() => {});
              return;
            }
            if (!atalho && onSubstituir && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete')) {
              e.preventDefault();
              onSubstituir(e.key.length === 1 ? e.key : '');
              requestAnimationFrame(() => {
                const el = inputElRef.current;
                if (!el) return;
                const fim = el.value.length;
                el.setSelectionRange(fim, fim);
              });
              return;
            }
          }
          onKeyDown?.(e);
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
            acompanharCursor(e.currentTarget);
          }
        }}
        onKeyUp={e => {
          onKeyUp?.(e);
          marcarCursor(e.currentTarget);
          acompanharCursor(e.currentTarget);
        }}
        onSelect={e => {
          onSelect?.(e);
          marcarCursor(e.currentTarget);
          acompanharCursor(e.currentTarget);
        }}
        onClick={e => {
          onClick?.(e);
          marcarCursor(e.currentTarget);
          acompanharCursor(e.currentTarget);
        }}
        onCopy={e => {
          const texto = copiaPendenteRef.current;
          copiaPendenteRef.current = null;
          if (editando || texto == null) return;
          e.preventDefault();
          e.clipboardData.setData('text/plain', texto);
        }}
        onPaste={e => {
          if (editando || !onColar) return;
          e.preventDefault();
          onColar(e.clipboardData.getData('text/plain'));
        }}
        onFocus={e => {
          setFocado(true);
          marcarCursor(e.currentTarget);
          onFocus?.(e);
        }}
        onBlur={e => {
          if (alcaMedicaoArrastando) return;
          setFocado(false);
          setRolagem(0);
          onBlur?.(e);
        }}
        className={`${className ?? ''} relative z-[1] bg-transparent ${estoura ? '!text-left' : ''} ${
          colorido
            ? '!text-transparent caret-gray-900 selection:bg-sky-400/40 selection:text-transparent dark:caret-gray-100 [&::selection]:[-webkit-text-fill-color:transparent]'
            : ''
        } ${editando ? '' : '!caret-transparent cursor-cell selection:bg-transparent'}`}
      />
      {focado && onArrastarAbaixo && !larguraExp ? (
        <AlcaArrastarFormula
          ancoraRef={caixaRef}
          onArrastarAbaixo={onArrastarAbaixo}
          onTerminou={() => {
            requestAnimationFrame(() => inputElRef.current?.focus({ preventScroll: true }));
          }}
        />
      ) : null}
      {focado && estoura && sugestoes.length === 0 && !dicaFuncao && inputElRef.current
        ? (
            <DicaFormulaCompleta
              ancora={inputElRef.current}
              segmentos={colorido ? segmentosExibir : null}
              texto={textoVisivel}
            />
          )
        : null}
      {focado && (sugestoes.length > 0 || dicaFuncao) && caixaRef.current
        ? (
            <AjudaFormulaLista
              ancora={caixaRef.current}
              itens={sugestoes}
              indice={indiceVisivel}
              dica={dicaFuncao}
              onEscolher={aceitarAjuda}
            />
          )
        : null}
    </div>
  );
}

function AjudaFormulaLista({
  ancora,
  itens,
  indice,
  dica,
  onEscolher,
}: {
  ancora: HTMLElement;
  itens: AjudaFuncaoFormula[];
  indice: number;
  dica: AjudaFuncaoFormula | null;
  onEscolher: (item: AjudaFuncaoFormula) => void;
}) {
  const caixaRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const colocar = () => {
      const rect = ancora.getBoundingClientRect();
      const margem = 8;
      const width = Math.min(360, window.innerWidth - margem * 2);
      let left = rect.left;
      if (left + width > window.innerWidth - margem) left = window.innerWidth - margem - width;
      left = Math.max(margem, left);
      setPos({ left, top: rect.bottom + 4, width });
    };
    colocar();
    window.addEventListener('scroll', colocar, true);
    window.addEventListener('resize', colocar);
    return () => {
      window.removeEventListener('scroll', colocar, true);
      window.removeEventListener('resize', colocar);
    };
  }, [ancora, itens, dica, indice]);

  useLayoutEffect(() => {
    itemRefs.current[indice]?.scrollIntoView({ block: 'nearest' });
  }, [indice, itens]);

  return createPortal(
    <div
      ref={caixaRef}
      className="fixed z-[90] overflow-hidden rounded-md border border-gray-200 bg-white text-left shadow-lg dark:border-gray-600 dark:bg-gray-900"
      style={pos ? { left: pos.left, top: pos.top, width: pos.width } : { left: -9999, top: 0 }}
      onMouseDown={e => e.preventDefault()}
    >
      {dica ? (
        <div className="border-b border-gray-100 px-2.5 py-1.5 dark:border-gray-700">
          <div className="text-[13px] font-semibold text-gray-900 dark:text-gray-100">{dica.assinatura}</div>
          <div className="text-xs text-gray-500 dark:text-gray-400">{dica.descricao}</div>
        </div>
      ) : null}
      {itens.length > 0 ? (
        <div className="max-h-64 overflow-y-auto py-1">
          {itens.map((item, i) => (
            <button
              key={item.nome}
              type="button"
              ref={el => {
                itemRefs.current[i] = el;
              }}
              className={`block w-full px-2.5 py-1.5 text-left ${
                i === indice ? 'bg-red-100 dark:bg-red-950/60' : 'hover:bg-gray-50 dark:hover:bg-gray-800'
              }`}
              onMouseDown={e => e.preventDefault()}
              onClick={() => onEscolher(item)}
            >
              <div className="text-[13px] font-semibold text-gray-900 dark:text-gray-100">{item.assinatura}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">{item.descricao}</div>
            </button>
          ))}
        </div>
      ) : null}
    </div>,
    document.body
  );
}

/** Última fórmula montada por clique em célula; enquanto o texto for igual, não há função sendo digitada. */
let ultimaFormulaPorClique: string | null = null;

/** `{1.1.2!3!A}` ou `{1.1.2!T!SUB}` — T é a linha de total da composição. */
function formulaReferenciaCelula(
  formula: string,
  rotulo: string,
  linha: number | 'T',
  token: string
): boolean {
  const rot = rotulo.trim();
  const alvo = token.toUpperCase() === '%' ? '%' : token.toUpperCase();
  const re = /\{([^{}!]+)!(\d+|T)!(SUB|C|L|H|N|%|A|V)\}/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(formula))) {
    const rotRef = match[1]!.trim();
    const linRef = /^t$/i.test(match[2]!) ? 'T' : Number(match[2]);
    const col = match[3]!.toUpperCase() === '%' ? '%' : match[3]!.toUpperCase();
    if (rotRef === rot && linRef === linha && col === alvo) return true;
  }
  return false;
}

/** Atalho da própria linha (C, A, SUB), ignorando referências entre chaves. */
function formulaUsaTokenCurto(formula: string, token: string): boolean {
  const semExternos = formula.replace(/\{[^{}]*\}/g, ' ');
  if (token === '%') return semExternos.includes('%');
  const nome = token.toUpperCase() === 'SUB' ? 'SUB' : token.toUpperCase();
  return new RegExp(`(?<![A-Za-zÀ-ÿ0-9_.])${nome}(?![A-Za-zÀ-ÿ0-9_.])`, 'i').test(semExternos);
}

const MemorialCampoLocal = memo(function MemorialCampoLocal({
  committedValue,
  onCommit,
  className,
  placeholder,
  title,
  inputMode,
  ariaLabel,
  disabled,
  commitOnChange = true,
  onLocalChange,
  onKeyDown,
  onPaste,
  inputRef,
  editando = true,
  onPedirEdicao,
  onBlur,
}: {
  committedValue: string;
  onCommit: (raw: string) => void;
  className?: string | ((localValue: string) => string);
  placeholder?: string;
  title?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  ariaLabel?: string;
  disabled?: boolean;
  commitOnChange?: boolean;
  onLocalChange?: (localValue: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLInputElement>) => void;
  inputRef?: (el: HTMLInputElement | null) => void;
  /** Sem edição aberta, um clique só seleciona a célula. O cursor aparece no duplo clique. */
  editando?: boolean;
  onPedirEdicao?: () => void;
  onBlur?: () => void;
}) {
  const [local, setLocal] = useState(committedValue);
  const focusedRef = useRef(false);
  const localRef = useRef(local);
  localRef.current = local;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const onLocalChangeRef = useRef(onLocalChange);
  onLocalChangeRef.current = onLocalChange;
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTxtRef = useRef<string[]>([]);
  const redoTxtRef = useRef<string[]>([]);
  const aplicandoTxtRef = useRef(false);
  const gesto = React.useContext(GestoEdicaoMemorialCtx);
  const inputElRef = useRef<HTMLInputElement | null>(null);
  const pedirAberturaRef = useRef(false);

  useEffect(() => {
    if (!editando || !pedirAberturaRef.current) return;
    pedirAberturaRef.current = false;
    const el = inputElRef.current;
    if (!el) return;
    el.focus();
    const fim = el.value.length;
    el.setSelectionRange(fim, fim);
  }, [editando]);

  const pedirEdicao = () => {
    if (disabled || editando) return;
    pedirAberturaRef.current = true;
    onPedirEdicao?.();
  };

  useEffect(() => {
    if (!focusedRef.current) setLocal(committedValue);
  }, [committedValue]);

  useEffect(
    () => () => {
      if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
    },
    []
  );

  const flushCommit = (value: string) => {
    if (commitTimerRef.current) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    onCommitRef.current(value);
  };

  const resolvedClassName = typeof className === 'function' ? className(local) : className;

  const aplicarTextoLocal = (valor: string) => {
    aplicandoTxtRef.current = true;
    localRef.current = valor;
    setLocal(valor);
    onLocalChangeRef.current?.(valor);
    if (commitOnChange) {
      if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
      commitTimerRef.current = setTimeout(() => {
        commitTimerRef.current = null;
        onCommitRef.current(valor);
      }, MEMORIAL_COMMIT_MS);
    }
    aplicandoTxtRef.current = false;
  };

  return (
    <input
      ref={el => {
        inputElRef.current = el;
        inputRef?.(el);
      }}
      type="text"
      inputMode={inputMode}
      placeholder={placeholder}
      title={title}
      aria-label={ariaLabel}
      disabled={disabled}
      readOnly={!editando}
      autoComplete="off"
      className={`${resolvedClassName ?? ''} ${editando ? '' : '!caret-transparent cursor-cell selection:bg-transparent'}`}
      value={local}
      onDoubleClick={() => pedirEdicao()}
      onKeyDown={e => {
        if (!editando && !e.altKey && !e.ctrlKey && !e.metaKey) {
          if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete') {
            e.preventDefault();
            aplicarTextoLocal(e.key.length === 1 ? e.key : '');
            pedirEdicao();
            return;
          }
        }
        const historico = teclaHistoricoEdicao(e);
        if (historico === 'undo' && undoTxtRef.current.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          const atual = localRef.current;
          const prev = undoTxtRef.current.pop()!;
          redoTxtRef.current.push(atual);
          aplicarTextoLocal(prev);
          requestAnimationFrame(() => {
            const fim = e.currentTarget.value.length;
            e.currentTarget.setSelectionRange(fim, fim);
          });
          return;
        }
        if (historico === 'redo' && redoTxtRef.current.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          const atual = localRef.current;
          const next = redoTxtRef.current.pop()!;
          undoTxtRef.current.push(atual);
          aplicarTextoLocal(next);
          requestAnimationFrame(() => {
            const fim = e.currentTarget.value.length;
            e.currentTarget.setSelectionRange(fim, fim);
          });
          return;
        }
        onKeyDown?.(e);
      }}
      onPaste={onPaste}
      onFocus={() => {
        focusedRef.current = true;
        undoTxtRef.current = [];
        redoTxtRef.current = [];
        gesto?.aoFocar();
      }}
      onChange={(e) => {
        const next = e.target.value;
        if (!aplicandoTxtRef.current && next !== localRef.current) {
          undoTxtRef.current.push(localRef.current);
          if (undoTxtRef.current.length > 120) undoTxtRef.current.shift();
          redoTxtRef.current = [];
          gesto?.aoEditar();
        }
        localRef.current = next;
        setLocal(next);
        onLocalChangeRef.current?.(next);
        if (!commitOnChange) return;
        if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
        commitTimerRef.current = setTimeout(() => {
          commitTimerRef.current = null;
          onCommitRef.current(next);
        }, MEMORIAL_COMMIT_MS);
      }}
      onBlur={() => {
        focusedRef.current = false;
        if (gesto?.suspenderCommitRef.current) return;
        flushCommit(localRef.current);
        undoTxtRef.current = [];
        redoTxtRef.current = [];
        gesto?.aoSair();
        onBlur?.();
      }}
    />
  );
});

/** Item cuja memória usa fórmula ou linhas vindas de outro item: precisa se refazer quando os outros mudam. */
function dimDependeDeOutros(dim: Props['dim'] | undefined): boolean {
  return !!dim?.linhas?.some(
    (ln) =>
      !!ln.origemMemoriaKey ||
      (!!ln.formulas && Object.values(ln.formulas).some((v) => v != null && String(v).trim() !== ''))
  );
}

function objetoRasoIgual(a: object | undefined, b: object | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

/**
 * Digitar numa linha de um item não deve refazer a tela de todos os outros itens. As funções vêm da página
 * sempre apontando para a versão mais recente (ver `fnMemorialRef`), então só os dados decidem se refaz.
 */
function propsDoItemIguais(prev: Props, next: Props): boolean {
  const dependente = dimDependeDeOutros(next.dim) || dimDependeDeOutros(prev.dim);
  for (const k of Object.keys(next) as (keyof Props)[]) {
    const p = prev[k] as unknown;
    const n = next[k] as unknown;
    if (p === n) continue;
    if (typeof p === 'function' && typeof n === 'function') {
      if (dependente && k === 'resolverFormulaExterna') return false;
      continue;
    }
    if (k === 'dim' || k === 'estiloTitulo') {
      if (!objetoRasoIgual(p as object | undefined, n as object | undefined)) return false;
      continue;
    }
    if (k === 'memoriasDisponiveis') {
      const a = (p as Props['memoriasDisponiveis']) ?? [];
      const b = (n as Props['memoriasDisponiveis']) ?? [];
      if (a.length !== b.length) return false;
      if (!a.every((x, i) => x.key === b[i].key && x.rotulo === b[i].rotulo && x.descricao === b[i].descricao && x.unidade === b[i].unidade)) {
        return false;
      }
      continue;
    }
    return false;
  }
  return true;
}

export const OrcamentoMedicaoPainel = memo(function OrcamentoMedicaoPainel({
  rowKey,
  tipoUnidade,
  itemRotulo,
  itemDescricao,
  unidadeMedida,
  precoUnitarioSemBdi,
  dim,
  updateLinhaMedicao,
  updateRotuloColunaMedicao,
  updateObservacaoMedicao,
  addLinhaMedicao,
  inserirLinhasMedicao,
  addLinhaCabecalhoSecaoMedicao,
  removeLinhaMedicao,
  definirMesclagemMedicao,
  estiloTitulo,
  readOnly = false,
  embedded = false,
  memoriasDisponiveis = [],
  onMemoriasIncluidasChange,
  resolverFormulaExterna,
  restaurarDimensoes,
}: Props) {
  const tipo = tipoUnidade;
  const linhasEfetivas = linhasMedicaoEfetivas(dim);
  const [modalMemoriasAberto, setModalMemoriasAberto] = useState(false);

  const [draftCalc, setDraftCalc] = useState<Record<string, string>>({});
  const draftCalcRef = useRef<Record<string, string>>({});
  const [focusedCalcKey, setFocusedCalcKey] = useState<string | null>(null);
  const calcCommitTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const calcInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const calcCommittersRef = useRef<Record<string, (n: number, formulaRaw: string) => void>>({});
  const calcRowCtxRef = useRef<Record<string, FormulaRowCtx>>({});
  const calcSelectionRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  const descInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const [descAberta, setDescAberta] = useState<number | null>(null);
  const [detAberta, setDetAberta] = useState<number | null>(null);
  const [rotuloAberto, setRotuloAberto] = useState<string | null>(null);
  const resolverFormulaRef = useRef(resolverFormulaExterna);
  resolverFormulaRef.current = resolverFormulaExterna;
  const pickApi = useMemorialFormulaPick();
  const pickApiRef = useRef(pickApi);
  pickApiRef.current = pickApi;

  const dimRef = useRef(dim);
  dimRef.current = dim;
  const restaurarDimRef = useRef(restaurarDimensoes);
  restaurarDimRef.current = restaurarDimensoes;
  const suspenderCommitRef = useRef(false);
  const restaurandoRef = useRef(false);
  const undoDimRef = useRef<DimensoesItem[]>([]);
  const redoDimRef = useRef<DimensoesItem[]>([]);
  const gestoRef = useRef<{ antes: DimensoesItem; sujo: boolean } | null>(null);
  const abrirQuandoDimAtualizarRef = useRef(false);
  const historicoTextoRef = useRef<{ key: string; undo: string[]; redo: string[] } | null>(null);
  const aplicandoHistoricoRef = useRef(false);
  const textoCelulaRef = useRef<(draftKey: string) => string>(() => '');
  const desfazerRef = useRef<() => boolean>(() => false);
  const refazerRef = useRef<() => boolean>(() => false);
  const desfazerTextoRef = useRef<() => boolean>(() => false);
  const refazerTextoRef = useRef<() => boolean>(() => false);
  const comUndoRef = useRef<(fn: () => void) => void>(() => {});

  const aoEditarGesto = () => {
    if (readOnly || restaurandoRef.current) return;
    memorialPainelUndoAtivo = rowKey;
    if (!gestoRef.current) {
      if (abrirQuandoDimAtualizarRef.current) return;
      gestoRef.current = { antes: clonarDimensoesMemorial(dimRef.current), sujo: true };
      return;
    }
    gestoRef.current.sujo = true;
  };

  const abrirGesto = () => {
    if (readOnly || restaurandoRef.current) return;
    memorialPainelUndoAtivo = rowKey;
    if (gestoRef.current) return;
    if (abrirQuandoDimAtualizarRef.current) return;
    gestoRef.current = { antes: clonarDimensoesMemorial(dimRef.current), sujo: false };
  };

  const fecharGesto = () => {
    if (restaurandoRef.current) {
      gestoRef.current = null;
      historicoTextoRef.current = null;
      return;
    }
    const g = gestoRef.current;
    if (!g) return;
    gestoRef.current = null;
    historicoTextoRef.current = null;
    if (!g.sujo) return;
    undoDimRef.current.push(g.antes);
    if (undoDimRef.current.length > 60) undoDimRef.current.shift();
    redoDimRef.current = [];
    abrirQuandoDimAtualizarRef.current = true;
  };

  const comUndo = (fn: () => void) => {
    if (readOnly || restaurandoRef.current) {
      fn();
      return;
    }
    memorialPainelUndoAtivo = rowKey;
    historicoTextoRef.current = null;
    if (gestoRef.current?.sujo) {
      undoDimRef.current.push(gestoRef.current.antes);
    }
    gestoRef.current = null;
    const antes = clonarDimensoesMemorial(dimRef.current);
    const topo = undoDimRef.current[undoDimRef.current.length - 1];
    const topoIgual = topo != null && JSON.stringify(topo) === JSON.stringify(antes);
    fn();
    if (!topoIgual) undoDimRef.current.push(antes);
    if (undoDimRef.current.length > 60) {
      undoDimRef.current.splice(0, undoDimRef.current.length - 60);
    }
    redoDimRef.current = [];
  };
  comUndoRef.current = comUndo;

  const anotarTextoCalc = (draftKey: string, anterior: string, proximo: string) => {
    if (aplicandoHistoricoRef.current || anterior === proximo) return;
    const h = historicoTextoRef.current;
    if (!h || h.key !== draftKey) {
      historicoTextoRef.current = { key: draftKey, undo: [anterior], redo: [] };
    } else {
      h.undo.push(anterior);
      if (h.undo.length > 120) h.undo.shift();
      h.redo = [];
    }
    aoEditarGesto();
  };

  const gestoEdicao: GestoEdicaoMemorial = {
    aoFocar: abrirGesto,
    aoEditar: aoEditarGesto,
    aoSair: fecharGesto,
    suspenderCommitRef,
  };

  const formulaMode = useMemo(() => {
    if (!focusedCalcKey) return null;
    const draft = draftCalc[focusedCalcKey];
    const text = draft != null ? draft : '';
    if (!String(text).trimStart().startsWith('=')) return null;
    const parsed = parseDraftKeyMedicao(focusedCalcKey);
    if (!parsed) return null;
    return { draftKey: focusedCalcKey, idx: parsed.idx, campo: parsed.campo };
  }, [focusedCalcKey, draftCalc]);

  const syncCalcSelection = (el: HTMLInputElement | null) => {
    if (!el) return;
    const map = mapaFormulaDoInput(el);
    let start = el.selectionStart ?? el.value.length;
    let end = el.selectionEnd ?? start;
    if (map?.segmentos.length) {
      start = posVisivelParaFormula(map.segmentos, start);
      end = posVisivelParaFormula(map.segmentos, end);
    }
    calcSelectionRef.current = { start, end };
  };

  const handleCalcBlur = useCallback(
    (
      draftKey: string,
      raw: string,
      onCommit: (n: number, formulaRaw: string) => void,
      rowCtx?: FormulaRowCtx
    ) => {
      const pending = calcCommitTimersRef.current[draftKey];
      if (pending) {
        clearTimeout(pending);
        delete calcCommitTimersRef.current[draftKey];
      }
      const text = String(raw ?? '').trim();
      const n = parseMedicaoBlurNumber(
        text,
        rowCtx ?? calcRowCtxRef.current[draftKey],
        resolverFormulaRef.current
      );
      onCommit(n ?? 0, text);
      setFocusedCalcKey((k) => (k === draftKey ? null : k));
      if (draftKey in draftCalcRef.current) {
        const next = { ...draftCalcRef.current };
        delete next[draftKey];
        draftCalcRef.current = next;
        setDraftCalc(next);
      }
    },
    []
  );

  const handleCalcChange = useCallback(
    (
      draftKey: string,
      raw: string,
      onCommit: (n: number, formulaRaw: string) => void,
      rowCtx?: FormulaRowCtx
    ) => {
      if (readOnly) return;
      const text = String(raw ?? '');
      const anterior =
        draftKey in draftCalcRef.current
          ? draftCalcRef.current[draftKey]!
          : textoCelulaRef.current(draftKey);
      anotarTextoCalc(draftKey, anterior, text);
      const nextDraft = { ...draftCalcRef.current, [draftKey]: text };
      draftCalcRef.current = nextDraft;
      setDraftCalc(nextDraft);
      calcCommittersRef.current[draftKey] = onCommit;
      if (rowCtx) calcRowCtxRef.current[draftKey] = rowCtx;
      const timers = calcCommitTimersRef.current;
      if (timers[draftKey]) clearTimeout(timers[draftKey]);
      timers[draftKey] = setTimeout(() => {
        delete timers[draftKey];
        const atual = draftCalcRef.current[draftKey];
        if (atual == null) return;
        const n = parseMedicaoBlurNumber(
          atual,
          rowCtx ?? calcRowCtxRef.current[draftKey],
          resolverFormulaRef.current
        );
        if (n === null && atual.trim() !== '') return;
        onCommit(n ?? 0, atual);
      }, MEMORIAL_COMMIT_MS);
    },
    [readOnly]
  );

  const valorExibicaoCalc = (draftKey: string, _formula: string | undefined, valorFormatado: string) => {
    if (draftKey in draftCalc) return draftCalc[draftKey];
    return valorFormatado;
  };

  const focarCalc = (draftKey: string) => {
    abrirGesto();
    setFocusedCalcKey((k) => (k === draftKey ? k : draftKey));
  };

  const entrarNoCalculo = (draftKey: string, formula: string | undefined, valorFormatado: string) => {
    if (readOnly) return;
    const salva = String(formula ?? '').trim();
    const texto = salva.startsWith('=') ? salva : (draftCalcRef.current[draftKey] ?? valorFormatado);
    setFocusedCalcKey(draftKey);
    const nextDraft = { ...draftCalcRef.current, [draftKey]: texto };
    draftCalcRef.current = nextDraft;
    setDraftCalc(nextDraft);
    window.setTimeout(() => {
      const el = calcInputRefs.current[draftKey];
      if (!el) return;
      el.focus();
      const fim = el.value.length;
      el.setSelectionRange(fim, fim);
    }, 0);
  };

  const sairCalc = (
    draftKey: string,
    onCommit: (n: number, formulaRaw: string) => void,
    rowCtx: FormulaRowCtx | undefined
  ) => {
    const atual = draftCalcRef.current[draftKey];
    if (atual == null) {
      setFocusedCalcKey((k) => (k === draftKey ? null : k));
      fecharGesto();
      return;
    }
    handleCalcBlur(draftKey, atual, onCommit, rowCtx);
    fecharGesto();
  };

  const copiaCelula = useCopiaCelulaMedicao();
  const [selecao, setSelecao] = useState<FaixaMedicao | null>(null);
  /** Outras regiões marcadas com Ctrl+clique (a última fica em `selecao`; copiar/colar/apagar agem só nela). */
  const [selecaoExtras, setSelecaoExtras] = useState<FaixaMedicao[]>([]);
  /** Célula com o foco/clique atual: a tooltip de soma já aparece com uma só célula. */
  const [celulaAtiva, setCelulaAtiva] = useState<{ idx: number; col: number } | null>(null);
  /** Última célula clicada: ponto de partida do Shift+clique. */
  const ancoraSelecaoRef = useRef<{ idx: number; col: number } | null>(null);
  const tabelaWrapRef = useRef<HTMLDivElement | null>(null);
  const tabelaScrollRef = useRef<HTMLDivElement | null>(null);

  const linhaDadosDe = (i: number) =>
    linhasEfetivas.slice(0, i + 1).filter(l => !l.cabecalhoSecao).length;

  const linhasDadosDaFaixa = (f: FaixaMedicao) => {
    const out: number[] = [];
    for (let i = f.idxIni; i <= f.idxFim && i < linhasEfetivas.length; i += 1) {
      if (linhasEfetivas[i] && !linhasEfetivas[i]!.cabecalhoSecao) out.push(i);
    }
    return out;
  };

  /** Rótulos, linhas de seção e dados — o que a borda e a cópia enxergam. */
  const linhasVisiveisDaFaixa = (f: FaixaMedicao) => {
    const out: number[] = [];
    if (f.idxIni <= LINHA_ROTULOS && f.idxFim >= LINHA_ROTULOS) out.push(LINHA_ROTULOS);
    for (let i = Math.max(0, f.idxIni); i <= f.idxFim && i < linhasEfetivas.length; i += 1) out.push(i);
    return out;
  };

  const faixaVisivel = (f: FaixaMedicao | null | undefined): FaixaMedicao | null => {
    if (!f) return null;
    const linhas = linhasVisiveisDaFaixa(f);
    if (!linhas.length) return null;
    return { ...f, idxIni: linhas[0]!, idxFim: linhas[linhas.length - 1]! };
  };

  const textoCabecalho = (linhaIdx: number, col: ColunaMedicao): string => {
    if (col === 'detalhes') return dim.rotulosColunas?.detalhes?.trim() || 'DETALHES';
    if (col === 'descricao') {
      if (linhaIdx < 0) return dim.rotulosColunas?.descricao ?? 'DESCRIÇÃO: ';
      return linhasEfetivas[linhaIdx]?.descricao ?? 'DESCRIÇÃO: ';
    }
    if (col === 'C' || col === 'L' || col === 'H' || col === 'N') return dim.rotulosColunas?.[col]?.trim() || col;
    if (col === 'empol') return dim.rotulosColunas?.pct?.trim() || '%';
    if (col === 'A') return 'A';
    if (col === 'V') return 'V';
    return 'Subtotal';
  };

  const textoCelulaMedicao = (ln: LinhaMedicao, col: ColunaMedicao): string => {
    const f = ln.formulas;
    const comFormula = (formula: string | undefined, n: number) => {
      const s = String(formula ?? '').trim();
      return s.startsWith('=') ? s : formatMedicaoCampo(n);
    };
    if (col === 'detalhes') return ln.detalhes ?? '';
    if (col === 'descricao') return ln.descricao ?? '';
    if (col === 'C' || col === 'L' || col === 'H' || col === 'N') return comFormula(f?.[col], ln[col] || 0);
    if (col === 'empol') return comFormula(f?.empolamento, Number(ln.empolamento) || 0);
    if (col === 'A') return comFormula(f?.aManual ?? f?.valorManual, areaExibidaLinha(ln));
    if (col === 'V') return comFormula(f?.vManual ?? f?.valorManual, volumeExibidoLinha(ln, tipo));
    return comFormula(f?.subtotalManual, calcularQuantidadeLinha(ln, tipo));
  };

  textoCelulaRef.current = (draftKey: string) => {
    const parsed = parseDraftKeyMedicao(draftKey);
    if (!parsed) return '';
    const ln = linhasEfetivas[parsed.idx];
    if (!ln) return '';
    const campo = parsed.campo;
    if (
      campo === 'descricao' ||
      campo === 'C' ||
      campo === 'L' ||
      campo === 'H' ||
      campo === 'N' ||
      campo === 'empol' ||
      campo === 'A' ||
      campo === 'V' ||
      campo === 'subtotal'
    ) {
      return textoCelulaMedicao(ln, campo);
    }
    return '';
  };

  const aplicarTextoCalc = (draftKey: string, texto: string) => {
    const onCommit = calcCommittersRef.current[draftKey];
    const rowCtx = calcRowCtxRef.current[draftKey];
    aplicandoHistoricoRef.current = true;
    try {
      if (onCommit) handleCalcChange(draftKey, texto, onCommit, rowCtx);
      else {
        const nextDraft = { ...draftCalcRef.current, [draftKey]: texto };
        draftCalcRef.current = nextDraft;
        setDraftCalc(nextDraft);
      }
    } finally {
      aplicandoHistoricoRef.current = false;
    }
    requestAnimationFrame(() => {
      const el = calcInputRefs.current[draftKey];
      if (!el) return;
      el.focus();
      const fim = el.value.length;
      try {
        el.setSelectionRange(fim, fim);
      } catch {
        /* campo sem seleção */
      }
    });
  };

  const desfazerTexto = () => {
    const h = historicoTextoRef.current;
    if (!h || h.undo.length === 0) return false;
    const el = calcInputRefs.current[h.key];
    if (!el || document.activeElement !== el) return false;
    const atual = draftCalcRef.current[h.key] ?? textoCelulaRef.current(h.key);
    const prev = h.undo.pop()!;
    h.redo.push(atual);
    aplicarTextoCalc(h.key, prev);
    return true;
  };

  const refazerTexto = () => {
    const h = historicoTextoRef.current;
    if (!h || h.redo.length === 0) return false;
    const el = calcInputRefs.current[h.key];
    if (!el || document.activeElement !== el) return false;
    const atual = draftCalcRef.current[h.key] ?? textoCelulaRef.current(h.key);
    const next = h.redo.pop()!;
    h.undo.push(atual);
    aplicarTextoCalc(h.key, next);
    return true;
  };

  const limparRascunhoCalc = () => {
    Object.values(calcCommitTimersRef.current).forEach(clearTimeout);
    calcCommitTimersRef.current = {};
    draftCalcRef.current = {};
    setDraftCalc({});
    setFocusedCalcKey(null);
    historicoTextoRef.current = null;
  };

  const aplicarRestauracao = (proximo: DimensoesItem) => {
    restaurandoRef.current = true;
    suspenderCommitRef.current = true;
    gestoRef.current = null;
    abrirQuandoDimAtualizarRef.current = false;
    limparRascunhoCalc();
    const ae = document.activeElement;
    if (ae instanceof HTMLElement && tabelaWrapRef.current?.contains(ae)) ae.blur();
    restaurarDimRef.current?.(clonarDimensoesMemorial(proximo));
    suspenderCommitRef.current = false;
    restaurandoRef.current = false;
  };

  const desfazerMemorial = () => {
    if (readOnly) return false;
    if (desfazerTexto()) return true;
    const gesto = gestoRef.current;
    if (gesto?.sujo) {
      const atual = clonarDimensoesMemorial(dimRef.current);
      const dimDiferente = JSON.stringify(gesto.antes) !== JSON.stringify(atual);
      const draftDiferente = Object.entries(draftCalcRef.current).some(
        ([k, v]) => v !== textoCelulaRef.current(k)
      );
      if (dimDiferente || draftDiferente) {
        gestoRef.current = null;
        redoDimRef.current.push(atual);
        aplicarRestauracao(gesto.antes);
        return true;
      }
    }
    const antes = undoDimRef.current.pop();
    if (!antes) return false;
    redoDimRef.current.push(clonarDimensoesMemorial(dimRef.current));
    aplicarRestauracao(antes);
    return true;
  };

  const refazerMemorial = () => {
    if (readOnly) return false;
    if (refazerTexto()) return true;
    if (gestoRef.current?.sujo) return false;
    const depois = redoDimRef.current.pop();
    if (!depois) return false;
    undoDimRef.current.push(clonarDimensoesMemorial(dimRef.current));
    aplicarRestauracao(depois);
    return true;
  };

  desfazerRef.current = desfazerMemorial;
  refazerRef.current = refazerMemorial;
  desfazerTextoRef.current = desfazerTexto;
  refazerTextoRef.current = refazerTexto;

  const copiarFaixa = (f: FaixaMedicao) => {
    const linhas = linhasVisiveisDaFaixa(f);
    if (!linhas.length) return '';
    const tiposLinha: TipoLinhaCopiaMedicao[] = [];
    const celulas = linhas.map(i => {
      const linha: string[] = [];
      if (i < 0) {
        tiposLinha.push('rotulos');
        for (let c = f.colIni; c <= f.colFim; c += 1) linha.push(textoCabecalho(i, COLUNAS_MEDICAO[c]!));
        return linha;
      }
      const ln = linhasEfetivas[i]!;
      if (ln.cabecalhoSecao) {
        tiposLinha.push('secao');
        for (let c = f.colIni; c <= f.colFim; c += 1) linha.push(textoCabecalho(i, COLUNAS_MEDICAO[c]!));
        return linha;
      }
      tiposLinha.push('dados');
      for (let c = f.colIni; c <= f.colFim; c += 1) linha.push(textoCelulaMedicao(ln, COLUNAS_MEDICAO[c]!));
      return linha;
    });
    const texto = celulas.map(l => l.join('\t')).join('\n');
    const primeiraDados = linhas.find(i => i >= 0 && !linhasEfetivas[i]?.cabecalhoSecao);
    definirCopiaCelulaMedicao({
      rowKey,
      rotulo: itemRotulo,
      faixa: f,
      linhaDados: primeiraDados == null ? 1 : linhaDadosDe(primeiraDados),
      celulas,
      tiposLinha,
      texto,
    });
    return texto;
  };

  /** Grava uma célula e devolve a linha já atualizada, para as próximas colunas usarem os valores novos. */
  const gravarCelulaMedicao = (i: number, col: ColunaMedicao, bruto: string, local: LinhaMedicao): LinhaMedicao => {
    if (col === 'detalhes') {
      updateLinhaMedicao(rowKey, i, 'detalhes', bruto);
      return { ...local, detalhes: bruto };
    }
    if (col === 'descricao') {
      updateLinhaMedicao(rowKey, i, 'descricao', bruto);
      return { ...local, descricao: bruto };
    }
    const valor = String(bruto ?? '').trim();
    const vazio = valor === '' || valor === '=';
    const n = vazio ? 0 : parseMedicaoBlurNumber(valor, contextoLinhaMedicao(local), resolverFormulaRef.current);
    if (n === null) return local;
    const opts = { formulaRaw: vazio ? '' : valor };
    if (col === 'C' || col === 'L' || col === 'H' || col === 'N') {
      const v = n;
      updateLinhaMedicao(rowKey, i, col, v, opts);
      return { ...local, [col]: v };
    }
    if (col === 'empol') {
      const v = n;
      updateLinhaMedicao(rowKey, i, 'empolamento', v, opts);
      return { ...local, empolamento: v };
    }
    const campoLinha: keyof LinhaMedicao =
      col === 'subtotal' ? 'subtotalManual' : col === 'A' ? 'aManual' : 'vManual';
    updateLinhaMedicao(rowKey, i, campoLinha, vazio ? '' : n, opts);
    return { ...local, [campoLinha]: vazio ? undefined : n };
  };

  const gravarRotulo = (col: ColunaMedicao | undefined, bruto: string) => {
    if (!col || !updateRotuloColunaMedicao) return;
    const texto = bruto.trim();
    if (col === 'detalhes') updateRotuloColunaMedicao('detalhes', texto || 'DETALHES');
    else if (col === 'descricao') updateRotuloColunaMedicao('descricao', texto || 'DESCRIÇÃO: ');
    else if (col === 'C' || col === 'L' || col === 'H' || col === 'N') updateRotuloColunaMedicao(col, texto || col);
    else if (col === 'empol') updateRotuloColunaMedicao('pct', texto || '%');
  };

  const descricaoCopiada = (row: string[], colIni: number) => {
    const off = COL_DESC - colIni;
    if (off >= 0 && off < row.length) return row[off]?.trim() || 'DESCRIÇÃO: ';
    return 'DESCRIÇÃO: ';
  };

  /** Cola rótulos no cabeçalho, ou insere uma linha de cabeçalho sem mexer nas medidas. */
  const colarCabecalhos = (destIdx: number, destCol: number, bloco: string[][]) => {
    if (destIdx < 0) {
      bloco[0]?.forEach((texto, c) => gravarRotulo(COLUNAS_MEDICAO[destCol + c], texto));
      const extras = bloco.slice(1).map(row => descricaoCopiada(row, destCol));
      if (extras.length) addLinhaCabecalhoSecaoMedicao(rowKey, -1, extras);
      setSelecao({
        idxIni: LINHA_ROTULOS,
        idxFim: LINHA_ROTULOS,
        colIni: destCol,
        colFim: Math.min(COLUNAS_MEDICAO.length - 1, destCol + (bloco[0]?.length ?? 1) - 1),
      });
      return;
    }
    const alvo = linhasEfetivas[destIdx];
    if (alvo?.cabecalhoSecao) {
      bloco.forEach((row, r) => {
        const i = destIdx + r;
        const ln = linhasEfetivas[i];
        if (!ln?.cabecalhoSecao) return;
        const offDesc = -destCol;
        if (offDesc >= 0 && offDesc < row.length) updateLinhaMedicao(rowKey, i, 'descricao', row[offDesc] ?? '');
        row.forEach((texto, c) => {
          const col = COLUNAS_MEDICAO[destCol + c];
          if (col && col !== 'descricao') gravarRotulo(col, texto);
        });
      });
      return;
    }
    if (destCol !== COL_DESC) return;
    const descricoes = bloco.map(row => descricaoCopiada(row, destCol));
    addLinhaCabecalhoSecaoMedicao(rowKey, destIdx - 1, descricoes);
    setSelecao({
      idxIni: destIdx,
      idxFim: destIdx + descricoes.length - 1,
      colIni: COL_DESC,
      colFim: COLUNAS_MEDICAO.length - 1,
    });
  };

  /** Aplica o texto de uma célula na linha, inclusive fórmula, sem gravar no pai. */
  const aplicarCelulaNaLinha = (local: LinhaMedicao, col: ColunaMedicao, bruto: string): LinhaMedicao => {
    if (col === 'detalhes') return { ...local, detalhes: bruto };
    if (col === 'descricao') return { ...local, descricao: bruto };
    const valor = String(bruto ?? '').trim();
    const vazio = valor === '' || valor === '=';
    const n = vazio ? 0 : parseMedicaoBlurNumber(valor, contextoLinhaMedicao(local), resolverFormulaRef.current);
    if (n === null) return local;
    const formulaRaw = vazio ? '' : valor;
    const next: LinhaMedicao = { ...local, formulas: local.formulas ? { ...local.formulas } : undefined };
    const setFormula = (campo: CampoFormulaMedicao) => {
      const formulas = { ...(next.formulas ?? {}) };
      if (formulaRaw.startsWith('=')) formulas[campo] = formulaRaw;
      else delete formulas[campo];
      next.formulas = Object.keys(formulas).length > 0 ? formulas : undefined;
    };
    if (col === 'C' || col === 'L' || col === 'H' || col === 'N') {
      next[col] = n;
      setFormula(col);
      return next;
    }
    if (col === 'empol') {
      next.empolamento = n;
      setFormula('empolamento');
      return next;
    }
    const campo = col === 'subtotal' ? 'subtotalManual' : col === 'A' ? 'aManual' : 'vManual';
    if (vazio) delete next[campo];
    else next[campo] = n;
    setFormula(campo);
    return next;
  };

  /**
   * Cola um bloco que mistura cabeçalho (rótulos ou linha de seção) e medidas.
   * O cabeçalho entra na mesma posição, em vez de ser descartado.
   */
  const colarBlocoComCabecalho = (
    destIdx: number,
    destCol: number,
    bloco: string[][],
    tipos: TipoLinhaCopiaMedicao[],
    origem: CopiaCelulaMedicao | null
  ) => {
    const dimBase = clonarDimensoesMemorial(dim);
    const linhas: LinhaMedicao[] = (dimBase.linhas ?? []).map(ln => ({
      ...ln,
      formulas: ln.formulas ? { ...ln.formulas } : undefined,
    }));
    const rotulos = { ...(dimBase.rotulosColunas ?? {}) };
    let cursor = destIdx < 0 ? 0 : destIdx;
    const marcados: number[] = [];
    let colFim = destCol;
    let dadosEscritos = 0;
    const primeira = linhas[0];
    const noTopo =
      destIdx < 0 ||
      (destIdx === 0 &&
        (!primeira ||
          (!primeira.cabecalhoSecao &&
            !String(primeira.descricao ?? '').trim() &&
            !String(primeira.detalhes ?? '').trim() &&
            !primeira.C && !primeira.L && !primeira.H && !primeira.N)));

    const aplicarRotulo = (col: ColunaMedicao | undefined, bruto: string) => {
      if (!col) return;
      const texto = String(bruto ?? '').trim();
      if (col === 'detalhes') rotulos.detalhes = texto || 'DETALHES';
      else if (col === 'descricao') rotulos.descricao = texto || 'DESCRIÇÃO: ';
      else if (col === 'C' || col === 'L' || col === 'H' || col === 'N') rotulos[col] = texto || col;
      else if (col === 'empol') rotulos.pct = texto || '%';
    };

    for (let r = 0; r < bloco.length; r += 1) {
      const tipo = tipos[r] ?? 'dados';
      const row = bloco[r] ?? [];
      if (tipo === 'rotulos') {
        row.forEach((texto, c) => {
          const col = COLUNAS_MEDICAO[destCol + c];
          if (!col) return;
          colFim = Math.max(colFim, destCol + c);
          aplicarRotulo(col, texto);
        });
        if (noTopo && r === 0) {
          marcados.push(LINHA_ROTULOS);
          continue;
        }
      }
      if (tipo === 'secao' || tipo === 'rotulos') {
        const offDesc = COL_DESC - destCol;
        const descInformada = offDesc >= 0 && offDesc < row.length;
        const desc = descInformada
          ? row[offDesc]?.trim() || 'DESCRIÇÃO: '
          : linhas[cursor]?.cabecalhoSecao
            ? (linhas[cursor]?.descricao ?? 'DESCRIÇÃO: ')
            : 'DESCRIÇÃO: ';
        if (linhas[cursor]?.cabecalhoSecao) {
          linhas[cursor] = { ...linhas[cursor]!, descricao: desc };
        } else {
          linhas.splice(cursor, 0, {
            cabecalhoSecao: true,
            descricao: desc,
            C: 0,
            L: 0,
            H: 0,
            N: 0,
            empolamento: 0,
          });
        }
        row.forEach((texto, c) => {
          const col = COLUNAS_MEDICAO[destCol + c];
          if (!col || col === 'descricao') return;
          colFim = Math.max(colFim, destCol + c);
          aplicarRotulo(col, texto);
        });
        marcados.push(cursor);
        cursor += 1;
        continue;
      }
      while (cursor < linhas.length && linhas[cursor]?.cabecalhoSecao) cursor += 1;
      if (cursor >= linhas.length) {
        linhas.push({ descricao: '', C: 0, L: 0, H: 0, N: 0, empolamento: 0 });
      }
      let local = { ...linhas[cursor]! };
      const numDados = linhas.slice(0, cursor + 1).filter(l => !l.cabecalhoSecao).length;
      const delta =
        origem && origem.rowKey === rowKey ? numDados - (origem.linhaDados + dadosEscritos) : 0;
      row.forEach((texto, c) => {
        const col = COLUNAS_MEDICAO[destCol + c];
        if (!col) return;
        colFim = Math.max(colFim, destCol + c);
        const t = delta ? deslocarFormulaLinhas(texto, itemRotulo, delta) : texto;
        local = aplicarCelulaNaLinha(local, col, t);
      });
      linhas[cursor] = local;
      marcados.push(cursor);
      dadosEscritos += 1;
      cursor += 1;
    }

    restaurarDimRef.current?.({
      ...dimBase,
      linhas,
      rotulosColunas: rotulos,
    });

    const idxs = marcados.filter(i => i >= 0);
    if (marcados.includes(LINHA_ROTULOS)) {
      setSelecao({
        idxIni: LINHA_ROTULOS,
        idxFim: idxs.length ? idxs[idxs.length - 1]! : LINHA_ROTULOS,
        colIni: destCol,
        colFim,
      });
      return;
    }
    if (!idxs.length) return;
    setSelecao({ idxIni: idxs[0]!, idxFim: idxs[idxs.length - 1]!, colIni: destCol, colFim });
  };

  const colarBloco = (destIdx: number, destCol: number, bloco: string[][], origem: CopiaCelulaMedicao | null) => {
    if (readOnly || !bloco.length) return;
    const tipos = origem?.tiposLinha;
    const comCabecalho = !!tipos && tipos.length === bloco.length && tipos.some(t => t !== 'dados');
    // Não importa em qual célula da linha se clicou: as colunas copiadas mantêm o lugar.
    if (origem && (bloco[0]?.length ?? 0) > 1 && (comCabecalho || origem.faixa.colIni === 0)) {
      destCol = origem.faixa.colIni;
    }
    if (tipos && comCabecalho) {
      colarBlocoComCabecalho(destIdx, destCol, bloco, tipos, origem);
      return;
    }
    const inicio = Math.max(0, destIdx);
    const destinos: number[] = [];
    for (let i = inicio; i < linhasEfetivas.length && destinos.length < bloco.length; i += 1) {
      if (!linhasEfetivas[i]!.cabecalhoSecao) destinos.push(i);
    }
    const faltam = bloco.length - destinos.length;
    /** Última linha já existente que recebe o bloco; as novas entram logo abaixo dela. */
    const aposIdx = destinos.length > 0
      ? destinos[destinos.length - 1]!
      : (inicio < linhasEfetivas.length ? inicio : linhasEfetivas.length - 1);
    if (faltam > 0) {
      inserirLinhasMedicao(rowKey, aposIdx, faltam);
      for (let k = 0; k < faltam; k += 1) destinos.push(aposIdx + 1 + k);
    }
    if (!destinos.length) return;
    const mesmaMemoria = origem?.rowKey === rowKey;
    const dadosAteAncora = aposIdx >= 0 && aposIdx < linhasEfetivas.length ? linhaDadosDe(aposIdx) : 0;
    const numeroLinhaDados = (i: number) =>
      faltam > 0 && i > aposIdx ? dadosAteAncora + (i - aposIdx) : linhaDadosDe(i);
    let colFim = destCol;
    destinos.forEach((i, r) => {
      const linhaLocal = i < linhasEfetivas.length ? linhasEfetivas[i]! : { descricao: '', C: 0, L: 0, H: 0, N: 0, empolamento: 0 };
      let local = linhaLocal;
      const delta = mesmaMemoria ? numeroLinhaDados(i) - (origem!.linhaDados + r) : 0;
      bloco[r]!.forEach((texto, c) => {
        const col = COLUNAS_MEDICAO[destCol + c];
        if (!col) return;
        colFim = Math.max(colFim, destCol + c);
        const t = delta ? deslocarFormulaLinhas(texto, itemRotulo, delta) : texto;
        local = gravarCelulaMedicao(i, col, t, local);
      });
    });
    if (destinos.length > 1 || colFim > destCol) {
      setSelecao({ idxIni: destinos[0]!, idxFim: destinos[destinos.length - 1]!, colIni: destCol, colFim });
    }
  };

  const colarTexto = (idx: number, col: number, textoColado: string) => {
    const copia = copiaCelulaMedicao;
    const texto = String(textoColado ?? '');
    const bloco =
      copia && (texto.trim() === '' || mesmoTextoCopiado(texto, copia.texto))
        ? copia.celulas
        : texto
          ? blocoDoTexto(texto)
          : null;
    if (!bloco?.length) return;
    comUndo(() => colarBloco(idx, col, bloco, copia && bloco === copia.celulas ? copia : null));
  };

  const copiarCelula = (idx: number, col: ColunaMedicao) =>
    copiarFaixa({ idxIni: idx, idxFim: idx, colIni: COLUNAS_MEDICAO.indexOf(col), colFim: COLUNAS_MEDICAO.indexOf(col) });

  const colarCelula = (idx: number, col: ColunaMedicao, texto: string) =>
    colarTexto(idx, COLUNAS_MEDICAO.indexOf(col), texto);

  const celulaDoAlvo = (alvo: Element | null) => {
    const td = alvo?.closest('[data-col-medicao]');
    const tr = td?.closest('[data-linha-medicao]');
    if (!td || !tr || !tabelaWrapRef.current?.contains(tr)) return null;
    const idx = Number(tr.getAttribute('data-linha-medicao'));
    const col = Number(td.getAttribute('data-col-medicao'));
    return Number.isFinite(idx) && Number.isFinite(col) ? { idx, col } : null;
  };

  const iniciarSelecaoFaixa = (e: React.MouseEvent) => {
    memorialPainelUndoAtivo = rowKey;
    if (e.button !== 0 || readOnly || pickApiRef.current?.session) return;
    const ini = celulaDoAlvo(e.target as Element);
    if (!ini) {
      setSelecao(null);
      setSelecaoExtras([]);
      return;
    }
    const tirarFoco = () => (document.activeElement as HTMLElement | null)?.blur?.();
    if (e.shiftKey && ancoraSelecaoRef.current) {
      // Shift+clique: seleciona da última célula clicada até esta.
      e.preventDefault();
      tirarFoco();
      setSelecao(normalizarFaixa(ancoraSelecaoRef.current, ini));
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      // Ctrl+clique: soma mais uma região à seleção (também dá para arrastar para ampliá-la).
      e.preventDefault();
      tirarFoco();
      // Sem seleção formal (só um clique simples), a célula clicada antes também entra.
      const anterior = ancoraSelecaoRef.current;
      const atual = selecaoRef.current ?? (anterior ? normalizarFaixa(anterior, anterior) : null);
      setSelecaoExtras((prev) => (atual ? [...prev, atual] : prev));
      setSelecao(normalizarFaixa(ini, ini));
    } else {
      setSelecao(null);
      setSelecaoExtras([]);
    }
    ancoraSelecaoRef.current = ini;
    // Durante o arrasto o contorno é desenhado direto no DOM, no máximo 1 vez por quadro, e só quando a célula
    // sob o cursor muda. O estado do React (que re-renderiza a tabela toda) só é atualizado ao soltar.
    let arrastou = false;
    let ultima: { idx: number; col: number } | null = null;
    let faixaFinal: FaixaMedicao | null = null;
    let quadro = 0;
    let pontoX = 0;
    let pontoY = 0;
    let previa: SVGSVGElement | null = null;
    let previaRect: SVGRectElement | null = null;
    const raiz = tabelaScrollRef.current;

    const criarPrevia = () => {
      if (!raiz) return;
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('class', 'pointer-events-none absolute z-[32] overflow-visible text-red-600 dark:text-red-400');
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', '1');
      rect.setAttribute('y', '1');
      rect.setAttribute('fill', 'none');
      rect.setAttribute('stroke', 'currentColor');
      rect.setAttribute('stroke-width', '2');
      svg.appendChild(rect);
      raiz.appendChild(svg);
      previa = svg;
      previaRect = rect;
    };

    /** Mede de novo e posiciona a prévia (o layout muda logo após o início do arrasto: o campo perde o foco). */
    const posicionarPrevia = () => {
      if (!previa || !previaRect || !raiz || !faixaFinal) return;
      const visivel = faixaVisivel(faixaFinal);
      const box = visivel ? caixaDaFaixa(raiz, visivel) : null;
      if (!box) {
        previa.style.visibility = 'hidden';
        return;
      }
      previa.style.visibility = 'visible';
      previa.style.left = `${box.left}px`;
      previa.style.top = `${box.top}px`;
      previa.style.width = `${box.width}px`;
      previa.style.height = `${box.height}px`;
      previaRect.setAttribute('width', String(Math.max(0, box.width - 2)));
      previaRect.setAttribute('height', String(Math.max(0, box.height - 2)));
    };

    const desenhar = () => {
      quadro = 0;
      const atual = celulaDoAlvo(document.elementFromPoint(pontoX, pontoY));
      if (!atual) return;
      if (!arrastou && atual.idx === ini.idx && atual.col === ini.col) return;
      if (ultima && ultima.idx === atual.idx && ultima.col === atual.col) {
        posicionarPrevia();
        return;
      }
      ultima = atual;
      if (!arrastou) {
        arrastou = true;
        document.documentElement.classList.add('medicao-selecionando');
        (document.activeElement as HTMLElement | null)?.blur?.();
        window.getSelection()?.removeAllRanges();
        criarPrevia();
      }
      faixaFinal = normalizarFaixa(ini, atual);
      posicionarPrevia();
      // O layout se ajusta depois do primeiro quadro: mede de novo em seguida.
      requestAnimationFrame(() => requestAnimationFrame(posicionarPrevia));
    };

    const mover = (ev: MouseEvent) => {
      pontoX = ev.clientX;
      pontoY = ev.clientY;
      if (!quadro) quadro = requestAnimationFrame(desenhar);
    };
    const soltar = () => {
      window.removeEventListener('mousemove', mover);
      window.removeEventListener('mouseup', soltar);
      if (quadro) cancelAnimationFrame(quadro);
      document.documentElement.classList.remove('medicao-selecionando');
      (previa as SVGSVGElement | null)?.remove();
      if (arrastou && faixaFinal) setSelecao(faixaFinal);
    };
    window.addEventListener('mousemove', mover);
    window.addEventListener('mouseup', soltar);
  };

  useEffect(() => {
    const onFocusIn = (ev: FocusEvent) => {
      const alvo = ev.target;
      if (!(alvo instanceof Element) || !tabelaWrapRef.current?.contains(alvo)) {
        setCelulaAtiva(null);
        return;
      }
      setCelulaAtiva(celulaDoAlvo(alvo));
    };
    const onMouseDownFora = (ev: MouseEvent) => {
      const alvo = ev.target;
      if (alvo instanceof Element && alvo.closest('[data-soma-tooltip]')) return;
      if (!(alvo instanceof Node) || !tabelaWrapRef.current?.contains(alvo)) setCelulaAtiva(null);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('mousedown', onMouseDownFora, true);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('mousedown', onMouseDownFora, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- celulaDoAlvo só lê refs e o DOM
  }, []);

  const selecaoRef = useRef<FaixaMedicao | null>(null);
  selecaoRef.current = selecao;
  const acoesFaixaRef = useRef({ copiarFaixa, colarTexto, gravarCelulaMedicao, linhasDadosDaFaixa });
  acoesFaixaRef.current = { copiarFaixa, colarTexto, gravarCelulaMedicao, linhasDadosDaFaixa };

  useEffect(() => {
    if (!selecao) return;
    const editando = () => {
      const el = document.activeElement;
      return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
    };
    const teclas = (ev: KeyboardEvent) => {
      const f = selecaoRef.current;
      if (!f || editando()) return;
      const acoes = acoesFaixaRef.current;
      if (ev.key === 'Escape') {
        setSelecao(null);
        setSelecaoExtras([]);
        definirCopiaCelulaMedicao(null);
      } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && !readOnly) {
        ev.preventDefault();
        comUndoRef.current(() => {
          for (const i of acoes.linhasDadosDaFaixa(f)) {
            let local = linhasEfetivas[i]!;
            for (let c = f.colIni; c <= f.colFim; c += 1) {
              local = acoes.gravarCelulaMedicao(i, COLUNAS_MEDICAO[c]!, '', local);
            }
          }
        });
      }
    };
    const copiar = (ev: ClipboardEvent) => {
      const f = selecaoRef.current;
      if (!f || editando() || !ev.clipboardData) return;
      ev.preventDefault();
      ev.clipboardData.setData('text/plain', acoesFaixaRef.current.copiarFaixa(f));
      if (copiaCelulaMedicao) ev.clipboardData.setData('text/html', htmlDaCopia(copiaCelulaMedicao));
    };
    const colar = (ev: ClipboardEvent) => {
      const f = selecaoRef.current;
      if (!f || editando()) return;
      ev.preventDefault();
      acoesFaixaRef.current.colarTexto(f.idxIni, f.colIni, ev.clipboardData?.getData('text/plain') ?? '');
    };
    const fora = (ev: MouseEvent) => {
      const alvo = ev.target;
      if (alvo instanceof Element && alvo.closest('[data-alca-medicao], [data-soma-tooltip]')) return;
      if (!tabelaWrapRef.current?.contains(alvo as Node)) {
        setSelecao(null);
        setSelecaoExtras([]);
      }
    };
    document.addEventListener('keydown', teclas);
    document.addEventListener('copy', copiar);
    document.addEventListener('paste', colar);
    document.addEventListener('mousedown', fora, true);
    return () => {
      document.removeEventListener('keydown', teclas);
      document.removeEventListener('copy', copiar);
      document.removeEventListener('paste', colar);
      document.removeEventListener('mousedown', fora, true);
    };
  }, [selecao, readOnly, linhasEfetivas]);

  useEffect(() => {
    if (!copiaCelula) return;
    const soltarCopia = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') definirCopiaCelulaMedicao(null);
    };
    // Na captura: alguns campos não deixam o Esc chegar ao documento.
    window.addEventListener('keydown', soltarCopia, true);
    return () => window.removeEventListener('keydown', soltarCopia, true);
  }, [copiaCelula]);

  useEffect(() => {
    undoDimRef.current = [];
    redoDimRef.current = [];
    gestoRef.current = null;
    historicoTextoRef.current = null;
    abrirQuandoDimAtualizarRef.current = false;
  }, [rowKey]);

  useEffect(() => {
    if (!abrirQuandoDimAtualizarRef.current) return;
    abrirQuandoDimAtualizarRef.current = false;
    const ae = document.activeElement;
    const dentro = ae instanceof Node && !!tabelaWrapRef.current?.contains(ae);
    if (dentro && !gestoRef.current && !readOnly) {
      gestoRef.current = { antes: clonarDimensoesMemorial(dim), sujo: false };
    }
  }, [dim, readOnly]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented || readOnly) return;
      const historico = teclaHistoricoEdicao(ev);
      if (!historico) return;
      const alvo = ev.target;
      const dentro = alvo instanceof Node && !!tabelaWrapRef.current?.contains(alvo);
      const campo =
        alvo instanceof Element &&
        alvo.closest('input, textarea, select, [contenteditable="true"]');
      if (campo && !dentro) return;
      if (!dentro && memorialPainelUndoAtivo !== rowKey) return;
      const ok = historico === 'undo' ? desfazerRef.current() : refazerRef.current();
      if (!ok) return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (memorialPainelUndoAtivo === rowKey) memorialPainelUndoAtivo = null;
    };
  }, [readOnly, rowKey]);

  const selecaoVisivel = faixaVisivel(selecao);
  const extrasVisiveis = selecaoExtras.map(faixaVisivel).filter((f): f is FaixaMedicao => f != null);
  /** Regiões consideradas na tooltip: a seleção (com as extras do Ctrl) ou, sem seleção, a célula ativa. */
  const copiaVisivel = copiaCelula?.rowKey === rowKey ? faixaVisivel(copiaCelula.faixa) : null;

  const alcaCabecalho = (linha: number, col: number) =>
    !readOnly && !!selecao && selecao.idxIni === linha && selecao.idxFim === linha && selecao.colFim === col;

  /** A seleção é marcada só pelo contorno vermelho (sem fundo rosado nas células). */
  const marcasCelula = (_idx: number, _col: ColunaMedicao): React.ReactNode => null;

  const colarNaDescricao = (idx: number) => colarNoCampoDeTexto(idx, COL_DESC, descAberta === idx);

  const colarNoCampoDeTexto = (idx: number, col: number, aberta: boolean) => (e: React.ClipboardEvent<HTMLInputElement>) => {
    const texto = e.clipboardData.getData('text/plain');
    const copia = copiaCelulaMedicao;
    if (!aberta && !readOnly) {
      // Célula só selecionada (sem edição): o input é somente leitura, então colamos pela memória.
      e.preventDefault();
      e.currentTarget.blur();
      colarTexto(idx, col, texto);
      return;
    }
    const ehBloco =
      /[\t\n]/.test(texto.replace(/\r?\n$/, '')) ||
      (copia != null &&
        mesmoTextoCopiado(texto, copia.texto) &&
        (copia.celulas.length > 1 || (copia.celulas[0]?.length ?? 0) > 1));
    if (!ehBloco) return;
    e.preventDefault();
    e.currentTarget.blur();
    colarTexto(idx, col, texto);
  };

  const textoFonteCelula = (draftKey: string, formula: string | undefined, valorFormatado: string) => {
    if (draftKey in draftCalc) return draftCalc[draftKey]!;
    const salva = String(formula ?? '').trim();
    return salva.startsWith('=') ? salva : valorFormatado;
  };

  /** Mapa das células mescladas de uma coluna: início -> nº de linhas, e as linhas cobertas (sem <td>). */
  const mapaMescla = (campo: 'mesclaDescricao' | 'mesclaDetalhes') => {
    const inicios = new Map<number, number>();
    const cobertas = new Set<number>();
    for (let i = 0; i < linhasEfetivas.length; i += 1) {
      const ln = linhasEfetivas[i];
      if (!ln || ln.cabecalhoSecao || cobertas.has(i)) continue;
      const pedido = Math.floor(Number(ln[campo]) || 0);
      if (pedido < 2) continue;
      let fim = i;
      while (fim + 1 < linhasEfetivas.length && fim + 1 < i + pedido && !linhasEfetivas[fim + 1]?.cabecalhoSecao) fim += 1;
      if (fim === i) continue;
      inicios.set(i, fim - i + 1);
      for (let k = i + 1; k <= fim; k += 1) cobertas.add(k);
    }
    return { inicios, cobertas };
  };
  const mesclaDescricao = mapaMescla('mesclaDescricao');
  const mesclaDetalhes = mapaMescla('mesclaDetalhes');

  /** Colunas (0 = Detalhes, 1 = Descrição) e linhas da seleção atual que podem ser mescladas. */
  const mesclaPossivel = (() => {
    const f = selecaoVisivel;
    if (!f || f.colIni < 0 || f.colFim > COL_DESC || f.idxFim <= f.idxIni) return null;
    for (let i = f.idxIni; i <= f.idxFim; i += 1) {
      const ln = linhasEfetivas[i];
      if (!ln || ln.cabecalhoSecao || ln.origemMemoriaKey || ln.linhaAgregadaCarga) return null;
    }
    return f;
  })();

  const mesclarCelulasSelecao = () => {
    const f = mesclaPossivel;
    if (readOnly || !f) return;
    const span = f.idxFim - f.idxIni + 1;
    comUndo(() => {
      for (let col = f.colIni; col <= f.colFim; col += 1) {
        definirMesclagemMedicao(rowKey, col === 0 ? 'mesclaDetalhes' : 'mesclaDescricao', f.idxIni, span);
      }
    });
    setSelecao(null);
    setSelecaoExtras([]);
  };

  /** Enter confirma a célula e desce para a mesma coluna na linha de baixo. */
  const focarCampoAbaixo = (idx: number, campo: 'descricao' | string) => {
    let prox = idx + 1;
    if (campo !== 'descricao') {
      while (prox < linhasEfetivas.length && linhasEfetivas[prox]?.cabecalhoSecao) prox += 1;
    } else {
      while (prox < linhasEfetivas.length && mesclaDescricao.cobertas.has(prox)) prox += 1;
    }
    if (prox >= linhasEfetivas.length) return;
    window.setTimeout(() => {
      if (campo === 'descricao') descInputRefs.current[prox]?.focus();
      else calcInputRefs.current[`${rowKey}|${prox}|${campo}`]?.focus();
    }, 0);
  };

  const handleCalcKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (copiaCelulaMedicao) definirCopiaCelulaMedicao(null);
      e.currentTarget.blur();
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    const parsed = focusedCalcKey ? parseDraftKeyMedicao(focusedCalcKey) : null;
    e.currentTarget.blur();
    if (!parsed) return;
    focarCampoAbaixo(parsed.idx, parsed.campo);
  };

  const handleDescricaoKeyDown = (idx: number) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'c' && descAberta !== idx) {
      const texto = copiarCelula(idx, 'descricao');
      void navigator.clipboard?.writeText(texto).catch(() => {});
      return;
    }
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape' && copiaCelulaMedicao) definirCopiaCelulaMedicao(null);
    e.currentTarget.blur();
    if (e.key === 'Enter') focarCampoAbaixo(idx, 'descricao');
  };

  const inserirTokenFormula = useCallback(
    (token: string) => {
      if (!formulaMode) return;
      const { draftKey, campo } = formulaMode;
      const selfToken = tokenDoCampoMedicao(campo);
      if (!token.startsWith('{') && selfToken && selfToken === token) return;

      const input = calcInputRefs.current[draftKey];
      const map = mapaFormulaDoInput(input);
      const current =
        draftCalcRef.current[draftKey] != null
          ? draftCalcRef.current[draftKey]!
          : map?.formula
            ? map.formula
            : String(input?.value ?? '=').startsWith('=')
              ? String(input?.value ?? '=')
              : '=';
      const startVis = input?.selectionStart ?? null;
      const endVis = input?.selectionEnd ?? null;
      let start =
        map?.segmentos.length && startVis != null
          ? posVisivelParaFormula(map.segmentos, startVis)
          : startVis ?? calcSelectionRef.current.start ?? current.length;
      let end =
        map?.segmentos.length && endVis != null
          ? posVisivelParaFormula(map.segmentos, endVis)
          : endVis ?? calcSelectionRef.current.end ?? start;
      if (start === end) {
        const antes = current.slice(0, start);
        const espacos = antes.match(/\s*$/)?.[0].length ?? 0;
        const nucleo = antes.slice(0, antes.length - espacos);
        const terminaOperador = nucleo === '' || /[+\-*/(^;,]$/.test(nucleo) || nucleo.endsWith('=');
        const ref = nucleo.match(
          /(\{[^{}!]+!(?:\d+|T)!(?:SUB|C|L|H|N|%|A|V)\}|%|(?<![A-Za-zÀ-ÿ0-9_.])SUB(?![A-Za-zÀ-ÿ0-9_.])|(?<![A-Za-zÀ-ÿ0-9_.])[CLHNAV](?![A-Za-zÀ-ÿ0-9_.]))$/i
        );
        if (!terminaOperador && ref?.[1]) {
          start = nucleo.length - ref[1].length;
          end = antes.length;
        }
      }
      const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
      anotarTextoCalc(draftKey, current, next);
      ultimaFormulaPorClique = next;
      const onCommit = calcCommittersRef.current[draftKey];
      const rowCtx = calcRowCtxRef.current[draftKey];
      const nextDraft = { ...draftCalcRef.current, [draftKey]: next };
      draftCalcRef.current = nextDraft;
      setDraftCalc(nextDraft);
      if (onCommit) {
        const timers = calcCommitTimersRef.current;
        if (timers[draftKey]) clearTimeout(timers[draftKey]);
        timers[draftKey] = setTimeout(() => {
          delete timers[draftKey];
          const atual = draftCalcRef.current[draftKey];
          if (atual == null) return;
          const n = parseMedicaoBlurNumber(atual, rowCtx, resolverFormulaRef.current);
          if (n !== null) onCommit(n, atual);
        }, MEMORIAL_COMMIT_MS);
      }
      requestAnimationFrame(() => {
        const el = calcInputRefs.current[draftKey];
        if (!el) return;
        el.focus();
        const posFormula = start + token.length;
        const mapaNovo = mapaFormulaDoInput(el);
        const pos = mapaNovo?.segmentos.length
          ? posFormulaParaVisivel(mapaNovo.segmentos, posFormula)
          : posFormula;
        el.setSelectionRange(pos, pos);
        calcSelectionRef.current = { start: posFormula, end: posFormula };
      });
    },
    [formulaMode, draftCalc]
  );

  const insertTokenRef = useRef<(token: string) => void>(() => {});
  insertTokenRef.current = (token: string) => {
    inserirTokenFormula(token);
  };

  const formulaSessionKey = formulaMode
    ? `${rowKey}|${formulaMode.idx}|${formulaMode.campo}`
    : '';

  const formulaAtual = formulaMode ? (draftCalc[formulaMode.draftKey] ?? '') : '';

  useEffect(() => {
    const api = pickApiRef.current;
    if (!api) return;
    if (!formulaMode) {
      api.clearIf(rowKey);
      return;
    }
    api.setSession({
      itemKey: rowKey,
      idx: formulaMode.idx,
      campo: formulaMode.campo,
      formula: formulaAtual,
      insert: token => insertTokenRef.current(token),
    });
    return () => {
      pickApiRef.current?.clearIf(rowKey);
    };
    // formulaMode entra só pela chave da célula; o insert vive no ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formulaSessionKey, rowKey]);

  useEffect(() => {
    if (!formulaSessionKey) return;
    pickApiRef.current?.setFormula(rowKey, formulaAtual);
  }, [formulaSessionKey, formulaAtual, rowKey]);

  const onPickFormulaCell = useCallback(
    (e: React.MouseEvent, idx: number | 'T', campo: string, token: FormulaPickToken) => {
      const session = pickApiRef.current?.session ?? null;
      if (session) {
        if (idx !== 'T' && session.itemKey === rowKey && session.idx === idx && session.campo === campo) {
          return false;
        }
        e.preventDefault();
        e.stopPropagation();
        const mesmaLinha = idx !== 'T' && session.itemKey === rowKey && session.idx === idx;
        const linhaDados =
          idx === 'T'
            ? 'T'
            : linhasEfetivas.slice(0, idx + 1).filter(ln => !ln.cabecalhoSecao).length;
        const texto = mesmaLinha ? token : `{${itemRotulo.trim()}!${linhaDados}!${token}}`;
        session.insert(texto);
        return true;
      }
      if (idx === 'T' || !formulaMode || formulaMode.idx !== idx) return false;
      const selfToken = tokenDoCampoMedicao(formulaMode.campo);
      if (selfToken && selfToken === token) return false;
      if (formulaMode.campo === campo) return false;
      e.preventDefault();
      e.stopPropagation();
      inserirTokenFormula(token);
      return true;
    },
    [formulaMode, inserirTokenFormula, itemRotulo, linhasEfetivas, rowKey]
  );

  const bindCalcInput = (
    draftKey: string,
    onCommit: (n: number, formulaRaw: string) => void,
    rowCtx: FormulaRowCtx
  ) => {
    calcCommittersRef.current[draftKey] = onCommit;
    calcRowCtxRef.current[draftKey] = rowCtx;
    return {
      ref: (el: HTMLInputElement | null) => {
        calcInputRefs.current[draftKey] = el;
      },
      onSelect: (e: React.SyntheticEvent<HTMLInputElement>) => syncCalcSelection(e.currentTarget),
      onKeyUp: (e: React.KeyboardEvent<HTMLInputElement>) => syncCalcSelection(e.currentTarget),
      onClick: (e: React.MouseEvent<HTMLInputElement>) => syncCalcSelection(e.currentTarget),
    };
  };

  useEffect(
    () => () => {
      Object.values(calcCommitTimersRef.current).forEach(clearTimeout);
    },
    []
  );

  /** Janela «Adicionar várias linhas»: depois de qual linha e quantas. */
  const [variasLinhas, setVariasLinhas] = useState<{ idx: number; texto: string } | null>(null);
  const [menuCtxMedicao, setMenuCtxMedicao] = useState<{ left: number; top: number; idx: number; col: number | null } | null>(null);
  const [somaTotalVisivel, setSomaTotalVisivel] = useState(false);
  const [calcSemBdiVisivel, setCalcSemBdiVisivel] = useState(false);
  const totalSemBdiCelulaRef = useRef<HTMLTableCellElement | null>(null);
  const [obsLocalDraft, setObsLocalDraft] = useState(dim.observacao ?? '');
  const tituloItemRowRef = useRef<HTMLTableRowElement | null>(null);
  const [tituloItemRowH, setTituloItemRowH] = useState(44);

  useEffect(() => {
    setObsLocalDraft(dim.observacao ?? '');
  }, [dim.observacao, rowKey]);

  useEffect(() => {
    setSomaTotalVisivel(false);
    setCalcSemBdiVisivel(false);
  }, [rowKey]);

  useEffect(() => {
    if (!calcSemBdiVisivel) return;
    const sair = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setCalcSemBdiVisivel(false);
    };
    const fora = (ev: MouseEvent) => {
      const alvo = ev.target as Node | null;
      if (alvo && totalSemBdiCelulaRef.current?.contains(alvo)) return;
      setCalcSemBdiVisivel(false);
    };
    document.addEventListener('keydown', sair);
    document.addEventListener('mousedown', fora, true);
    return () => {
      document.removeEventListener('keydown', sair);
      document.removeEventListener('mousedown', fora, true);
    };
  }, [calcSemBdiVisivel]);

  useEffect(() => {
    if (!somaTotalVisivel) return;
    const sair = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setSomaTotalVisivel(false);
    };
    const fora = (ev: MouseEvent) => {
      const alvo = ev.target as Node | null;
      if (alvo && tabelaWrapRef.current?.contains(alvo)) return;
      setSomaTotalVisivel(false);
    };
    document.addEventListener('keydown', sair);
    document.addEventListener('mousedown', fora, true);
    return () => {
      document.removeEventListener('keydown', sair);
      document.removeEventListener('mousedown', fora, true);
    };
  }, [somaTotalVisivel]);

  const observacaoPreenchida = obsLocalDraft.trim().length > 0;

  useLayoutEffect(() => {
    const el = tituloItemRowRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) setTituloItemRowH(h);
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [itemDescricao, itemRotulo, unidadeMedida, dim.observacao]);

  const stickyHeaderTopStyle = { top: tituloItemRowH } as const;

  useEffect(() => {
    if (!readOnly) return;
    setMenuCtxMedicao(null);
    const ae = typeof document !== 'undefined' ? document.activeElement : null;
    if (ae instanceof HTMLElement) ae.blur();
  }, [readOnly]);

  useEffect(() => {
    if (!menuCtxMedicao) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuCtxMedicao(null);
      }
    };
    window.addEventListener('keydown', onKey);
    const t = window.setTimeout(() => {
      window.addEventListener('click', fechar);
    }, 0);
    function fechar() {
      setMenuCtxMedicao(null);
    }
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(t);
      window.removeEventListener('click', fechar);
    };
  }, [menuCtxMedicao]);

  const eventoSobreCampoEditavel = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest('input, textarea, select, button, a, [role="combobox"], [data-col-medicao]'));
  };

  const posicaoMenuLinha = (e: React.MouseEvent, altura = 156) => {
    const mw = 220;
    let left = e.clientX;
    let top = e.clientY;
    left = Math.min(left, window.innerWidth - mw - 8);
    top = Math.min(top, window.innerHeight - altura - 8);
    return { left, top };
  };

  const pressaoLinhaRef = useRef<{ x: number; y: number; campo: boolean } | null>(null);

  const marcarPressaoLinha = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    pressaoLinhaRef.current = {
      x: e.clientX,
      y: e.clientY,
      campo: eventoSobreCampoEditavel(e.target),
    };
  };

  const abrirMenuCtxMedicao = (e: React.MouseEvent, idx: number) => {
    if (readOnly) return;
    if (e.type === 'click') {
      const pressao = pressaoLinhaRef.current;
      pressaoLinhaRef.current = null;
      if (alcaMedicaoArrastando) return;
      if (eventoSobreCampoEditavel(e.target) || pressao?.campo) return;
      if (pressao && (Math.abs(e.clientX - pressao.x) > 4 || Math.abs(e.clientY - pressao.y) > 4)) return;
    }
    e.preventDefault();
    e.stopPropagation();
    const tdClicado = (e.target as HTMLElement | null)?.closest?.('td[data-col-medicao]') as HTMLElement | null;
    const colClicada = tdClicado ? Number(tdClicado.getAttribute('data-col-medicao')) : NaN;
    setMenuCtxMedicao({ ...posicaoMenuLinha(e), idx, col: Number.isFinite(colClicada) ? colClicada : null });
  };

  /** Descrição + C + L + H + N + % + A + V + Subtotal. */
  const contarColunasGrade = () => 10;

  const celulaVazia = (title?: string) => (
    <td className={`${tdRest} text-center`} title={title}>
      <span className="text-sm text-gray-300 dark:text-gray-600 select-none" aria-hidden>
        —
      </span>
    </td>
  );

  const lnFallback: LinhaMedicao = { C: 0, L: 0, H: 0, N: 0, empolamento: 0 };

  const totalMemoriaQtd = (linhasEfetivas ?? [])
    .filter(ln => !ln.cabecalhoSecao)
    .reduce((s, ln) => s + calcularQuantidadeLinha(ln, tipo), 0);

  const renderCabecalhoServico = (colCount: number, onAbrirMenu?: (e: React.MouseEvent) => void) => (
    <tr
      ref={tituloItemRowRef}
      className={`${gradeTableRowTrCls}${onAbrirMenu ? ' cursor-pointer' : ''}`}
      onClick={onAbrirMenu}
      onContextMenu={onAbrirMenu}
    >
      {/* Nº do item (colorido) em coluna própria */}
      <th
        className={`sticky top-0 z-30 ${MEMORIAL_TITLE_ROW_MIN_H} !p-0 align-middle !border-x-0 !border-t-0 !border-b !border-r !border-gray-200 dark:!border-gray-600 !shadow-none ${
          estiloTitulo ? '' : 'bg-red-600 text-white dark:bg-red-950/90'
        }`}
        style={estiloTitulo}
        aria-label={`Item ${itemRotulo || '—'}`}
      >
        <div className="flex h-full min-h-[2.75rem] w-full items-center justify-center px-1 text-sm font-bold tabular-nums">
          {itemRotulo || '—'}
        </div>
      </th>
      {/* Descrição do item — até a coluna C */}
      <th
        className={`sticky top-0 z-30 ${MEMORIAL_TITLE_ROW_MIN_H} !p-0 align-middle text-sm font-bold !border-x-0 !border-t-0 !border-b !border-r !border-gray-200 dark:!border-gray-600 !bg-white dark:!bg-gray-900 !shadow-none ${colDesc}`}
      >
        <div className="flex h-full min-h-[2.75rem] w-full items-stretch">
          <div className="flex min-w-0 flex-1 items-center bg-white px-3 py-2.5 dark:bg-gray-900 sm:px-3.5">
            <p className="min-w-0 flex-1 whitespace-normal break-words text-left text-sm font-bold uppercase leading-relaxed text-gray-900 dark:text-gray-100">
              {itemDescricao}
            </p>
            {onMemoriasIncluidasChange && !readOnly ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setModalMemoriasAberto(true);
                }}
                className="ml-2 inline-flex h-7 w-7 shrink-0 items-center justify-center border-0 bg-transparent p-0 text-gray-500 shadow-none outline-none ring-0 transition-colors hover:text-red-600 focus:outline-none focus:ring-0 dark:text-gray-400 dark:hover:text-red-400"
                title="Incluir memória"
                aria-label="Incluir memória"
              >
                <ListPlus className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>
      </th>
      {/* Unidade alinhada à coluna C (Comprimento) */}
      <th
        className={`sticky top-0 z-30 ${MEMORIAL_TITLE_ROW_MIN_H} px-2 py-0 text-center align-middle sm:px-3 !border-t-0 !border-b !border-r !border-gray-200 bg-white dark:!border-gray-600 dark:bg-gray-900 !shadow-none ${colMed}`}
        title="Unidade de medida"
      >
        {/* Maior que os rótulos ao lado: em 11px o ² e o ³ quase não se distinguem. */}
        <span className="text-sm font-bold uppercase leading-none text-gray-800 dark:text-gray-100">
          {unidadeMedida.trim() || '—'}
        </span>
      </th>
      {[
        { rotulo: 'Quantidade', valor: totalMemoriaQtd, title: 'Total da memória de cálculo', calculo: false, moeda: false, cor: 0 },
        { rotulo: 'Unitário s/ BDI', valor: precoUnitarioSemBdi, title: 'Valor unitário sem BDI', calculo: false, moeda: true, cor: 1 },
        {
          rotulo: 'Total s/ BDI',
          valor: precoUnitarioSemBdi == null ? null : totalMemoriaQtd * precoUnitarioSemBdi,
          title: 'Duplo clique para ver o cálculo (quantidade × unitário s/ BDI)',
          calculo: true,
          moeda: true, cor: -1,
        },
      ].map(c => (
        <th
          key={c.rotulo}
          ref={c.calculo ? totalSemBdiCelulaRef : undefined}
          className={`sticky top-0 z-30 ${MEMORIAL_TITLE_ROW_MIN_H} px-2 py-0 text-center align-middle !border-t-0 !border-b !border-r !border-gray-200 bg-white dark:!border-gray-600 dark:bg-gray-900 !shadow-none ${colMed} ${
            !calcSemBdiVisivel
              ? ''
              : c.calculo
                ? 'ring-2 ring-inset ring-red-600 dark:ring-red-400'
                : (PALETA_FORMULA[c.cor]?.celula ?? '')
          }`}
          title={c.title}
          onClick={e => e.stopPropagation()}
          onContextMenu={e => e.stopPropagation()}
          onDoubleClick={
            c.calculo && c.valor != null
              ? e => {
                  e.preventDefault();
                  e.stopPropagation();
                  setCalcSemBdiVisivel(v => !v);
                }
              : undefined
          }
        >
          <div className="flex flex-col items-center justify-center leading-tight">
            <span className="text-[9px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
              {c.rotulo}
            </span>
            <span className="text-xs font-bold tabular-nums text-gray-800 dark:text-gray-100">
              {c.valor == null ? '—' : `${c.moeda ? 'R$ ' : ''}${formatMedicaoCentavos(c.valor)}`}
            </span>
          </div>
          {c.calculo && calcSemBdiVisivel && totalSemBdiCelulaRef.current && precoUnitarioSemBdi != null ? (
            <DicaFormulaCompleta
              ancora={totalSemBdiCelulaRef.current}
              segmentos={(() => {
                const qtd = formatMedicaoCentavos(totalMemoriaQtd);
                const unit = formatMedicaoCentavos(precoUnitarioSemBdi);
                const neutro = 'text-gray-900 dark:text-gray-100';
                return [
                  { texto: '=', classe: neutro, iniFormula: 0, fimFormula: 1 },
                  { texto: qtd, classe: PALETA_FORMULA[0]!.texto, iniFormula: 1, fimFormula: 1 + qtd.length },
                  { texto: '*', classe: neutro, iniFormula: 1 + qtd.length, fimFormula: 2 + qtd.length },
                  {
                    texto: unit,
                    classe: PALETA_FORMULA[1]!.texto,
                    iniFormula: 2 + qtd.length,
                    fimFormula: 2 + qtd.length + unit.length,
                  },
                ];
              })()}
              texto={`=${formatMedicaoCentavos(totalMemoriaQtd)}*${formatMedicaoCentavos(precoUnitarioSemBdi)}`}
            />
          ) : null}
        </th>
      ))}
      <th
        colSpan={Math.max(1, colCount - 5)}
        className={`sticky top-0 z-30 ${MEMORIAL_TITLE_ROW_MIN_H} relative !p-0 align-stretch !border-x-0 !border-t-0 !border-b !border-gray-200 dark:!border-gray-600 !shadow-none transition-colors ${
          observacaoPreenchida
            ? '!bg-amber-100 dark:!bg-yellow-500/25'
            : '!bg-white dark:!bg-gray-900'
        }`}
        onClick={e => e.stopPropagation()}
        onContextMenu={e => e.stopPropagation()}
      >
        <MemorialCampoLocal
          committedValue={dim.observacao ?? ''}
          onCommit={raw => updateObservacaoMedicao?.(raw)}
          onLocalChange={setObsLocalDraft}
          disabled={readOnly || !updateObservacaoMedicao}
          placeholder="Observação..."
          ariaLabel="Observação do item"
          title={readOnly ? 'Memória travada — não é possível editar' : 'Observação'}
          className={localValue =>
            `absolute inset-0 box-border h-full w-full min-w-0 border-0 bg-transparent px-2.5 py-2 text-left text-xs font-medium leading-snug shadow-none outline-none ring-0 transition-colors placeholder:font-normal placeholder:text-gray-400 focus:outline-none focus:ring-0 dark:placeholder:text-slate-500 sm:px-3 ${
              localValue.trim()
                ? 'text-amber-950 dark:text-yellow-50'
                : 'text-gray-800 dark:text-gray-100'
            }`
          }
        />
      </th>
    </tr>
  );

  /** Arrastar a alça do cabeçalho insere uma cópia da linha, sem gravar o rótulo nas medidas. */
  const copiarLinhaCabecalhoArrastando = (idxOrigem: number, ateIdx: number) => {
    if (readOnly || !Number.isFinite(ateIdx) || ateIdx < 0 || ateIdx === idxOrigem) return;
    const descricao =
      idxOrigem < 0
        ? (dim.rotulosColunas?.descricao ?? 'DESCRIÇÃO: ')
        : (linhasEfetivas[idxOrigem]?.descricao ?? 'DESCRIÇÃO: ');
    comUndo(() => {
      addLinhaCabecalhoSecaoMedicao(rowKey, ateIdx - 1, descricao);
      setSelecao({
        idxIni: ateIdx,
        idxFim: ateIdx,
        colIni: COL_DESC,
        colFim: COLUNAS_MEDICAO.length - 1,
      });
    });
  };

  type ColCabecalho = 'C' | 'L' | 'H' | 'N' | 'pct';

  const renderRotuloFixo = (texto: string, col: ColunaMedicao, as: 'th' | 'td', linha: number, sticky: boolean) => (
    <CelulaCabecalho
      as={as}
      col={COLUNAS_MEDICAO.indexOf(col)}
      className={sticky ? thRestSticky : thRest}
      style={sticky ? stickyHeaderTopStyle : undefined}
      marca={marcasCelula(linha, col)}
      alca={alcaCabecalho(linha, COLUNAS_MEDICAO.indexOf(col))}
      readOnly={readOnly}
      onCopiarLinha={ate => copiarLinhaCabecalhoArrastando(linha, ate)}
    >
      <div tabIndex={readOnly ? -1 : 0} className={rotuloFixoCls}>
        {texto}
      </div>
    </CelulaCabecalho>
  );

  const renderRotuloSelect = (
    col: ColCabecalho,
    titleCell: string | undefined,
    as: 'th' | 'td',
    linha: number,
    stickyThead = false
  ) => {
    const padraoPorCampo: Record<ColCabecalho, string> = {
      C: 'C',
      L: 'L',
      H: 'H',
      N: 'N',
      pct: '%'
    };
    const salvo = (col === 'pct' ? dim.rotulosColunas?.pct : dim.rotulosColunas?.[col])?.trim();
    const valorAtual = salvo || padraoPorCampo[col];
    const ariaDim =
      col === 'C'
        ? 'comprimento'
        : col === 'L'
          ? 'largura'
          : col === 'H'
            ? 'altura'
            : col === 'N'
              ? 'fator N'
              : 'empolamento ou fator %';
    const coluna = (col === 'pct' ? 'empol' : col) as ColunaMedicao;
    const indice = COLUNAS_MEDICAO.indexOf(coluna);
    return (
      <CelulaCabecalho
        as={as}
        col={indice}
        className={stickyThead ? thRestSticky : thRest}
        style={stickyThead ? stickyHeaderTopStyle : undefined}
        title={titleCell}
        marca={marcasCelula(linha, coluna)}
        alca={alcaCabecalho(linha, indice)}
        readOnly={readOnly}
        onCopiarLinha={ate => copiarLinhaCabecalhoArrastando(linha, ate)}
      >
        <MemorialCampoLocal
          committedValue={valorAtual}
          onCommit={(raw) => {
            const texto = raw.trim();
            updateRotuloColunaMedicao?.(col, texto || padraoPorCampo[col]);
          }}
          disabled={readOnly || !updateRotuloColunaMedicao}
          editando={rotuloAberto === `${linha}:${col}`}
          onPedirEdicao={() => setRotuloAberto(`${linha}:${col}`)}
          onBlur={() => setRotuloAberto((atual) => (atual === `${linha}:${col}` ? null : atual))}
          className={inputThRotuloCls}
          placeholder={padraoPorCampo[col]}
          ariaLabel={`Rótulo da coluna de ${ariaDim}`}
          title={titleCell || `Rótulo da coluna de ${ariaDim}`}
        />
      </CelulaCabecalho>
    );
  };

  /** Uma linha de cabeçalho das colunas de medição (dentro de &lt;thead&gt;). */
  const renderHeaderRow = (_ln0: LinhaMedicao) => {
    return (
      <tr className={gradeTableRowTrCls} data-linha-medicao={LINHA_ROTULOS}>
        <th className={`${thRestSticky} !p-0 focus-within:z-[22]`} style={stickyHeaderTopStyle} data-col-medicao={0}>
          <div className={caixaFocoDescricaoCls}>
          <MemorialCampoLocal
            committedValue={dim.rotulosColunas?.detalhes ?? 'DETALHES'}
            onCommit={(raw) => updateRotuloColunaMedicao?.('detalhes', raw.trim() || 'DETALHES')}
            disabled={readOnly || !updateRotuloColunaMedicao}
            editando={rotuloAberto === `${LINHA_ROTULOS}:detalhes`}
            onPedirEdicao={() => setRotuloAberto(`${LINHA_ROTULOS}:detalhes`)}
            onBlur={() =>
              setRotuloAberto((atual) => (atual === `${LINHA_ROTULOS}:detalhes` ? null : atual))
            }
            className={inputThRotuloCls}
            placeholder="DETALHES"
            ariaLabel="Rótulo da coluna Detalhes"
            onPaste={colarNoCampoDeTexto(LINHA_ROTULOS, 0, rotuloAberto === `${LINHA_ROTULOS}:detalhes`)}
          />
          </div>
        </th>
        <CelulaCabecalho
          as="th"
          col={COL_DESC}
          className={thFirstSticky}
          style={stickyHeaderTopStyle}
          marca={marcasCelula(LINHA_ROTULOS, 'descricao')}
          alca={alcaCabecalho(LINHA_ROTULOS, COL_DESC)}
          readOnly={readOnly}
          onCopiarLinha={ate => copiarLinhaCabecalhoArrastando(LINHA_ROTULOS, ate)}
        >
          <MemorialCampoLocal
            committedValue={dim.rotulosColunas?.descricao ?? 'DESCRIÇÃO: '}
            onCommit={(raw) => updateRotuloColunaMedicao?.('descricao', raw)}
            disabled={readOnly || !updateRotuloColunaMedicao}
            editando={descAberta === LINHA_ROTULOS}
            onPedirEdicao={() => setDescAberta(LINHA_ROTULOS)}
            onBlur={() => setDescAberta((atual) => (atual === LINHA_ROTULOS ? null : atual))}
            className={inputThDescricaoCls}
            ariaLabel="Rótulo da coluna Descrição"
            onPaste={colarNaDescricao(LINHA_ROTULOS)}
          />
        </CelulaCabecalho>
        {renderRotuloSelect('C', undefined, 'th', LINHA_ROTULOS, true)}
        {renderRotuloSelect('L', undefined, 'th', LINHA_ROTULOS, true)}
        {renderRotuloSelect('H', undefined, 'th', LINHA_ROTULOS, true)}
        {renderRotuloSelect('pct', 'Fator de empolamento / perdas', 'th', LINHA_ROTULOS, true)}
        {renderRotuloSelect('N', undefined, 'th', LINHA_ROTULOS, true)}
        {renderRotuloFixo('A', 'A', 'th', LINHA_ROTULOS, true)}
        {renderRotuloFixo('V', 'V', 'th', LINHA_ROTULOS, true)}
        {renderRotuloFixo('Subtotal', 'subtotal', 'th', LINHA_ROTULOS, true)}
        <th className={thRestSticky} style={stickyHeaderTopStyle}>
          <div className={rotuloFixoCls}>TOTAL</div>
        </th>
      </tr>
    );
  };

  const contextoLinhaMedicao = (linha: LinhaMedicao): FormulaRowCtx => {
    const empolVal =
      linha.empolamento ??
      ((linha as unknown as { percPerda?: number }).percPerda != null
        ? 1 + (linha as unknown as { percPerda: number }).percPerda / 100
        : 0);
    return {
      C: linha.C || 0,
      L: linha.L || 0,
      H: linha.H || 0,
      N: linha.N || 0,
      empolamento: Number(empolVal) || 0,
      A: areaExibidaLinha(linha),
      V: volumeExibidoLinha(linha, tipo),
      SUB: calcularQuantidadeLinha(linha, tipo),
    };
  };

  const copiarFormulaParaBaixo = (
    idxOrigem: number,
    campo: ColunaMedicao,
    textoOrigem: string,
    ateIdx: number
  ) => {
    if (readOnly || !Number.isFinite(ateIdx) || ateIdx === idxOrigem) return;
    comUndo(() => {
      const texto = String(textoOrigem ?? '').trim();
      const inicio = Math.max(0, Math.min(idxOrigem, ateIdx));
      const fim = Math.min(linhasEfetivas.length - 1, Math.max(idxOrigem, ateIdx));
      for (let i = inicio; i <= fim; i += 1) {
        if (i === idxOrigem) continue;
        const linha = linhasEfetivas[i];
        if (!linha || linha.cabecalhoSecao) continue;
        const textoLinha = deslocarFormulaLinhas(texto, itemRotulo, linhaDadosDe(i) - linhaDadosDe(idxOrigem));
        gravarCelulaMedicao(i, campo, textoLinha, linha);
      }
      // Como no Excel: depois de preencher, a seleção passa a cobrir todas as células preenchidas.
      const col = COLUNAS_MEDICAO.indexOf(campo);
      if (col >= 0) setSelecao({ idxIni: inicio, idxFim: fim, colIni: col, colFim: col });
    });
  };

  const renderLinhaCabecalhoSecao = (ln: LinhaMedicao, idx: number, _ln0Ref: LinhaMedicao) => {
    return (
      <tr
        key={idx}
        data-linha-medicao={idx}
        className={gradeTableRowTrCls}
        onMouseDown={marcarPressaoLinha}
        onClick={e => abrirMenuCtxMedicao(e, idx)}
        onContextMenu={e => abrirMenuCtxMedicao(e, idx)}
      >
        <td className={`${thRest} relative !p-0 focus-within:z-[4]`} data-col-medicao={0}>
          <div className={caixaFocoDescricaoCls}>
            <div tabIndex={readOnly ? -1 : 0} className={rotuloFixoCls}>
              {dim.rotulosColunas?.detalhes?.trim() || 'DETALHES'}
            </div>
          </div>
        </td>
        <CelulaCabecalho
          as="td"
          col={COL_DESC}
          className={thFirst}
          marca={marcasCelula(idx, 'descricao')}
          alca={alcaCabecalho(idx, COL_DESC)}
          readOnly={readOnly}
          onCopiarLinha={ate => copiarLinhaCabecalhoArrastando(idx, ate)}
        >
          <MemorialCampoLocal
            committedValue={ln.descricao ?? 'DESCRIÇÃO: '}
            onCommit={(raw) => updateLinhaMedicao(rowKey, idx, 'descricao', raw)}
            disabled={readOnly}
            editando={descAberta === idx}
            onPedirEdicao={() => setDescAberta(idx)}
            className={inputThDescricaoCls}
            ariaLabel="Descrição da linha de cabeçalho de seção"
            onPaste={colarNaDescricao(idx)}
            inputRef={el => {
              descInputRefs.current[idx] = el;
            }}
            onKeyDown={handleDescricaoKeyDown(idx)}
            onBlur={() => setDescAberta((atual) => (atual === idx ? null : atual))}
          />
        </CelulaCabecalho>
        {renderRotuloSelect('C', undefined, 'td', idx)}
        {renderRotuloSelect('L', undefined, 'td', idx)}
        {renderRotuloSelect('H', undefined, 'td', idx)}
        {renderRotuloSelect('pct', 'Fator de empolamento / perdas', 'td', idx)}
        {renderRotuloSelect('N', undefined, 'td', idx)}
        {renderRotuloFixo('A', 'A', 'td', idx, false)}
        {renderRotuloFixo('V', 'V', 'td', idx, false)}
        {renderRotuloFixo('Subtotal', 'subtotal', 'td', idx, false)}
        {idx === 0 ? renderCelulaTotalMedicao() : null}
      </tr>
    );
  };

  const partesSoma = somaTotalVisivel
    ? linhasEfetivas.flatMap((ln, idx) => {
        if (ln.cabecalhoSecao) return [];
        const valor = calcularQuantidadeLinha(ln, tipo);
        if (!valor) return [];
        return [{ idx, valor }];
      }).map((parte, i) => ({ ...parte, cor: i % PALETA_FORMULA.length }))
    : [];
  const corSomaPorIdx = new Map(partesSoma.map(parte => [parte.idx, parte.cor]));

  const renderRow = (ln: LinhaMedicao, idx: number) => {
    const ln0Ref = linhasEfetivas.find(l => !l.cabecalhoSecao) ?? linhasEfetivas[0];
    if (ln.cabecalhoSecao) {
      return renderLinhaCabecalhoSecao(ln, idx, ln0Ref);
    }
    const linhaVinculada = Boolean(ln.origemMemoriaKey);
    const valorA = areaExibidaLinha(ln);
    const valorV = volumeExibidoLinha(ln, tipo);
    const valorSubtotal = calcularQuantidadeLinha(ln, tipo);
    const empolVal =
      ln.empolamento ??
      ((ln as unknown as { percPerda?: number }).percPerda != null
        ? 1 + (ln as unknown as { percPerda: number }).percPerda / 100
        : 0);
    const rowCtx: FormulaRowCtx = {
      C: ln.C || 0,
      L: ln.L || 0,
      H: ln.H || 0,
      N: ln.N || 0,
      empolamento: Number(empolVal) || 0,
      A: areaExibidaLinha(ln),
      V: volumeExibidoLinha(ln, tipo),
      SUB: valorSubtotal
    };
    const linhaDados = linhasEfetivas
      .slice(0, idx + 1)
      .filter(l => !l.cabecalhoSecao).length;
    const formulaSessao = pickApi?.session ?? null;
    const destacaCelula = (campo: string, token: FormulaPickToken) => {
      if (!formulaSessao?.formula) return '';
      if (
        formulaSessao.itemKey === rowKey &&
        formulaSessao.idx === idx &&
        formulaSessao.campo === campo
      ) {
        return '';
      }
      if (formulaReferenciaCelula(formulaSessao.formula, itemRotulo, linhaDados, token)) {
        return classeCelulaFormula(
          formulaSessao.formula,
          chaveTokenExterno(itemRotulo, String(linhaDados), token)
        );
      }
      if (
        formulaSessao.itemKey === rowKey &&
        formulaSessao.idx === idx &&
        formulaUsaTokenCurto(formulaSessao.formula, token)
      ) {
        return classeCelulaFormula(formulaSessao.formula, chaveTokenLocal(token));
      }
      return '';
    };

    const segmentosDaCelula = (campoCelula: string, valor: string) => {
      if (!String(valor).trimStart().startsWith('=')) return null;
      const editandoAqui =
        formulaMode != null && formulaMode.idx === idx && formulaMode.campo === campoCelula;
      const sessaoAqui =
        formulaSessao != null &&
        formulaSessao.itemKey === rowKey &&
        formulaSessao.idx === idx &&
        formulaSessao.campo === campoCelula;
      const explicandoTotal = somaTotalVisivel && campoCelula === 'subtotal';
      if (!editandoAqui && !sessaoAqui && !explicandoTotal) return null;
      return segmentosFormulaVisivel(valor, rowCtx, resolverFormulaExterna);
    };

    const renderDim = (campo: 'C' | 'L' | 'H' | 'N') => {
      const draftKey = `${rowKey}|${idx}|${campo}`;
      const num =
        campo === 'C' ? ln.C : campo === 'L' ? ln.L : campo === 'H' ? ln.H : ln.N;
      const formatado = formatMedicaoCampo(num || 0);
      const formula = ln.formulas?.[campo];
      const onCommit = (n: number, formulaRaw: string) => {
        if (campo === 'N') updateLinhaMedicao(rowKey, idx, 'N', n, { formulaRaw });
        else updateLinhaMedicao(rowKey, idx, campo, n, { formulaRaw });
      };
      const bound = bindCalcInput(draftKey, onCommit, rowCtx);
      const highlight = destacaCelula(campo, campo);
      return (
        <td
          className={`${tdRestBody} text-center ${highlight}`}
          data-col-medicao={COLUNAS_MEDICAO.indexOf(campo)}
          onMouseDownCapture={e => {
            if (readOnly) return;
            if (onPickFormulaCell(e, idx, campo, campo)) return;
          }}
        >
          {marcasCelula(idx, campo)}
          {readOnly ? (
            <CampoFormulaBloqueado
              valor={formatado}
              formula={formula}
              className={`${inputCls} text-center`}
            />
          ) : (
          <CampoNumeroFormula
            type="text"
            inputMode="decimal"
            value={valorExibicaoCalc(draftKey, formula, formatado)}
            segmentos={segmentosDaCelula(campo, valorExibicaoCalc(draftKey, formula, formatado))}
            disabled={readOnly}
            onFocus={() => {
              if (readOnly) return;
              focarCalc(draftKey);
            }}
            onDoubleClick={() => entrarNoCalculo(draftKey, formula, formatado)}
            onChange={e => {
              if (readOnly) return;
              handleCalcChange(draftKey, e.target.value, onCommit, rowCtx);
            }}
            onKeyDown={handleCalcKeyDown}
            onBlur={() => sairCalc(draftKey, onCommit, rowCtx)}
            editando={draftKey in draftCalc}
            onSubstituir={texto => handleCalcChange(draftKey, texto, onCommit, rowCtx)}
            onCopiar={() => copiarCelula(idx, campo)}
            onColar={texto => colarCelula(idx, campo, texto)}
            onDesfazer={() => desfazerTextoRef.current()}
            onRefazer={() => refazerTextoRef.current()}
            className={`${inputCls} text-center`}
            title={
              linhaVinculada
                ? 'Vem da memória de origem. Apague para voltar ao automático.'
                : formula
                  ? `Fórmula: ${formula}`
                  : undefined
            }
            inputRef={bound.ref}
            onSelect={bound.onSelect}
            onKeyUp={bound.onKeyUp}
            onClick={bound.onClick}
            onArrastarAbaixo={ateIdx =>
              copiarFormulaParaBaixo(idx, campo, textoFonteCelula(draftKey, formula, formatado), ateIdx)
            }
          />
          )}
        </td>
      );
    };

    const renderCelulaAV = (campo: 'A' | 'V' | 'subtotal', calculado: number, title: string) => {
      const draftKey = `${rowKey}|${idx}|${campo}`;
      const persistCampo: CampoFormulaMedicao =
        campo === 'subtotal' ? 'subtotalManual' : campo === 'A' ? 'aManual' : 'vManual';
      const persistCampoLinha: keyof LinhaMedicao = persistCampo;
      const temA = ln.aManual != null && Number.isFinite(ln.aManual);
      const temV = ln.vManual != null && Number.isFinite(ln.vManual);
      const temValor = ln.valorManual != null && Number.isFinite(ln.valorManual);
      const temManual =
        campo === 'subtotal'
          ? ln.subtotalManual != null && Number.isFinite(ln.subtotalManual)
          : campo === 'A'
            ? temA || temValor
            : temV || temValor;
      const valorManualExibir =
        campo === 'subtotal'
          ? ln.subtotalManual
          : campo === 'A'
            ? temA
              ? ln.aManual
              : ln.valorManual
            : temV
              ? ln.vManual
              : ln.valorManual;
      const exibir = temManual
        ? formatMedicaoCampo(Number(valorManualExibir) || 0)
        : formatMedicaoCampo(calculado || 0);
      const formula =
        ln.formulas?.[persistCampo] ??
        (campo === 'subtotal' ? undefined : ln.formulas?.valorManual);
      const explicandoFormula =
        somaTotalVisivel &&
        campo === 'subtotal' &&
        String(formula ?? '').trimStart().startsWith('=');
      const textoCampo = explicandoFormula
        ? String(formula)
        : valorExibicaoCalc(draftKey, formula, exibir);
      const persistir = (n: number, formulaRaw: string) => {
        const raw = String(formulaRaw ?? '').trim();
        if (raw === '' || raw === '=') {
          updateLinhaMedicao(rowKey, idx, persistCampoLinha, '', { formulaRaw: '' });
          return;
        }
        updateLinhaMedicao(rowKey, idx, persistCampoLinha, n, { formulaRaw });
      };
      const bound = bindCalcInput(draftKey, persistir, rowCtx);
      const pickToken: FormulaPickToken | null =
        campo === 'A' || campo === 'V' ? campo : campo === 'subtotal' ? 'SUB' : null;
      const highlight = pickToken ? destacaCelula(campo, pickToken) : '';
      const corSoma = campo === 'subtotal' ? corSomaPorIdx.get(idx) : undefined;
      return (
        <td
          className={`${tdCalcBody} ${highlight} ${corSoma != null ? PALETA_FORMULA[corSoma]!.celula : ''}`}
          title={
            linhaVinculada
              ? 'Vem da memória de origem. Apague para voltar ao automático.'
              : formula
                ? `${title} · ${formula}`
                : title
          }
          data-col-medicao={COLUNAS_MEDICAO.indexOf(campo)}
          onMouseDownCapture={e => {
            if (readOnly) return;
            if (pickToken && onPickFormulaCell(e, idx, campo, pickToken)) return;
          }}
        >
          {marcasCelula(idx, campo)}
          {readOnly ? (
            <CampoFormulaBloqueado
              valor={exibir}
              formula={formula}
              className={`${inputCls} text-center`}
            />
          ) : (
          <CampoNumeroFormula
            type="text"
            inputMode="decimal"
            value={textoCampo}
            segmentos={segmentosDaCelula(campo, textoCampo)}
            disabled={readOnly}
            onFocus={() => {
              if (readOnly) return;
              focarCalc(draftKey);
            }}
            onDoubleClick={() => entrarNoCalculo(draftKey, formula, exibir)}
            onChange={e => {
              if (readOnly) return;
              handleCalcChange(draftKey, e.target.value, persistir, rowCtx);
            }}
            onKeyDown={handleCalcKeyDown}
            onBlur={() => sairCalc(draftKey, persistir, rowCtx)}
            editando={draftKey in draftCalc}
            onSubstituir={texto => handleCalcChange(draftKey, texto, persistir, rowCtx)}
            onCopiar={() => copiarCelula(idx, campo)}
            onColar={texto => colarCelula(idx, campo, texto)}
            onDesfazer={() => desfazerTextoRef.current()}
            onRefazer={() => refazerTextoRef.current()}
            className={`${inputCls} text-center`}
            inputRef={bound.ref}
            onSelect={bound.onSelect}
            onKeyUp={bound.onKeyUp}
            onClick={bound.onClick}
            onArrastarAbaixo={ateIdx =>
              copiarFormulaParaBaixo(idx, campo, textoFonteCelula(draftKey, formula, textoCampo), ateIdx)
            }
          />
          )}
        </td>
      );
    };

    const empolDraftKey = `${rowKey}|${idx}|empol`;
    const empolFormatado = formatMedicaoCampo(Number(empolVal) || 0);
    const empolFormula = ln.formulas?.empolamento;
    const empolOnCommit = (n: number, formulaRaw: string) =>
      updateLinhaMedicao(rowKey, idx, 'empolamento', n, { formulaRaw });
    const empolBound = bindCalcInput(empolDraftKey, empolOnCommit, rowCtx);
    const empolHighlight = destacaCelula('empol', '%');

    return (
      <tr
        key={idx}
        data-linha-medicao={idx}
        className={`transition-colors hover:[&>td]:bg-slate-50/95 dark:hover:[&>td]:bg-slate-800/35 ${gradeTableRowTrCls}`}
        onMouseDown={marcarPressaoLinha}
        onClick={e => abrirMenuCtxMedicao(e, idx)}
        onContextMenu={e => abrirMenuCtxMedicao(e, idx)}
      >
        {mesclaDetalhes.cobertas.has(idx) ? null : (
        <td
          className={`${tdItemCol.replace(' max-h-[2.75rem]', '')} relative align-middle ${CLASSE_FOCO_MESCLADA}`}
          data-col-medicao={0}
          rowSpan={mesclaDetalhes.inicios.get(idx) ?? 1}
        >
          <div className="min-h-[2.75rem] w-full">
            {/* Mesmo esquema da descrição: o texto quebrado dá a altura; o campo fica por cima e recebe cliques e teclas. */}
            <div
              aria-hidden
              className={`flex min-h-[2.75rem] items-center justify-center whitespace-normal break-words px-3 py-2.5 text-sm leading-snug sm:px-3.5 ${
                'text-center'
              } ${
                detAberta === idx ? 'text-transparent' : 'text-gray-900 dark:text-gray-100'
              }`}
            >
              {ln.detalhes || ''}
            </div>
            <MemorialCampoLocal
              committedValue={ln.detalhes || ''}
              onCommit={(raw) => updateLinhaMedicao(rowKey, idx, 'detalhes', raw)}
              disabled={readOnly}
              editando={detAberta === idx}
              onPedirEdicao={() => setDetAberta(idx)}
              ariaLabel="Detalhes da linha"
              onPaste={colarNoCampoDeTexto(idx, 0, detAberta === idx)}
              className={`${inputCls} !absolute inset-0 !px-3 sm:!px-3.5 ${
                'text-center'
              } ${detAberta === idx ? '' : '!text-transparent !opacity-0'}`}
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.preventDefault();
                  (e.currentTarget as HTMLInputElement).blur();
                }
              }}
              onBlur={() => setDetAberta((atual) => (atual === idx ? null : atual))}
            />
          </div>
        </td>
        )}
        {mesclaDescricao.cobertas.has(idx) ? null : (
        <td
          className={`${tdFirstBodyQuebra} ${mesclaDescricao.inicios.has(idx) ? CLASSE_FOCO_MESCLADA : ''}`}
          data-col-medicao={COL_DESC}
          rowSpan={mesclaDescricao.inicios.get(idx) ?? 1}
        >
          {marcasCelula(idx, 'descricao')}
          <div className={mesclaDescricao.inicios.has(idx) ? 'min-h-[2.75rem] w-full' : caixaFocoDescricaoQuebraCls}>
            {/* Texto quebrado: dá a altura da célula. O campo fica por cima e recebe cliques e teclas. */}
            <div
              aria-hidden
              className={`flex min-h-[2.75rem] items-center whitespace-normal break-words px-3 py-2.5 text-sm leading-snug sm:px-3.5 ${
                'text-left'
              } ${
                descAberta === idx ? 'text-transparent' : 'text-gray-900 dark:text-gray-100'
              }`}
            >
              {ln.descricao || ''}
            </div>
            <MemorialCampoLocal
              committedValue={ln.descricao || ''}
              onCommit={(raw) => updateLinhaMedicao(rowKey, idx, 'descricao', raw)}
              disabled={readOnly}
              editando={descAberta === idx}
              onPedirEdicao={() => setDescAberta(idx)}
              title={linhaVinculada ? 'Vem da memória de origem. Apague para voltar ao automático.' : undefined}
              className={`${inputCls} !absolute inset-0 !px-3 sm:!px-3.5 ${
                'text-left'
              } ${descAberta === idx ? '' : '!text-transparent'}`}
              inputRef={el => {
                descInputRefs.current[idx] = el;
              }}
              onKeyDown={handleDescricaoKeyDown(idx)}
              onPaste={colarNaDescricao(idx)}
              onBlur={() => setDescAberta((atual) => (atual === idx ? null : atual))}
            />
          </div>
        </td>
        )}
        {renderDim('C')}
        {renderDim('L')}
        {renderDim('H')}
        <td
          className={`${tdRestBody} text-center ${empolHighlight}`}
          data-col-medicao={COLUNAS_MEDICAO.indexOf('empol')}
          onMouseDownCapture={e => {
            if (readOnly) return;
            if (onPickFormulaCell(e, idx, 'empol', '%')) return;
          }}
        >
          {marcasCelula(idx, 'empol')}
          {readOnly ? (
            <CampoFormulaBloqueado
              valor={empolFormatado}
              formula={empolFormula}
              className={`${inputCls} text-center`}
            />
          ) : (
          <CampoNumeroFormula
            type="text"
            inputMode="decimal"
            value={valorExibicaoCalc(empolDraftKey, empolFormula, empolFormatado)}
            segmentos={segmentosDaCelula('empol', valorExibicaoCalc(empolDraftKey, empolFormula, empolFormatado))}
            disabled={readOnly}
            onFocus={() => {
              if (readOnly) return;
              focarCalc(empolDraftKey);
            }}
            onDoubleClick={() => entrarNoCalculo(empolDraftKey, empolFormula, empolFormatado)}
            onChange={e => {
              if (readOnly) return;
              handleCalcChange(empolDraftKey, e.target.value, empolOnCommit, rowCtx);
            }}
            onKeyDown={handleCalcKeyDown}
            onBlur={() => sairCalc(empolDraftKey, empolOnCommit, rowCtx)}
            editando={empolDraftKey in draftCalc}
            onSubstituir={texto => handleCalcChange(empolDraftKey, texto, empolOnCommit, rowCtx)}
            onCopiar={() => copiarCelula(idx, 'empol')}
            onColar={texto => colarCelula(idx, 'empol', texto)}
            onDesfazer={() => desfazerTextoRef.current()}
            onRefazer={() => refazerTextoRef.current()}
            className={`${inputCls} text-center`}
            title={
              linhaVinculada
                ? 'Vem da memória de origem. Apague para voltar ao automático.'
                : empolFormula
                  ? `Fórmula: ${empolFormula}`
                  : undefined
            }
            inputRef={empolBound.ref}
            onSelect={empolBound.onSelect}
            onKeyUp={empolBound.onKeyUp}
            onClick={empolBound.onClick}
            onArrastarAbaixo={ateIdx =>
              copiarFormulaParaBaixo(
                idx,
                'empol',
                textoFonteCelula(empolDraftKey, empolFormula, empolFormatado),
                ateIdx
              )
            }
          />
          )}
        </td>
        {renderDim('N')}
        {renderCelulaAV('A', valorA, 'Área (m²)')}
        {renderCelulaAV('V', valorV, 'Volume (m³)')}
        {renderCelulaAV('subtotal', valorSubtotal, 'Quantidade da linha')}
        {idx === 0 ? renderCelulaTotalMedicao() : null}
      </tr>
    );
  };

  const portalMenuCtxMedicao = menuCtxMedicao ? (
    <ActionMenuOverlay
      open
      onClose={() => setMenuCtxMedicao(null)}
      top={menuCtxMedicao.top}
      left={menuCtxMedicao.left}
      panelClassName="min-w-[12rem] py-1"
    >
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-gray-800 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/80"
        onClick={() => {
          comUndo(() => addLinhaMedicao(rowKey, menuCtxMedicao.idx));
          setMenuCtxMedicao(null);
        }}
      >
        <Plus className="h-4 w-4 shrink-0" aria-hidden />
        Adicionar linha abaixo
      </button>
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-gray-800 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/80"
        onClick={() => {
          setVariasLinhas({ idx: menuCtxMedicao.idx, texto: '' });
          setMenuCtxMedicao(null);
        }}
      >
        <Plus className="h-4 w-4 shrink-0" aria-hidden />
        Adicionar várias linhas abaixo…
      </button>
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-gray-800 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/80"
        onClick={() => {
          comUndo(() => addLinhaCabecalhoSecaoMedicao(rowKey, menuCtxMedicao.idx));
          setMenuCtxMedicao(null);
        }}
      >
        <Plus className="h-4 w-4 shrink-0" aria-hidden />
        Adicionar linha de cabeçalho abaixo
      </button>
      {mesclaPossivel && menuCtxMedicao.idx >= mesclaPossivel.idxIni && menuCtxMedicao.idx <= mesclaPossivel.idxFim ? (
        <button
          type="button"
          role="menuitem"
          className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-gray-800 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/80"
          onClick={() => {
            mesclarCelulasSelecao();
            setMenuCtxMedicao(null);
          }}
        >
          <Merge className="h-4 w-4 shrink-0" aria-hidden />
          Mesclar células
        </button>
      ) : null}
      {(() => {
        const col = menuCtxMedicao.col;
        const idxM = menuCtxMedicao.idx;
        const campo = col === 0 ? 'mesclaDetalhes' : col === COL_DESC ? 'mesclaDescricao' : null;
        if (!campo) return null;
        const mapa = col === 0 ? mesclaDetalhes : mesclaDescricao;
        let inicio = mapa.inicios.has(idxM) ? idxM : -1;
        if (inicio < 0 && mapa.cobertas.has(idxM)) {
          for (const k of mapa.inicios.keys()) {
            if (k < idxM && k + (mapa.inicios.get(k) ?? 0) > idxM) inicio = k;
          }
        }
        if (inicio < 0) return null;
        return (
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-gray-800 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/80"
            onClick={() => {
              comUndo(() => definirMesclagemMedicao(rowKey, campo, inicio, 1));
              setMenuCtxMedicao(null);
            }}
          >
            <Merge className="h-4 w-4 shrink-0" aria-hidden />
            Desfazer mesclagem
          </button>
        );
      })()}
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 border-t border-gray-200 px-3 py-2.5 text-left text-sm text-red-700 hover:bg-red-50 dark:border-gray-700 dark:text-red-400 dark:hover:bg-red-950/40"
        onClick={() => {
          comUndo(() => removeLinhaMedicao(rowKey, menuCtxMedicao.idx));
          setMenuCtxMedicao(null);
        }}
      >
        <Trash2 className="h-4 w-4 shrink-0" aria-hidden />
        Excluir linha
      </button>
    </ActionMenuOverlay>
  ) : null;

  const totalCelulaRef = useRef<HTMLTableCellElement | null>(null);

  /** Total da memória: célula única mesclada na coluna à direita do subtotal, cobrindo todas as linhas. */
  const renderCelulaTotalMedicao = () => {
    const linhas = (linhasEfetivas ?? []).filter(ln => !ln.cabecalhoSecao);
    const totalSub = linhas.reduce((s, ln) => s + calcularQuantidadeLinha(ln, tipo), 0);
    const marcaSub = (() => {
      const formula = pickApi?.session?.formula;
      if (!formula || !formulaReferenciaCelula(formula, itemRotulo, 'T', 'SUB')) return '';
      return classeCelulaFormula(formula, chaveTokenExterno(itemRotulo, 'T', 'SUB'));
    })();
    const podeEscolherSub = Boolean(pickApi?.session) && !marcaSub;
    const corItemClasse = estiloTitulo ? '' : '!bg-red-600 !text-white dark:!bg-red-950/90';
    const textoSoma = partesSoma.length
      ? `=${partesSoma.map(parte => formatMedicaoCentavos(parte.valor)).join('+')}`
      : '';
    let cursorSoma = 1;
    const segmentosSoma: SegmentoFormulaVisivel[] = textoSoma
      ? [
          {
            texto: '=',
            classe: 'text-gray-900 dark:text-gray-100',
            iniFormula: 0,
            fimFormula: 1,
          },
          ...partesSoma.flatMap((parte, i) => {
            const pedacos: SegmentoFormulaVisivel[] = [];
            if (i > 0) {
              pedacos.push({
                texto: '+',
                classe: 'text-gray-900 dark:text-gray-100',
                iniFormula: cursorSoma,
                fimFormula: cursorSoma + 1,
              });
              cursorSoma += 1;
            }
            const numero = formatMedicaoCentavos(parte.valor);
            pedacos.push({
              texto: numero,
              classe: PALETA_FORMULA[parte.cor]!.texto,
              iniFormula: cursorSoma,
              fimFormula: cursorSoma + numero.length,
            });
            cursorSoma += numero.length;
            return pedacos;
          }),
        ]
      : [];
    return (
        <td
          ref={totalCelulaRef}
          rowSpan={Math.max(1, linhasEfetivas.length)}
          className={`${tdCalc} !h-auto !max-h-none align-middle relative !border-b-0 !border-l border-gray-200 outline-none dark:border-gray-600 ${
            marcaSub || corItemClasse
          } ${podeEscolherSub || !readOnly ? 'cursor-pointer' : ''} ${
            somaTotalVisivel ? 'ring-2 ring-inset ring-red-950 dark:ring-red-400' : ''
          }`}
          style={marcaSub ? undefined : estiloTitulo}
          title="Duplo clique para ver os subtotais que entram nesta soma"
          onClick={e => e.stopPropagation()}
          onContextMenu={e => e.stopPropagation()}
          onMouseDownCapture={e => {
            if (readOnly) return;
            onPickFormulaCell(e, 'T', 'subtotal', 'SUB');
          }}
          onDoubleClick={e => {
            e.preventDefault();
            e.stopPropagation();
            if (pickApiRef.current?.session) return;
            setSomaTotalVisivel(v => !v);
          }}
        >
          {formatMedicaoCentavos(totalSub)}
          {somaTotalVisivel && totalCelulaRef.current && textoSoma ? (
            <DicaFormulaCompleta
              ancora={totalCelulaRef.current}
              segmentos={segmentosSoma}
              texto={textoSoma}
            />
          ) : null}
        </td>
    );
  };

  /** Evita borda “dupla” grossa: o contêiner já tem borda; última linha/coluna não repetem border-b/border-r. */
  const gradeTabelaMemorialBordaCls = embedded
    ? // Sem border-b na última linha: o próximo painel embedded já traz border-t (senão a separação fica grossa).
      '[&_tbody_tr:last-child_td]:!border-b-0 [&_td:last-child]:!border-r-0 [&_thead_th:last-child]:!border-r-0'
    : '[&_tbody_tr:last-child_td]:!border-b-0 [&_td:last-child]:!border-r-0 [&_thead_th:last-child]:!border-r-0 [&_thead_tr:first-child>th:first-child]:rounded-tl-[calc(0.5rem-1px)] [&_thead_tr:first-child>th:last-child]:rounded-tr-[calc(0.5rem-1px)]';

  const tabelaEnvoltorio = (children: React.ReactNode) => (
    <div
      ref={tabelaWrapRef}
      onMouseDown={iniciarSelecaoFaixa}
      className={
        embedded
          ? 'orc-memoria-tabela overflow-hidden bg-white dark:bg-gray-900'
          : 'overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900'
      }
    >
      <div ref={tabelaScrollRef} className="relative overflow-x-auto">
      <table
        className={`w-full min-w-[60rem] table-fixed border-separate border-spacing-0 text-sm ${gradeTableCls} ${gradeTabelaMemorialBordaCls}`}
      >
        <colgroup>
          <col style={{ width: `${COLS_MEDIC_PCT.item}%` }} />
          <col style={{ width: `${COLS_MEDIC_PCT.desc}%` }} />
          {Array.from({ length: 9 }, (_, i) => (
            <col key={i} style={{ width: `${COLS_MEDIC_PCT.med}%` }} />
          ))}
        </colgroup>
        {children}
      </table>
      {extrasVisiveis.map((f, i) => (
        <ContornoFaixa key={`extra-${i}-${f.idxIni}-${f.idxFim}-${f.colIni}-${f.colFim}`} faixa={f} tipo="selecao" raizRef={tabelaScrollRef} />
      ))}
      {selecaoVisivel ? (
        <ContornoFaixa faixa={selecaoVisivel} tipo="selecao" raizRef={tabelaScrollRef} />
      ) : null}
      {copiaVisivel ? (
        <ContornoFaixa faixa={copiaVisivel} tipo="copia" raizRef={tabelaScrollRef} />
      ) : null}
      </div>
    </div>
  );


  const painelShell = (body: React.ReactNode) => (
    <GestoEdicaoMemorialCtx.Provider value={gestoEdicao}>
    <>
      <div
        className={`space-y-3${readOnly ? ' pointer-events-none select-none' : ''}`}
        aria-disabled={readOnly || undefined}
        data-memorial-locked={readOnly ? 'true' : undefined}
      >
        {body}
      </div>
      {readOnly ? null : portalMenuCtxMedicao}
      {readOnly || !variasLinhas ? null : (() => {
        const qtd = Math.floor(Number(variasLinhas.texto));
        const valida = Number.isFinite(qtd) && qtd >= 1 && qtd <= 200;
        const confirmar = () => {
          if (!valida) return;
          comUndo(() => inserirLinhasMedicao(rowKey, variasLinhas.idx, qtd));
          setVariasLinhas(null);
        };
        return (
          <Modal
            isOpen
            onClose={() => setVariasLinhas(null)}
            title="Adicionar várias linhas"
            size="sm"
            footer={
              <div className="flex items-center justify-end gap-2">
                <Button variant="outline" onClick={() => setVariasLinhas(null)}>
                  Cancelar
                </Button>
                <Button variant="error" onClick={confirmar} disabled={!valida}>
                  {valida ? `Adicionar ${qtd} ${qtd === 1 ? 'linha' : 'linhas'}` : 'Adicionar'}
                </Button>
              </div>
            }
          >
            <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
              Quantas linhas?
            </label>
            <input
              autoFocus
              type="text"
              inputMode="numeric"
              value={variasLinhas.texto}
              placeholder="Ex.: 30"
              onChange={(e) => setVariasLinhas((v) => (v ? { ...v, texto: e.target.value.replace(/\D/g, '').slice(0, 3) } : v))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') confirmar();
              }}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-50"
            />
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              As linhas vazias entram logo abaixo da linha em que você clicou. De 1 a 200.
            </p>
          </Modal>
        );
      })()}
      {mesclaPossivel && !readOnly ? (
        <BotaoMesclarSelecao raiz={tabelaWrapRef.current} faixa={mesclaPossivel} onMesclar={mesclarCelulasSelecao} />
      ) : null}
      {modalMemoriasAberto && onMemoriasIncluidasChange ? (
        <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={() => setModalMemoriasAberto(false)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`incluir-memoria-${rowKey}`}
            className="relative mx-4 w-full max-w-lg rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800"
          >
            <h3
              id={`incluir-memoria-${rowKey}`}
              className="text-lg font-semibold text-gray-900 dark:text-gray-100"
            >
              Incluir memória de cálculo
            </h3>
            <div className="mt-4">
              <MultiSelectSearchDropdown
                listMaxHeight={280}
                placeholder="Selecione as memórias"
                searchPlaceholder="Buscar composição..."
                emptyOptionsMessage="Nenhuma outra memória neste orçamento."
                options={memoriasDisponiveis.map((m) => ({
                  value: m.key,
                  label: `${m.rotulo} - ${m.descricao || 'Sem descrição'}`.toUpperCase(),
                  description: m.unidade?.toUpperCase(),
                  searchText: `${m.rotulo} ${m.descricao} ${m.unidade ?? ''}`,
                }))}
                selected={linhasEfetivas
                  .map((ln) => ln.origemMemoriaKey)
                  .filter((k): k is string => Boolean(k))}
                onChange={onMemoriasIncluidasChange}
              />
              {(() => {
                const chaves = linhasEfetivas
                  .map((ln) => ln.origemMemoriaKey)
                  .filter((k): k is string => Boolean(k));
                const incluidas = chaves
                  .map((k) => memoriasDisponiveis.find((m) => m.key === k))
                  .filter((m): m is NonNullable<typeof m> => Boolean(m));
                if (incluidas.length === 0) return null;
                return (
                  <ul className="mt-3 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {incluidas.map((m) => (
                      <li
                        key={m.key}
                        className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-900/40"
                      >
                        <span className="min-w-0 flex-1 text-xs font-semibold uppercase text-gray-800 dark:text-gray-100">
                          {m.rotulo} - {m.descricao || 'Sem descrição'}
                          {m.unidade ? (
                            <span className="ml-1.5 font-normal text-gray-500 dark:text-gray-400">({m.unidade})</span>
                          ) : null}
                        </span>
                        <button
                          type="button"
                          onClick={() => onMemoriasIncluidasChange(chaves.filter((k) => k !== m.key))}
                          aria-label="Remover memória"
                          title="Remover"
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </div>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setModalMemoriasAberto(false)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700"
              >
                Fechar
              </button>
            </div>
          </div>
        </AppModalOverlay>
      ) : null}
    </>
    </GestoEdicaoMemorialCtx.Provider>
  );

  if (!linhasEfetivas?.length) {
    const colEmpty = contarColunasGrade();
    return painelShell(
      tabelaEnvoltorio(
        <>
          <thead>
            {renderCabecalhoServico(colEmpty)}
          </thead>
          <tbody>
            <tr className={gradeTableRowTrCls}>
              <td
                colSpan={colEmpty + 1}
                className="border-b border-gray-200 bg-slate-50/40 px-6 py-10 text-center dark:border-gray-600 dark:bg-gray-900/40"
              >
                <p className="mx-auto max-w-md text-sm leading-relaxed text-gray-600 dark:text-gray-400">
                  Nenhuma linha de medição. Inicie o cadastro das medidas conforme o tipo de serviço.
                </p>
                {!readOnly ? (
                  <button
                    type="button"
                    onClick={() => comUndo(() => addLinhaMedicao(rowKey))}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-red-700"
                  >
                    <Plus className="h-4 w-4" />
                    Iniciar medições
                  </button>
                ) : null}
              </td>
            </tr>
          </tbody>
        </>
      )
    );
  }

  const lnHeaderRef = linhasEfetivas.find(l => !l.cabecalhoSecao) ?? linhasEfetivas[0];
  const colCount = contarColunasGrade();
  return painelShell(
    tabelaEnvoltorio(
      <>
        <thead>
          {renderCabecalhoServico(colCount)}
          {renderHeaderRow(lnHeaderRef)}
        </thead>
        <tbody>
          {linhasEfetivas.map((ln, idx) => renderRow(ln, idx))}
        </tbody>
      </>
    )
  );
}, propsDoItemIguais);
