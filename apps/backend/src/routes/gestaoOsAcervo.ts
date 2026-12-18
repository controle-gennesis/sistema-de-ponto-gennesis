import { Router, Response, NextFunction } from 'express';
import { PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import {
  GESTAO_OS_ANALISAR_KEY,
  GESTAO_OS_EXECUTAR_KEY,
  GESTAO_OS_MEUS_CHAMADOS_KEY,
  GESTAO_OS_MODULE_KEY,
  resolveGestaoOsAccessAllowPersonal
} from '../lib/gestaoOsAccess';
import { buildAcervo } from '../lib/gestaoOsAcervo';

/**
 * Acervo digital das OS (POC 2.9, req 31 e 33). Montado em /gestao-os/acervo (já autenticado).
 * Só entra quem tem acesso a chamados; cada pessoa vê os documentos das OS do seu escopo.
 */
const router = Router();

export const requireChamadosAccess = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  try {
    if (!req.user) return next(createError('Usuário não autenticado', 401));
    if (req.user.isAdmin) return next();
    const allowed = await prisma.userPermission.findFirst({
      where: {
        userId: req.user.id,
        module: { in: [GESTAO_OS_MODULE_KEY, GESTAO_OS_MEUS_CHAMADOS_KEY, GESTAO_OS_EXECUTAR_KEY, GESTAO_OS_ANALISAR_KEY] },
        action: PERMISSION_ACCESS_ACTION,
        allowed: true
      },
      select: { id: true }
    });
    if (!allowed) return next(createError('Você não tem permissão para esta ação', 403));
    return next();
  } catch (error) {
    return next(error);
  }
};

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

router.get('/', requireChamadosAccess, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw createError('Usuário não autenticado', 401);
    const access = await resolveGestaoOsAccessAllowPersonal({ userId: req.user.id, isAdmin: !!req.user.isAdmin });
    const q = req.query;
    const data = await buildAcervo(access, {
      q: str(q.q),
      os: str(q.os),
      buildingId: str(q.buildingId),
      unitId: str(q.unitId),
      providerId: str(q.providerId),
      tipo: str(q.tipo),
      responsavel: str(q.responsavel),
      from: str(q.from),
      to: str(q.to),
      page: Number(q.page) || 1,
      pageSize: Number(q.pageSize) || 25
    });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
