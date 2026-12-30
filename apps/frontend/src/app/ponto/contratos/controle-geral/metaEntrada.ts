/**
 * "Meta de entrada": quanto o recebido precisa crescer, com os gastos atuais, para o lucro
 * líquido (recebido − gastos) chegar a cada meta. A margem é sobre o recebido:
 * recebido necessário = gastos ÷ (1 − margem). Usado pelo modal do contrato e pelo PDF.
 */

export type MetaLucro = {
  rotulo: string;
  margem: number;
  /** Classes Tailwind (modal). */
  barra: string;
  valor: string;
  /** Cor no PDF. */
  rgb: [number, number, number];
};

export const METAS_LUCRO: MetaLucro[] = [
  {
    rotulo: 'Zerar o prejuízo',
    margem: 0,
    barra: 'bg-rose-500',
    valor: 'text-rose-600 dark:text-rose-400',
    rgb: [225, 29, 72]
  },
  {
    rotulo: 'Lucro de 5%',
    margem: 0.05,
    barra: 'bg-amber-500',
    valor: 'text-amber-600 dark:text-amber-400',
    rgb: [217, 119, 6]
  },
  {
    rotulo: 'Lucro de 10%',
    margem: 0.1,
    barra: 'bg-sky-500',
    valor: 'text-sky-600 dark:text-sky-400',
    rgb: [2, 132, 199]
  },
  {
    rotulo: 'Lucro de 15%',
    margem: 0.15,
    barra: 'bg-violet-500',
    valor: 'text-violet-600 dark:text-violet-400',
    rgb: [124, 58, 237]
  }
];

export type ResultadoMeta = {
  meta: MetaLucro;
  /** Recebido que leva o lucro à meta. */
  necessario: number;
  atingida: boolean;
  /** Sem recebimentos: não há base para o percentual. */
  semBase: boolean;
  /** Aumento necessário em % (0 quando atingida ou sem base). */
  aumentoPct: number;
};

export function calcularMetasEntrada(totalGastos: number, totalRecebido: number): ResultadoMeta[] {
  const gastos = Math.abs(totalGastos);
  const recebido = totalRecebido;
  return METAS_LUCRO.map((meta) => {
    const necessario = gastos / (1 - meta.margem);
    const atingida = gastos <= 0 || recebido >= necessario;
    const semBase = !atingida && recebido <= 0;
    const aumentoPct = atingida || semBase ? 0 : (necessario / recebido - 1) * 100;
    return { meta, necessario, atingida, semBase, aumentoPct };
  });
}

export function formatarPctMeta(r: ResultadoMeta): string {
  if (r.semBase) return '—';
  const v = r.aumentoPct.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return r.atingida ? `${v}%` : `+${v}%`;
}

/**
 * "Meta de custo": quanto o gasto precisa baixar, com o recebido atual, para o lucro chegar a
 * cada meta. Gasto máximo = recebido × (1 − margem).
 */
export type ResultadoMetaCusto = {
  meta: MetaLucro;
  /** Gasto máximo que leva o lucro à meta. */
  gastoMaximo: number;
  atingida: boolean;
  /** Sem recebimentos: cortar gasto não alcança a meta. */
  semBase: boolean;
  /** Redução necessária em % do gasto atual (0 quando atingida ou sem base). */
  reducaoPct: number;
};

export function calcularMetasCusto(totalGastos: number, totalRecebido: number): ResultadoMetaCusto[] {
  const gastos = Math.abs(totalGastos);
  const recebido = totalRecebido;
  return METAS_LUCRO.map((meta) => {
    const gastoMaximo = Math.max(0, recebido * (1 - meta.margem));
    const atingida = gastos <= 0 || gastos <= gastoMaximo;
    const semBase = !atingida && recebido <= 0;
    const reducaoPct = atingida || semBase ? 0 : (1 - gastoMaximo / gastos) * 100;
    return { meta, gastoMaximo, atingida, semBase, reducaoPct };
  });
}

export function formatarPctMetaCusto(r: ResultadoMetaCusto): string {
  if (r.semBase) return '—';
  const v = r.reducaoPct.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return r.atingida ? `${v}%` : `−${v}%`;
}

/**
 * Meio a meio: o mesmo valor em R$ entra a mais no recebido e sai do gasto.
 * (1 − m)(R + v) = G − v  →  v = (G − (1 − m)R) ÷ (2 − m).
 * Null quando a meta já foi atingida ou não há recebido (sem base para o %).
 */
export type MeioAMeio = { valor: number; recebidoPct: number | null; gastoPct: number };

export function calcularMeioAMeio(totalGastos: number, totalRecebido: number, meta: MetaLucro): MeioAMeio | null {
  const gastos = Math.abs(totalGastos);
  const recebido = totalRecebido;
  const valor = (gastos - (1 - meta.margem) * recebido) / (2 - meta.margem);
  if (gastos <= 0 || recebido <= 0 || valor <= 0) return null;
  return {
    valor,
    recebidoPct: recebido > 0 ? (valor / recebido) * 100 : null,
    gastoPct: (valor / gastos) * 100
  };
}

const pct2 = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Ex.: "receb. +35,25% · gasto −20,67%". */
export function formatarMeioAMeio(mm: MeioAMeio): string {
  const rec = mm.recebidoPct == null ? '—' : `+${pct2(mm.recebidoPct)}%`;
  return `receb. ${rec} · gasto −${pct2(mm.gastoPct)}%`;
}
