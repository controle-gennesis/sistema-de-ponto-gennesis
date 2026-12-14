import { Router, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import {
  assertCanViewWorkOrder,
  isGestaoOsManager,
  isWorkOrderFieldExecutor,
  resolveGestaoOsAccessAllowPersonal,
} from '../lib/gestaoOsAccess';
import { loadUserScopeBuildingIds, OUT_OF_SCOPE_MESSAGE, scopeAllowsWorkOrder } from '../lib/gestaoOsScope';
import { workOrderLocation } from '../lib/gestaoOsAuthorization';
import { compareProposals, parseDueDate, serializeInvite, serializeRequest } from '../lib/gestaoOsProposal';
import { gestaoOsBudgetService } from '../services/GestaoOsBudgetService';

/**
 * Propostas da rede credenciada, lado da gerenciadora (POC 1.5). Montado em /gestao-os/propostas.
 * Pede quem elabora o orçamento (gestor, responsável ou equipe da OS); quem valida ou aprova
 * orçamento também consulta a comparação. O solicitante não vê preços.
 */
const router = Router();

const CLOSED_STATUS = ['CLOSED', 'CANCELLED'];

async function loadContext(req: AuthRequest, workOrderId: string) {
  if (!req.user) throw createError('Usuário não autenticado', 401);
  const access = await resolveGestaoOsAccessAllowPersonal({ userId: req.user.id, isAdmin: !!req.user.isAdmin });
  const wo = await prisma.gestaoOsWorkOrder.findUnique({
    where: { id: workOrderId },
    select: {
      id: true,
      displayNumber: true,
      osNumber: true,
      status: true,
      description: true,
      category: true,
      locationLabel: true,
      building: { select: { name: true } },
      sector: { select: { name: true } },
      place: { select: { name: true } },
      buildingId: true,
      requesterId: true,
      assigneeId: true,
      teamUserIds: true,
    },
  });
  if (!wo) throw createError('OS não encontrada', 404);
  if (!access.isAdmin) {
    const scope = await loadUserScopeBuildingIds(req.user.id);
    if (!scopeAllowsWorkOrder(scope, req.user.id, wo)) throw createError(OUT_OF_SCOPE_MESSAGE, 403);
  }
  const canRequest = isGestaoOsManager(access) || isWorkOrderFieldExecutor(req.user.id, wo);
  if (!canRequest) {
    const rights = await gestaoOsBudgetService.rights(access);
    if (!(rights.canValidate || rights.canApprove)) {
      if (!access.canViewAll) throw createError('Você não tem acesso às propostas desta OS', 403);
      assertCanViewWorkOrder(access, wo);
    }
  }
  return { access, wo, canRequest };
}

async function actorName(userId: string) {
  return (await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? null;
}

/** Orçamento vivo mais recente da OS, com os itens (referência da cotação). */
async function referenceBudget(workOrderId: string) {
  return prisma.gestaoOsBudget.findFirst({
    where: { workOrderId, status: { notIn: ['REJECTED', 'CANCELLED'] } },
    orderBy: { number: 'desc' },
    include: { items: { orderBy: { position: 'asc' } } },
  });
}

async function activeProviders() {
  const rows = await prisma.gestaoOsProvider.findMany({
    where: { status: 'ACTIVE' },
    select: { id: true, name: true, tradeName: true, document: true, specialtyIds: true },
    orderBy: { name: 'asc' },
  });
  const ids = [...new Set(rows.flatMap((r) => (Array.isArray(r.specialtyIds) ? r.specialtyIds.map(String) : [])))];
  const categories = ids.length
    ? await prisma.gestaoOsServiceCategory.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
    : [];
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const logins = new Set(
    (
      await prisma.gestaoOsUserAgent.findMany({
        where: { agentType: 'CREDENCIADA', isActive: true },
        select: { providerId: true },
      })
    ).map((a) => a.providerId)
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.tradeName || r.name,
    document: r.document,
    specialties: (Array.isArray(r.specialtyIds) ? r.specialtyIds.map(String) : [])
      .map((id) => names.get(id))
      .filter((n): n is string => !!n),
    hasLogin: logins.has(r.id),
  }));
}

/** Empresas escolhidas para receber o pedido: todas precisam estar ativas. */
async function loadInvitees(providerIds: unknown) {
  const ids = Array.isArray(providerIds) ? [...new Set(providerIds.map(String))] : [];
  if (!ids.length) throw createError('Escolha ao menos uma empresa', 400);
  if (ids.length > 30) throw createError('Escolha no máximo 30 empresas', 400);
  const rows = await prisma.gestaoOsProvider.findMany({
    where: { id: { in: ids }, status: 'ACTIVE' },
    select: { id: true, name: true, tradeName: true, document: true },
  });
  if (rows.length !== ids.length) throw createError('Só empresas ativas na Rede Credenciada podem receber o pedido', 400);
  return rows.map((p) => ({ providerId: p.id, providerName: p.tradeName || p.name, providerDocument: p.document }));
}

router.get('/os/:workOrderId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { wo, canRequest } = await loadContext(req, req.params.workOrderId);
    const requests = await prisma.gestaoOsProposalRequest.findMany({
      where: { workOrderId: wo.id },
      orderBy: { number: 'desc' },
    });
    const invites = await prisma.gestaoOsProposalInvite.findMany({
      where: { requestId: { in: requests.map((r) => r.id) } },
      orderBy: { providerName: 'asc' },
    });
    const budget = await referenceBudget(wo.id);
    const blockers: string[] = [];
    if (CLOSED_STATUS.includes(wo.status)) blockers.push('A OS está encerrada ou cancelada.');
    if (!budget) blockers.push('Crie o orçamento da OS antes de pedir propostas.');
    else if (!budget.items.length) blockers.push('O orçamento ainda não tem itens para cotar.');
    if (requests.some((r) => r.status === 'OPEN')) {
      blockers.push('Já existe um pedido em aberto. Convide mais empresas nele ou cancele para abrir outro.');
    }
    res.json({
      success: true,
      data: {
        requests: requests.map((r) => {
          const own = invites.filter((i) => i.requestId === r.id);
          return {
            ...serializeRequest(r),
            invites: own.map((i) => serializeInvite(r, i)),
            comparison: compareProposals(r, own),
          };
        }),
        canRequest,
        blockers,
        reference: budget
          ? { budgetNumber: budget.number, itemCount: budget.items.length, suggestedObject: budget.scope || wo.description }
          : null,
        category: wo.category,
        providers: canRequest ? await activeProviders() : [],
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/os/:workOrderId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { wo, canRequest } = await loadContext(req, req.params.workOrderId);
    if (!canRequest) throw createError('Só quem elabora o orçamento pede propostas', 403);
    if (CLOSED_STATUS.includes(wo.status)) throw createError('A OS está encerrada ou cancelada', 400);
    const budget = await referenceBudget(wo.id);
    if (!budget?.items.length) throw createError('A OS precisa de um orçamento com itens para servir de referência', 400);

    const object = typeof req.body?.object === 'string' ? req.body.object.trim() : '';
    if (object.length < 5) throw createError('Descreva o serviço a cotar', 400);
    if (object.length > 4000) throw createError('Descrição muito longa (máx. 4000 caracteres)', 400);
    const instructions =
      typeof req.body?.instructions === 'string' && req.body.instructions.trim()
        ? req.body.instructions.trim().slice(0, 4000)
        : null;
    const dueAt = parseDueDate(req.body?.dueAt);
    const invitees = await loadInvitees(req.body?.providerIds);
    const items = budget.items.map((i, index) => ({
      position: index + 1,
      kind: i.kind,
      description: i.description,
      unit: i.unit,
      quantity: Number(i.quantity),
      referenceCode: i.referenceCode,
    }));
    const name = await actorName(req.user!.id);
    const location = workOrderLocation(wo);

    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(25014)`;
      if (await tx.gestaoOsProposalRequest.findFirst({ where: { workOrderId: wo.id, status: 'OPEN' } })) {
        throw createError('Já existe um pedido de proposta em aberto para esta OS', 400);
      }
      const max = (await tx.gestaoOsProposalRequest.aggregate({ _max: { number: true } }))._max.number ?? 0;
      const request = await tx.gestaoOsProposalRequest.create({
        data: {
          number: max + 1,
          workOrderId: wo.id,
          workOrderNumber: wo.osNumber ?? wo.displayNumber,
          budgetId: budget.id,
          budgetNumber: budget.number,
          object,
          location,
          instructions,
          dueAt,
          items: items as unknown as Prisma.InputJsonValue,
          createdById: req.user!.id,
          createdByName: name,
        },
      });
      for (const invitee of invitees) {
        await tx.gestaoOsProposalInvite.create({ data: { requestId: request.id, ...invitee } });
      }
      return request;
    });
    res.status(201).json({ success: true, data: serializeRequest(created) });
  } catch (error) {
    next(error);
  }
});

async function loadOpenRequest(req: AuthRequest, requestId: string) {
  const request = await prisma.gestaoOsProposalRequest.findUnique({ where: { id: requestId } });
  if (!request) throw createError('Pedido de proposta não encontrado', 404);
  const ctx = await loadContext(req, request.workOrderId);
  if (!ctx.canRequest) throw createError('Só quem elabora o orçamento altera o pedido', 403);
  if (request.status !== 'OPEN') throw createError('Este pedido foi cancelado', 400);
  if (CLOSED_STATUS.includes(ctx.wo.status)) throw createError('A OS está encerrada ou cancelada', 400);
  return request;
}

router.post('/:requestId/invites', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const request = await loadOpenRequest(req, req.params.requestId);
    if (request.dueAt.getTime() < Date.now()) throw createError('O prazo deste pedido já terminou', 400);
    const invitees = await loadInvitees(req.body?.providerIds);
    const existing = new Set(
      (await prisma.gestaoOsProposalInvite.findMany({ where: { requestId: request.id }, select: { providerId: true } })).map(
        (i) => i.providerId
      )
    );
    const fresh = invitees.filter((i) => !existing.has(i.providerId));
    if (!fresh.length) throw createError('Essas empresas já receberam o pedido', 400);
    for (const invitee of fresh) {
      await prisma.gestaoOsProposalInvite.create({ data: { requestId: request.id, ...invitee } });
    }
    res.status(201).json({ success: true, data: { added: fresh.length } });
  } catch (error) {
    next(error);
  }
});

router.post('/:requestId/cancel', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const request = await loadOpenRequest(req, req.params.requestId);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 5) throw createError('Informe o motivo do cancelamento', 400);
    const updated = await prisma.gestaoOsProposalRequest.update({
      where: { id: request.id },
      data: {
        status: 'CANCELLED',
        cancelledById: req.user!.id,
        cancelledByName: await actorName(req.user!.id),
        cancelledAt: new Date(),
        cancelReason: reason.slice(0, 1000),
      },
    });
    res.json({ success: true, data: serializeRequest(updated) });
  } catch (error) {
    next(error);
  }
});

/** Reabre a resposta de uma empresa, com novo prazo; a resposta anterior fica guardada. */
router.post('/invites/:inviteId/reopen', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const invite = await prisma.gestaoOsProposalInvite.findUnique({ where: { id: req.params.inviteId } });
    if (!invite) throw createError('Convite não encontrado', 404);
    const request = await loadOpenRequest(req, invite.requestId);
    const expired = (invite.reopenDueAt ?? request.dueAt).getTime() < Date.now();
    if (!['ANSWERED', 'DECLINED'].includes(invite.status) && !expired) {
      throw createError('A empresa ainda pode responder: não há o que reabrir', 400);
    }
    const dueAt = parseDueDate(req.body?.dueAt);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 5) throw createError('Informe o motivo da reabertura', 400);
    const history = Array.isArray(invite.history) ? invite.history : [];
    await prisma.gestaoOsProposalInvite.update({
      where: { id: invite.id },
      data: {
        history: [
          ...history,
          {
            status: invite.status,
            answeredAt: invite.answeredAt,
            answeredByName: invite.answeredByName,
            items: invite.items,
            total: invite.total === null ? null : Number(invite.total),
            executionDays: invite.executionDays,
            validityDays: invite.validityDays,
            notes: invite.notes,
            declineReason: invite.declineReason,
            attachments: invite.attachments,
            reopenedAt: new Date(),
            reopenedByName: await actorName(req.user!.id),
            reopenReason: reason.slice(0, 1000),
          },
        ] as unknown as Prisma.InputJsonValue,
        status: invite.viewedAt ? 'VIEWED' : 'SENT',
        reopenDueAt: dueAt,
        answeredAt: null,
        answeredByName: null,
        items: Prisma.DbNull,
        total: null,
        executionDays: null,
        validityDays: null,
        notes: null,
        declineReason: null,
        attachments: Prisma.DbNull,
      },
    });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

export default router;
