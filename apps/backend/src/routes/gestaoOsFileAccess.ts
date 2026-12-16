import { Router, Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import {
  canManageGestaoOsFile,
  canOpenGestaoOsFile,
  loadFileAccessRecord,
  normalizeGestaoOsFileUrl,
  saveFileAccess
} from '../lib/gestaoOsFileAccess';

/**
 * Nível de acesso por arquivo (POC 1.10, req 32). Montado em /gestao-os/file-access (já autenticado).
 * Cada rota confere por conta própria quem pode ver ou mudar o acesso do arquivo.
 */
const router = Router();

async function actor(req: AuthRequest) {
  if (!req.user) throw createError('Usuário não autenticado', 401);
  const row = await prisma.user.findUnique({ where: { id: req.user.id }, select: { name: true } });
  return { id: req.user.id, name: row?.name || 'Usuário' };
}

const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];

/** Para cada endereço: está restrito? o usuário abre? o usuário pode mudar o acesso? */
router.post('/status', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const me = await actor(req);
    const urls = list((req.body as { urls?: unknown })?.urls).slice(0, 200);
    const out: Record<string, { restricted: boolean; canOpen: boolean; canManage: boolean }> = {};
    for (const raw of urls) {
      const url = normalizeGestaoOsFileUrl(raw);
      if (!url) continue;
      const rec = await loadFileAccessRecord(url);
      const restricted = !!rec?.restricted;
      out[raw] = {
        restricted,
        canOpen: restricted ? await canOpenGestaoOsFile(me.id, url) : true,
        canManage: await canManageGestaoOsFile(me.id, url)
      };
    }
    res.json({ success: true, data: out });
  } catch (error) {
    next(error);
  }
});

/** Detalhe do acesso (só para quem pode mudá-lo). */
router.post('/detail', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const me = await actor(req);
    const url = normalizeGestaoOsFileUrl((req.body as { url?: unknown })?.url);
    if (!url) throw createError('Arquivo inválido', 400);
    if (!(await canManageGestaoOsFile(me.id, url))) {
      throw createError('Você não pode mudar o acesso deste arquivo', 403);
    }
    const rec = await loadFileAccessRecord(url);
    res.json({
      success: true,
      data: {
        url,
        restricted: !!rec?.restricted,
        userIds: rec?.allowedUserIds ?? [],
        positions: rec?.allowedPositions ?? [],
        branchIds: rec?.allowedBranchIds ?? [],
        createdByName: rec?.createdByName ?? null,
        history: [...(rec?.history ?? [])].reverse()
      }
    });
  } catch (error) {
    next(error);
  }
});

/** Opções para escolher quem libera: usuários, cargos e unidades. */
router.get('/options', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await actor(req);
    const [users, branches] = await Promise.all([
      prisma.user.findMany({
        where: { isActive: true },
        select: { id: true, name: true, employee: { select: { position: true } } },
        orderBy: { name: 'asc' },
        take: 3000
      }),
      prisma.gestaoOsBranch.findMany({
        where: { isActive: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' }
      })
    ]);
    const positions = [
      ...new Set(users.map((u) => (u.employee?.position || '').trim()).filter(Boolean))
    ].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    res.json({
      success: true,
      data: {
        users: users.map((u) => ({ id: u.id, name: u.name, position: u.employee?.position || null })),
        positions,
        branches
      }
    });
  } catch (error) {
    next(error);
  }
});

/** Restringe (ou libera) o arquivo e escolhe quem pode abrir. */
router.put('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const me = await actor(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const url = normalizeGestaoOsFileUrl(body.url);
    if (!url) throw createError('Arquivo inválido', 400);
    if (typeof body.restricted !== 'boolean') throw createError('Informe se o arquivo é restrito', 400);
    if (!(await canManageGestaoOsFile(me.id, url))) {
      throw createError('Você não pode mudar o acesso deste arquivo', 403);
    }
    await saveFileAccess(me, {
      url,
      restricted: body.restricted,
      userIds: list(body.userIds),
      positions: list(body.positions),
      branchIds: list(body.branchIds)
    });
    res.json({ success: true, message: body.restricted ? 'Acesso restrito salvo.' : 'Acesso liberado.' });
  } catch (error) {
    next(error);
  }
});

export default router;
