import { Router, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { savePersistentUpload } from '../lib/persistentUpload';
import { gestaoOsService } from '../services/GestaoOsService';
import { credenciadaGestaoOsAccess, loadUserAgent } from '../lib/gestaoOsAgents';
import { authorizationCode, authorizationPdf, serializeAuthorization } from '../lib/gestaoOsAuthorization';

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
    res.json({ success: true, data: rows.map((r) => ({ ...summarize(r), authorized: authorized.has(r.id) })) });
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

router.post('/os/:id/comments', async (req: PortalRequest, res: Response, next: NextFunction) => {
  try {
    const row = await loadOwnWorkOrder(req);
    await assertProviderCanWrite(req.credenciada!.providerId);
    const access = credenciadaGestaoOsAccess(req.user!.id, req.credenciada!.providerId);
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const data = await gestaoOsService.createComment(row.id, req.user!.id, content, access);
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
