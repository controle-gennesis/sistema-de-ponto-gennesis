import { Router, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { isGestaoOsManager, resolveGestaoOsAccess, assertCanViewWorkOrder } from '../lib/gestaoOsAccess';
import { loadUserScopeBuildingIds, OUT_OF_SCOPE_MESSAGE, scopeAllowsWorkOrder } from '../lib/gestaoOsScope';
import {
  authorizationCode,
  authorizationPdf,
  authorizationRequirements,
  serializeAuthorization,
} from '../lib/gestaoOsAuthorization';

/**
 * Autorização eletrônica de execução (POC 1.4, req 25). Montado em /api/gestao-os/autorizacoes.
 * Consultar: quem vê a OS. Autorizar e revogar: gestor da OS (Analisar OS ou cadastros), como
 * quem escolhe a empresa executora.
 */
const router = Router();

async function loadContext(req: AuthRequest, workOrderId: string) {
  if (!req.user) throw createError('Usuário não autenticado', 401);
  const access = await resolveGestaoOsAccess({ userId: req.user.id, isAdmin: !!req.user.isAdmin });
  const wo = await prisma.gestaoOsWorkOrder.findUnique({
    where: { id: workOrderId },
    select: { id: true, buildingId: true, requesterId: true, assigneeId: true, teamUserIds: true },
  });
  if (!wo) throw createError('OS não encontrada', 404);
  assertCanViewWorkOrder(access, wo);
  if (!access.isAdmin) {
    const scope = await loadUserScopeBuildingIds(req.user.id);
    if (!scopeAllowsWorkOrder(scope, req.user.id, wo)) throw createError(OUT_OF_SCOPE_MESSAGE, 403);
  }
  return { access, wo };
}

/** Autorizações da OS (histórico) e o que falta para autorizar. */
router.get('/os/:workOrderId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { access } = await loadContext(req, req.params.workOrderId);
    const rows = await prisma.gestaoOsAuthorization.findMany({
      where: { workOrderId: req.params.workOrderId },
      orderBy: { authorizedAt: 'desc' },
    });
    const requirements = await authorizationRequirements(req.params.workOrderId);
    res.json({
      success: true,
      data: {
        items: rows.map(serializeAuthorization),
        requirements,
        canAuthorize: isGestaoOsManager(access),
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/os/:workOrderId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { access } = await loadContext(req, req.params.workOrderId);
    if (!isGestaoOsManager(access)) {
      throw createError('Sem permissão para autorizar a execução. Libere «Analisar OS» em Controle.', 403);
    }
    const reqs = await authorizationRequirements(req.params.workOrderId);
    if (!reqs) throw createError('OS não encontrada', 404);
    if (reqs.blockers.length) throw createError(reqs.blockers[0], 400);

    const object = typeof req.body?.object === 'string' ? req.body.object.trim() : '';
    if (object.length < 5) throw createError('Descreva o objeto autorizado', 400);
    if (object.length > 4000) throw createError('Objeto muito longo (máx. 4000 caracteres)', 400);
    const notes = typeof req.body?.notes === 'string' && req.body.notes.trim() ? req.body.notes.trim().slice(0, 2000) : null;
    let deadlineAt: Date | null = null;
    if (typeof req.body?.deadlineAt === 'string' && req.body.deadlineAt) {
      deadlineAt = new Date(`${req.body.deadlineAt.slice(0, 10)}T23:59:00-03:00`);
      if (Number.isNaN(deadlineAt.getTime())) throw createError('Prazo inválido', 400);
    }

    const actor = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { name: true, employee: { select: { position: true } } },
    });
    const provider = reqs.provider!;

    const created = await prisma.$transaction(async (tx) => {
      // Numeração sem repetir, mesmo com dois cliques ao mesmo tempo.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(25025)`;
      const again = await tx.gestaoOsAuthorization.findFirst({
        where: { workOrderId: reqs.workOrder.id, status: 'ACTIVE' },
        select: { number: true },
      });
      if (again) throw createError(`A OS já tem a autorização ${authorizationCode(again.number)} em vigor.`, 400);
      const max = await tx.gestaoOsAuthorization.aggregate({ _max: { number: true } });
      return tx.gestaoOsAuthorization.create({
        data: {
          number: (max._max.number ?? 0) + 1,
          workOrderId: reqs.workOrder.id,
          workOrderNumber: reqs.workOrder.number,
          providerId: provider.id,
          providerName: provider.tradeName ? `${provider.name} (${provider.tradeName})` : provider.name,
          providerDocument: provider.document,
          object,
          location: reqs.location,
          amount: reqs.budget ? new Prisma.Decimal(reqs.budget.total) : null,
          budgetId: reqs.budget?.id ?? null,
          budgetNumber: reqs.budget?.number ?? null,
          deadlineAt,
          notes,
          authorizedById: req.user!.id,
          authorizedByName: actor?.name ?? null,
          authorizedByRole: actor?.employee?.position ?? null,
        },
      });
    });
    res.status(201).json({ success: true, data: serializeAuthorization(created) });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/revoke', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const row = await prisma.gestaoOsAuthorization.findUnique({ where: { id: req.params.id } });
    if (!row) throw createError('Autorização não encontrada', 404);
    const { access } = await loadContext(req, row.workOrderId);
    if (!isGestaoOsManager(access)) throw createError('Sem permissão para revogar a autorização', 403);
    if (row.status !== 'ACTIVE') throw createError('Esta autorização já foi revogada', 400);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 5) throw createError('Informe o motivo da revogação', 400);
    const actor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
    const updated = await prisma.gestaoOsAuthorization.update({
      where: { id: row.id },
      data: {
        status: 'REVOKED',
        revokedById: req.user!.id,
        revokedByName: actor?.name ?? null,
        revokedAt: new Date(),
        revokeReason: reason.slice(0, 2000),
      },
    });
    res.json({ success: true, data: serializeAuthorization(updated) });
  } catch (error) {
    next(error);
  }
});

router.get('/:id/pdf', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const row = await prisma.gestaoOsAuthorization.findUnique({ where: { id: req.params.id } });
    if (!row) throw createError('Autorização não encontrada', 404);
    await loadContext(req, row.workOrderId);
    const pdf = await authorizationPdf(row);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${authorizationCode(row.number)}.pdf"`);
    res.send(pdf);
  } catch (error) {
    next(error);
  }
});

export default router;
