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
