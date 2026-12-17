import { Router, Response, NextFunction } from 'express';
import type { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { BI_TABLES, pageBiTable } from '../lib/gestaoOsBi';
import { assertTokenUserAllowed, authenticateBiToken, generateBiToken, type BiRequest } from '../lib/gestaoOsBiToken';

/**
 * API de dados para BI (POC E2, req 45).
 *  - dataRouter  → /gestao-os/bi/v1   (autenticado só pelo token de BI, somente leitura)
 *  - adminRouter → /gestao-os/bi-tokens (login do administrador: criar, listar e revogar tokens)
 */
export const dataRouter = Router();
dataRouter.use(authenticateBiToken);

// Somente leitura: qualquer método que altere dados é recusado.
dataRouter.use((req, _res, next) => (req.method === 'GET' || req.method === 'HEAD' ? next() : next(createError('API somente leitura', 405))));

dataRouter.get('/v1', (_req, res) => {
  res.json({
    success: true,
    data: {
      version: 'v1',
      readOnly: true,
      description:
        'Dados da Gestão de OS para ferramentas de BI. Cada tabela é paginada (?page=&pageSize=) e aceita ?atualizadoDesde=AAAA-MM-DDTHH:MM:SSZ para trazer só o que mudou.',
      tables: BI_TABLES
    }
  });
});

dataRouter.get('/v1/:table', async (req: BiRequest, res: Response, next: NextFunction) => {
  try {
    const sinceRaw = typeof req.query.atualizadoDesde === 'string' ? new Date(req.query.atualizadoDesde) : null;
    if (sinceRaw && Number.isNaN(sinceRaw.getTime())) throw createError('atualizadoDesde inválido. Use AAAA-MM-DDTHH:MM:SSZ', 400);
    const result = await pageBiTable(req.params.table, req.biAccess!, {
      since: sinceRaw,
      page: Number(req.query.page) || 1,
      pageSize: Number(req.query.pageSize) || 1000
    });
    if (!result) throw createError(`Tabela inexistente: ${req.params.table}`, 404);
    res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
});

export const adminRouter = Router();
const requireAdmin = (req: AuthRequest, _res: Response, next: NextFunction) => {
  if (!req.user) return next(createError('Usuário não autenticado', 401));
  if (!req.user.isAdmin) return next(createError('Somente o administrador gerencia a integração com BI', 403));
  next();
};
adminRouter.use(requireAdmin);

adminRouter.get('/', async (_req, res, next) => {
  try {
    const rows = await prisma.gestaoOsBiToken.findMany({ orderBy: { createdAt: 'desc' } });
    const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, name: true } });
    const nameOf = new Map(users.map((u) => [u.id, u.name]));
    res.json({
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        prefix: r.tokenPrefix,
        userId: r.userId,
        userName: nameOf.get(r.userId) ?? '—',
        createdByName: r.createdByName,
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
        revokedAt: r.revokedAt,
        revokedByName: r.revokedByName,
        lastUsedAt: r.lastUsedAt,
        requestCount: r.requestCount
      }))
    });
  } catch (error) {
    next(error);
  }
});

// Catálogo para a tela do administrador (o da API exige o token de BI).
adminRouter.get('/catalog', (_req, res) => {
  res.json({ success: true, data: BI_TABLES });
});

adminRouter.get('/users', async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, employee: { select: { position: true } } },
      orderBy: { name: 'asc' },
      take: 2000
    });
    res.json({ success: true, data: users.map((u) => ({ id: u.id, name: u.name, position: u.employee?.position ?? null })) });
  } catch (error) {
    next(error);
  }
});

adminRouter.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const userId = String(req.body?.userId ?? '').trim();
    const days = req.body?.expiresInDays === null || req.body?.expiresInDays === undefined || req.body?.expiresInDays === '' ? null : Number(req.body.expiresInDays);
    if (name.length < 3) throw createError('Dê um nome ao token (ao menos 3 letras).', 400);
    if (!userId) throw createError('Escolha o usuário cujas permissões o token vai usar.', 400);
    if (days !== null && (!Number.isFinite(days) || days < 1 || days > 3650)) throw createError('Validade inválida.', 400);
    await assertTokenUserAllowed(userId);
    const actor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
    const { token, hash, prefix } = generateBiToken();
    const row = await prisma.gestaoOsBiToken.create({
      data: {
        name,
        tokenHash: hash,
        tokenPrefix: prefix,
        userId,
        createdById: req.user!.id,
        createdByName: actor?.name ?? null,
        expiresAt: days ? new Date(Date.now() + days * 86400000) : null
      }
    });
    // O token completo só é devolvido agora.
    res.status(201).json({ success: true, data: { id: row.id, name: row.name, prefix, token, expiresAt: row.expiresAt } });
  } catch (error) {
    next(error);
  }
});

adminRouter.post('/:id/revoke', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const row = await prisma.gestaoOsBiToken.findUnique({ where: { id: req.params.id } });
    if (!row) throw createError('Token não encontrado', 404);
    if (row.revokedAt) throw createError('Este token já foi revogado', 400);
    const actor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
    await prisma.gestaoOsBiToken.update({ where: { id: row.id }, data: { revokedAt: new Date(), revokedByName: actor?.name ?? null } });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

export default adminRouter;
