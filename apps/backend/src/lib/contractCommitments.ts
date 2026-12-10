import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { createError } from '../middleware/errorHandler';

/**
 * Empenhos do contrato (POC 2.1, req 09) e controle preventivo de saldo (req 10).
 * Saldo do empenho = valor original + reforços − anulações − consumos.
 */

export type ContractStatus = 'VIGENTE' | 'SUSPENSO' | 'ENCERRADO';
export const CONTRACT_STATUS_LABEL: Record<ContractStatus, string> = {
  VIGENTE: 'Vigente',
  SUSPENSO: 'Suspenso',
  ENCERRADO: 'Encerrado'
};
export type MovementKind = 'REFORCO' | 'ANULACAO' | 'CONSUMO';
export const MOVEMENT_LABEL: Record<MovementKind, string> = {
  REFORCO: 'Reforço',
  ANULACAO: 'Anulação',
  CONSUMO: 'Consumo'
};

export type ContractStatusLogEntry = {
  at: string;
  byId: string;
  byName?: string;
  from: ContractStatus;
  to: ContractStatus;
  reason: string;
};

type Tx = Prisma.TransactionClient | typeof prisma;

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const num = (v: unknown) => Number(v ?? 0) || 0;
export const fmtMoney = (n: number) =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function normalizeContractStatus(value: unknown): ContractStatus {
  const s = String(value ?? '').toUpperCase();
  return s === 'SUSPENSO' || s === 'ENCERRADO' ? s : 'VIGENTE';
}

/** Hoje (data civil de Brasília) em YYYY-MM-DD. */
export function todayBrasilia(): string {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Vigência vencida: a data de fim já passou (independe da situação marcada). */
export function isTermExpired(endDate: Date | string | null | undefined): boolean {
  if (!endDate) return false;
  const end = new Date(endDate).toISOString().slice(0, 10);
  return end < todayBrasilia();
}

/** Valor do contrato com aditivos (mesma conta do Resumo do contrato). */
export async function contractTotalValue(tx: Tx, contractId: string): Promise<number> {
  const contract = await tx.contract.findUnique({
    where: { id: contractId },
    select: { valuePlusAddenda: true }
  });
  if (!contract) throw createError('Contrato não encontrado', 404);
  const addenda = await tx.contractAddendum.findMany({ where: { contractId }, select: { amount: true } });
  return round2(num(contract.valuePlusAddenda) + addenda.reduce((a, x) => a + num(x.amount), 0));
}

export type CommitmentBalance = {
  original: number;
  reinforced: number;
  annulled: number;
  current: number;
  used: number;
  balance: number;
};

export function computeBalance(
  originalValue: unknown,
  movements: Array<{ kind: string; amount: unknown }>
): CommitmentBalance {
  let reinforced = 0;
  let annulled = 0;
  let used = 0;
  for (const m of movements) {
    const v = num(m.amount);
    if (m.kind === 'REFORCO') reinforced += v;
    else if (m.kind === 'ANULACAO') annulled += v;
    else if (m.kind === 'CONSUMO') used += v;
  }
  const original = num(originalValue);
  const current = round2(original + reinforced - annulled);
  return {
    original: round2(original),
    reinforced: round2(reinforced),
    annulled: round2(annulled),
    current,
    used: round2(used),
    balance: round2(current - used)
  };
}

/** O contrato precisa estar vigente (situação e data) para receber empenho ou consumir saldo. */
export function assertContractOperational(
  contract: { number: string; status: string | null; endDate: Date },
  action: string
) {
  const status = normalizeContractStatus(contract.status);
  if (status !== 'VIGENTE') {
    throw createError(
      `O contrato ${contract.number} está ${CONTRACT_STATUS_LABEL[status].toLowerCase()}: não é possível ${action}`,
      400
    );
  }
  if (isTermExpired(contract.endDate)) {
    throw createError(
      `A vigência do contrato ${contract.number} terminou em ${new Date(contract.endDate).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}: não é possível ${action}`,
      400
    );
  }
}

/**
 * Consome saldo do empenho dentro de uma transação (req 10): trava a linha do empenho,
 * confere situação/vigência do contrato e bloqueia se o valor passar do saldo disponível.
 */
export async function consumeCommitmentInTx(
  tx: Prisma.TransactionClient,
  input: {
    commitmentId: string;
    amount: number;
    reason: string;
    sourceType: string;
    sourceId: string;
    sourceLabel: string;
    workOrderId?: string | null;
    byId: string;
    byName?: string | null;
  }
) {
  await tx.$queryRaw`SELECT "id" FROM "contract_commitments" WHERE "id" = ${input.commitmentId} FOR UPDATE`;
  const commitment = await tx.contractCommitment.findUnique({
    where: { id: input.commitmentId },
    include: { movements: { select: { kind: true, amount: true } } }
  });
  if (!commitment) throw createError('Empenho não encontrado', 404);
  const contract = await tx.contract.findUnique({
    where: { id: commitment.contractId },
    select: { number: true, status: true, endDate: true }
  });
  if (!contract) throw createError('Contrato do empenho não encontrado', 404);
  assertContractOperational(contract, 'usar o empenho');
  const bal = computeBalance(commitment.originalValue, commitment.movements);
  const amount = round2(input.amount);
  if (amount <= 0) throw createError('Valor inválido para consumo do empenho', 400);
  if (amount > bal.balance) {
    throw createError(
      `Saldo insuficiente no empenho ${commitment.number}: disponível ${fmtMoney(bal.balance)}, operação de ${fmtMoney(amount)} (faltam ${fmtMoney(round2(amount - bal.balance))}). Peça reforço do empenho ou use outro empenho.`,
      400
    );
  }
  await tx.contractCommitmentMovement.create({
    data: {
      commitmentId: commitment.id,
      kind: 'CONSUMO',
      amount: new Prisma.Decimal(amount),
      reason: input.reason.slice(0, 500),
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      sourceLabel: input.sourceLabel.slice(0, 200),
      workOrderId: input.workOrderId ?? null,
      byId: input.byId,
      byName: input.byName ?? null
    }
  });
  return { number: commitment.number, balanceAfter: round2(bal.balance - amount) };
}
