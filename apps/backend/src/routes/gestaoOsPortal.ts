import { Router, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { savePersistentUpload } from '../lib/persistentUpload';
import { gestaoOsService } from '../services/GestaoOsService';
import { credenciadaGestaoOsAccess, loadUserAgent } from '../lib/gestaoOsAgents';
import { authorizationCode, authorizationPdf, serializeAuthorization } from '../lib/gestaoOsAuthorization';
import {
  answerBlocker,
  buildAnsweredItems,
  parseAttachments,
  serializeInvite,
  serializeRequest,
  type ProposalItem,
} from '../lib/gestaoOsProposal';

/**
 * Portal da Credenciada (POC 1.2, req 02). Montado em /api/gestao-os-portal.
 * Só o login ligado a uma empresa da Rede Credenciada entra aqui, e só vê as OS em que
 * essa empresa é a executora. Tudo que ela registra cai na mesma OS que a gerenciadora
 * e a Administração acompanham (Timeline, comentários, anexos, Auditoria).
 */
const router = Router();
const UPLOAD_MAX_MB = 100;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: UPLOAD_MAX_MB * 1024 * 1024 } });

type PortalRequest = AuthRequest & { credenciada?: { providerId: string } };

router.use(authenticate);

/** Guarda do portal: equivalente ao requireModuleAccess para o ambiente da credenciada. */
router.use(async (req: PortalRequest, _res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw createError('Usuário não autenticado', 401);
    const agent = await loadUserAgent(req.user.id);
    if (agent?.agentType !== 'CREDENCIADA' || !agent.providerId) {
      throw createError('O Portal da Credenciada é só para logins de empresas credenciadas', 403);
    }
    if (!agent.isActive) throw createError('Acesso da credenciada desativado', 401);
    req.credenciada = { providerId: agent.providerId };
    next();
  } catch (error) {
    next(error);
  }
});

const STATUS_LABEL: Record<string, string> = {
  OPEN: 'Aberta',
  UNDER_REVIEW: 'Em análise',
  APPROVED: 'Aprovada',
  SAFETY_CHECK: 'Checagem de segurança',
  IN_PROGRESS: 'Em execução',
  WAITING_PARTS: 'Aguardando material',
  COMPLETED: 'Concluída',
  REWORK: 'Retrabalho',
  CLOSED: 'Encerrada',
  CANCELLED: 'Cancelada',
};

const workOrderSelect = {
  id: true,
  displayNumber: true,
  osNumber: true,
  status: true,
  priority: true,
  category: true,
  description: true,
  locationLabel: true,
  providerId: true,
  dueAt: true,
  openedAt: true,
  progressLogs: true,
  attachments: true,
  suspensions: true,
  building: { select: { name: true } },
  sector: { select: { name: true } },
  place: { select: { name: true } },
  assignee: { select: { name: true } },
} as const;

function lastPercent(progressLogs: unknown): number | null {
  if (!Array.isArray(progressLogs) || !progressLogs.length) return null;
  const last = progressLogs[progressLogs.length - 1] as { percent?: unknown };
  const n = Number(last?.percent);
  return Number.isFinite(n) ? n : null;
}

function isSuspended(suspensions: unknown): boolean {
  return Array.isArray(suspensions) && suspensions.some((s) => s && !(s as { resumedAt?: unknown }).resumedAt);
}

function summarize(row: any) {
  return {
    id: row.id,
    number: row.osNumber ?? row.displayNumber,
    status: row.status,
    statusLabel: isSuspended(row.suspensions) ? 'Suspensa' : STATUS_LABEL[row.status] ?? row.status,
    priority: row.priority,
    category: row.category,
    description: row.description,
    location: [row.building?.name, row.sector?.name, row.place?.name].filter(Boolean).join(' › ') || row.locationLabel || null,
    gestor: row.assignee?.name ?? null,
    dueAt: row.dueAt,
    openedAt: row.openedAt,
    percent: lastPercent(row.progressLogs),
  };
}

/** Confere que a OS é da empresa do login (senão: 404, sem revelar que existe). */
async function loadOwnWorkOrder(req: PortalRequest) {
  const row = await prisma.gestaoOsWorkOrder.findUnique({ where: { id: req.params.id }, select: workOrderSelect });
  if (!row || row.providerId !== req.credenciada!.providerId) throw createError('OS não encontrada', 404);
  return row;
}

/** Autorização em vigor da OS para esta empresa (req 25). */
async function activeAuthorizationFor(workOrderId: string, providerId: string) {
  return prisma.gestaoOsAuthorization.findFirst({
    where: { workOrderId, providerId, status: 'ACTIVE' },
    orderBy: { authorizedAt: 'desc' },
  });
}

async function assertProviderCanWrite(providerId: string) {
  const p = await prisma.gestaoOsProvider.findUnique({ where: { id: providerId }, select: { status: true } });
  if (p?.status !== 'ACTIVE') {
    throw createError('A empresa não está ativa na Rede Credenciada: só é possível consultar', 403);
  }
}

router.get('/me', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const provider = await prisma.gestaoOsProvider.findUnique({
      where: { id: req.credenciada!.providerId },
      select: { id: true, name: true, tradeName: true, document: true, status: true },
    });
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true, email: true } });
    res.json({ success: true, data: { user, provider } });
  } catch (error) {
    next(error);
  }
});

router.get('/os', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const rows = await prisma.gestaoOsWorkOrder.findMany({
      where: { providerId: req.credenciada!.providerId },
      select: workOrderSelect,
      orderBy: { openedAt: 'desc' },
      take: 300,
    });
    const authorized = new Set(
      (
        await prisma.gestaoOsAuthorization.findMany({
          where: { providerId: req.credenciada!.providerId, status: 'ACTIVE', workOrderId: { in: rows.map((r) => r.id) } },
          select: { workOrderId: true },
        })
      ).map((a) => a.workOrderId)
    );
    // Mensagens da gerenciadora que a credenciada ainda não abriu (req 26).
    const reads = new Map(
      (
        await prisma.gestaoOsCommentRead.findMany({
          where: { userId: req.user!.id, workOrderId: { in: rows.map((r) => r.id) } },
          select: { workOrderId: true, readAt: true },
        })
      ).map((r) => [r.workOrderId, r.readAt])
    );
    const incoming = await prisma.gestaoOsWorkOrderComment.findMany({
      where: {
        workOrderId: { in: rows.map((r) => r.id) },
        deletedAt: null,
        internal: false,
        authorCompany: null,
        userId: { not: req.user!.id },
      },
      select: { workOrderId: true, createdAt: true },
    });
    const unread = new Map<string, number>();
    for (const c of incoming) {
      const readAt = reads.get(c.workOrderId);
      if (!readAt || c.createdAt > readAt) unread.set(c.workOrderId, (unread.get(c.workOrderId) ?? 0) + 1);
    }
    res.json({
      success: true,
      data: rows.map((r) => ({ ...summarize(r), authorized: authorized.has(r.id), unreadMessages: unread.get(r.id) ?? 0 })),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/os/:id', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const row = await loadOwnWorkOrder(req);
    const access = credenciadaGestaoOsAccess(req.user!.id, req.credenciada!.providerId);
    // Ciência: a primeira abertura da OS autorizada fica registrada.
    let authorization = await activeAuthorizationFor(row.id, req.credenciada!.providerId);
    if (authorization && !authorization.firstViewedAt) {
      const viewer = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
      authorization = await prisma.gestaoOsAuthorization.update({
        where: { id: authorization.id },
        data: { firstViewedAt: new Date(), firstViewedByName: viewer?.name ?? null },
      });
    }
    const timeline = await gestaoOsService.getTimeline(row.id, access);
    await gestaoOsService.markCommentsRead(row.id, req.user!.id);
    const attachments = (Array.isArray(row.attachments) ? row.attachments : []).map((a: any) => ({
      url: a?.url,
      name: a?.name,
      mimeType: a?.mimeType ?? null,
      uploadedByName: a?.uploadedByName ?? null,
      uploadedAt: a?.uploadedAt ?? null,
    }));
    res.json({
      success: true,
      data: {
        ...summarize(row),
        suspended: isSuspended(row.suspensions),
        authorization: authorization ? serializeAuthorization(authorization) : null,
        attachments,
        timeline,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/os/:id/progress', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const row = await loadOwnWorkOrder(req);
    await assertProviderCanWrite(req.credenciada!.providerId);
    // Req 25: o início da execução fica ligado à autorização formal.
    if (!(await activeAuthorizationFor(row.id, req.credenciada!.providerId))) {
      throw createError('A execução desta OS ainda não foi autorizada pela gerenciadora', 403);
    }
    const access = credenciadaGestaoOsAccess(req.user!.id, req.credenciada!.providerId);
    await gestaoOsService.addProgress(row.id, req.user!.id, req.body ?? {}, access);
    res.status(201).json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.post('/os/:id/attachments', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const row = await loadOwnWorkOrder(req);
    await assertProviderCanWrite(req.credenciada!.providerId);
    const access = credenciadaGestaoOsAccess(req.user!.id, req.credenciada!.providerId);
    await gestaoOsService.addAttachments(row.id, req.user!.id, req.body?.attachments, access);
    res.status(201).json({ success: true });
  } catch (error) {
    next(error);
  }
});

/** Conversa da OS com a gerenciadora (sem comentários internos). Abrir conta como lida. */
router.get('/os/:id/messages', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const row = await loadOwnWorkOrder(req);
    const access = credenciadaGestaoOsAccess(req.user!.id, req.credenciada!.providerId);
    const feed = await gestaoOsService.listComments(row.id, access);
    // Só a conversa: sem os avisos de mudança de situação da OS.
    res.json({ success: true, data: feed.filter((i) => !i.id.startsWith('sys-event-')) });
  } catch (error) {
    next(error);
  }
});

router.post('/os/:id/comments', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const row = await loadOwnWorkOrder(req);
    await assertProviderCanWrite(req.credenciada!.providerId);
    const access = credenciadaGestaoOsAccess(req.user!.id, req.credenciada!.providerId);
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const provider = await prisma.gestaoOsProvider.findUnique({
      where: { id: req.credenciada!.providerId },
      select: { name: true, tradeName: true },
    });
    const company = provider?.tradeName || provider?.name || null;
    const data = await gestaoOsService.createComment(row.id, req.user!.id, content, access, { company });
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get('/os/:id/autorizacao.pdf', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const row = await loadOwnWorkOrder(req);
    const authorization = await activeAuthorizationFor(row.id, req.credenciada!.providerId);
    if (!authorization) throw createError('Esta OS ainda não tem autorização de execução', 404);
    const pdf = await authorizationPdf(authorization);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${authorizationCode(authorization.number)}.pdf"`);
    res.send(pdf);
  } catch (error) {
    next(error);
  }
});

/* Pedidos de proposta (req 14 e 15): cada empresa só enxerga o próprio convite. */

/** O que a empresa vê do pedido: sem preços internos, sem as outras empresas. */
function portalProposal(request: any, invite: any) {
  const r = serializeRequest(request);
  return {
    ...serializeInvite(request, invite),
    code: r.code,
    workOrderNumber: r.workOrderNumber,
    object: r.object,
    location: r.location,
    instructions: r.instructions,
    requestItems: r.items,
    cancelled: r.status === 'CANCELLED',
    cancelReason: r.cancelReason,
    createdAt: r.createdAt,
    blocker: answerBlocker(request, invite),
  };
}

async function loadOwnInvite(req: PortalRequest) {
  const invite = await prisma.gestaoOsProposalInvite.findUnique({ where: { id: req.params.inviteId } });
  if (!invite || invite.providerId !== req.credenciada!.providerId) throw createError('Pedido não encontrado', 404);
  const request = await prisma.gestaoOsProposalRequest.findUnique({ where: { id: invite.requestId } });
  if (!request) throw createError('Pedido não encontrado', 404);
  return { invite, request };
}

async function assertCanAnswer(req: PortalRequest) {
  await assertProviderCanWrite(req.credenciada!.providerId);
  const { invite, request } = await loadOwnInvite(req);
  const blocker = answerBlocker(request, invite);
  if (blocker) throw createError(blocker, 400);
  const wo = await prisma.gestaoOsWorkOrder.findUnique({ where: { id: request.workOrderId }, select: { status: true } });
  if (!wo || wo.status === 'CLOSED' || wo.status === 'CANCELLED') throw createError('A OS deste pedido foi encerrada', 400);
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
  return { invite, request, userName: user?.name ?? null };
}

router.get('/propostas', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const invites = await prisma.gestaoOsProposalInvite.findMany({
      where: { providerId: req.credenciada!.providerId },
      orderBy: { sentAt: 'desc' },
      take: 200,
    });
    const requests = await prisma.gestaoOsProposalRequest.findMany({
      where: { id: { in: invites.map((i) => i.requestId) } },
    });
    const byId = new Map(requests.map((r) => [r.id, r]));
    res.json({
      success: true,
      data: invites.filter((i) => byId.has(i.requestId)).map((i) => portalProposal(byId.get(i.requestId), i)),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/propostas/:inviteId', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const loaded = await loadOwnInvite(req);
    let invite = loaded.invite;
    if (!invite.viewedAt) {
      const viewer = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
      invite = await prisma.gestaoOsProposalInvite.update({
        where: { id: invite.id },
        data: {
          viewedAt: new Date(),
          viewedByName: viewer?.name ?? null,
          ...(invite.status === 'SENT' ? { status: 'VIEWED' } : {}),
        },
      });
    }
    res.json({ success: true, data: portalProposal(loaded.request, invite) });
  } catch (error) {
    next(error);
  }
});

router.post('/propostas/:inviteId/responder', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const { invite, request, userName } = await assertCanAnswer(req);
    const { items, total } = buildAnsweredItems(request.items as unknown as ProposalItem[], req.body?.prices);
    const executionDays = Math.trunc(Number(req.body?.executionDays));
    if (!(executionDays >= 1 && executionDays <= 3650)) throw createError('Informe o prazo de execução em dias', 400);
    const validityDays = Math.trunc(Number(req.body?.validityDays));
    if (!(validityDays >= 1 && validityDays <= 365)) throw createError('Informe a validade da proposta em dias', 400);
    const notes = typeof req.body?.notes === 'string' && req.body.notes.trim() ? req.body.notes.trim().slice(0, 4000) : null;
    await prisma.gestaoOsProposalInvite.update({
      where: { id: invite.id },
      data: {
        status: 'ANSWERED',
        answeredAt: new Date(),
        answeredByName: userName,
        viewedAt: invite.viewedAt ?? new Date(),
        viewedByName: invite.viewedByName ?? userName,
        items: items as any,
        total,
        executionDays,
        validityDays,
        notes,
        attachments: parseAttachments(req.body?.attachments) as any,
      },
    });
    res.status(201).json({ success: true, data: { total } });
  } catch (error) {
    next(error);
  }
});

router.post('/propostas/:inviteId/declinar', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const { invite, userName } = await assertCanAnswer(req);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 5) throw createError('Informe o motivo para não apresentar proposta', 400);
    await prisma.gestaoOsProposalInvite.update({
      where: { id: invite.id },
      data: { status: 'DECLINED', answeredAt: new Date(), answeredByName: userName, declineReason: reason.slice(0, 1000) },
    });
    res.status(201).json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.post(
  '/upload',
  (req: PortalRequest, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const msg =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? `Arquivo muito grande (máximo ${UPLOAD_MAX_MB} MB)`
            : err instanceof Error
              ? err.message
              : 'Erro no upload';
        res.status(400).json({ success: false, message: msg });
        return;
      }
      next();
    });
  },
  async (req: PortalRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.file?.buffer) throw createError('Selecione um arquivo', 400);
      const saved = await savePersistentUpload({
        folder: 'gestao-os',
        buffer: req.file.buffer,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
      });
      res.json({
        success: true,
        data: { url: saved.url, name: req.file.originalname || saved.fileName, mimeType: req.file.mimetype },
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
