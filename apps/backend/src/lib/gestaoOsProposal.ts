import type { GestaoOsProposalInvite, GestaoOsProposalRequest } from '@prisma/client';
import { createError } from '../middleware/errorHandler';

/**
 * Pedido de proposta à rede credenciada e comparação das respostas (POC 1.5, req 14, 15 e 17).
 * Os itens do pedido são uma cópia do orçamento no momento do envio, sem os preços internos.
 */

export type ProposalItem = {
  position: number;
  kind: string;
  description: string;
  unit: string;
  quantity: number;
  referenceCode: string | null;
};
export type AnsweredItem = ProposalItem & { unitPrice: number; total: number };
export type ProposalAttachment = { url: string; name: string; mimeType: string | null };

export const proposalCode = (n: number) => `COT-${String(n).padStart(4, '0')}`;

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Prazo que vale para a empresa: o do pedido ou o novo prazo de uma reabertura. */
export const inviteDueAt = (request: Pick<GestaoOsProposalRequest, 'dueAt'>, invite: Pick<GestaoOsProposalInvite, 'reopenDueAt'>) =>
  invite.reopenDueAt ?? request.dueAt;

/** Motivo pelo qual a empresa não pode responder agora (null = pode). */
export function answerBlocker(request: GestaoOsProposalRequest, invite: GestaoOsProposalInvite, now = new Date()): string | null {
  if (request.status === 'CANCELLED') return 'Este pedido de proposta foi cancelado';
  if (invite.status === 'ANSWERED') return 'A proposta já foi enviada. Só a gerenciadora pode reabrir';
  if (invite.status === 'DECLINED') return 'Você declinou este pedido. Só a gerenciadora pode reabrir';
  if (inviteDueAt(request, invite).getTime() < now.getTime()) return 'O prazo para responder terminou';
  return null;
}

/** Data (AAAA-MM-DD) como fim do dia em Brasília; recusa data passada. */
export function parseDueDate(value: unknown): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) throw createError('Informe o prazo para responder', 400);
  const due = new Date(`${value.slice(0, 10)}T23:59:00-03:00`);
  if (Number.isNaN(due.getTime())) throw createError('Prazo inválido', 400);
  if (due.getTime() < Date.now()) throw createError('O prazo para responder não pode estar no passado', 400);
  return due;
}

export function parseAttachments(value: unknown): ProposalAttachment[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((a: any) => a && typeof a.url === 'string' && a.url && typeof a.name === 'string')
    .slice(0, 10)
    .map((a: any) => ({ url: a.url, name: a.name.slice(0, 200), mimeType: typeof a.mimeType === 'string' ? a.mimeType : null }));
}

/** Preços informados pela empresa, item a item; o total é calculado aqui. */
export function buildAnsweredItems(requested: ProposalItem[], prices: unknown): { items: AnsweredItem[]; total: number } {
  const byPosition = new Map<number, number>();
  if (Array.isArray(prices)) {
    for (const p of prices as any[]) byPosition.set(Number(p?.position), Number(p?.unitPrice));
  }
  const items = requested.map((item) => {
    const unitPrice = byPosition.get(item.position);
    if (unitPrice === undefined || !Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 1e9) {
      throw createError(`Informe o preço unitário do item ${item.position}`, 400);
    }
    const price = Math.round(unitPrice * 10000) / 10000;
    return { ...item, unitPrice: price, total: round2(price * item.quantity) };
  });
  return { items, total: round2(items.reduce((s, i) => s + i.total, 0)) };
}

export function serializeInvite(request: GestaoOsProposalRequest, i: GestaoOsProposalInvite) {
  return {
    id: i.id,
    providerId: i.providerId,
    providerName: i.providerName,
    providerDocument: i.providerDocument,
    status: i.status,
    sentAt: i.sentAt,
    viewedAt: i.viewedAt,
    viewedByName: i.viewedByName,
    answeredAt: i.answeredAt,
    answeredByName: i.answeredByName,
    dueAt: inviteDueAt(request, i),
    reopened: !!i.reopenDueAt,
    items: (i.items as AnsweredItem[] | null) ?? null,
    total: i.total === null ? null : Number(i.total),
    executionDays: i.executionDays,
    validityDays: i.validityDays,
    notes: i.notes,
    declineReason: i.declineReason,
    attachments: (i.attachments as ProposalAttachment[] | null) ?? [],
    previousAnswers: Array.isArray(i.history) ? i.history.length : 0,
  };
}

export function serializeRequest(r: GestaoOsProposalRequest) {
  return {
    id: r.id,
    code: proposalCode(r.number),
    workOrderId: r.workOrderId,
    workOrderNumber: r.workOrderNumber,
    budgetNumber: r.budgetNumber,
    object: r.object,
    location: r.location,
    instructions: r.instructions,
    dueAt: r.dueAt,
    items: r.items as ProposalItem[],
    status: r.status,
    createdByName: r.createdByName,
    createdAt: r.createdAt,
    cancelledByName: r.cancelledByName,
    cancelledAt: r.cancelledAt,
    cancelReason: r.cancelReason,
  };
}

/**
 * Comparação e classificação (req 17): menor preço global entre as propostas enviadas
 * (empate divide a posição) e, em cada item, o menor preço unitário.
 */
export function compareProposals(request: GestaoOsProposalRequest, invites: GestaoOsProposalInvite[]) {
  const answered = invites
    .filter((i) => i.status === 'ANSWERED' && i.total !== null)
    .map((i) => ({ invite: i, total: Number(i.total), items: (i.items as AnsweredItem[] | null) ?? [] }))
    .sort((a, b) => a.total - b.total || (a.invite.answeredAt?.getTime() ?? 0) - (b.invite.answeredAt?.getTime() ?? 0));
  const best = answered[0]?.total ?? null;
  const ranking = answered.map((a) => ({
    inviteId: a.invite.id,
    providerName: a.invite.providerName,
    total: a.total,
    position: answered.findIndex((x) => x.total === a.total) + 1,
    differenceToBest: best === null ? 0 : round2(a.total - best),
    differencePercent: best ? round2(((a.total - best) / best) * 100) : 0,
  }));
  const rows = (request.items as ProposalItem[]).map((item) => {
    const prices = answered.map((a) => {
      const found = a.items.find((x) => x.position === item.position);
      return { inviteId: a.invite.id, unitPrice: found?.unitPrice ?? null, total: found?.total ?? null };
    });
    const values = prices.map((p) => p.unitPrice).filter((v): v is number => v !== null);
    return { ...item, prices, lowestUnitPrice: values.length ? Math.min(...values) : null };
  });
  return { criterion: 'Menor preço global', answeredCount: answered.length, ranking, rows };
}
