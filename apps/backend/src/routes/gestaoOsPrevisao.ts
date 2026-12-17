import { Router, Response, NextFunction } from 'express';
import type { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { resolveGestaoOsAccessAllowPersonal } from '../lib/gestaoOsAccess';
import { buildPrevisao, type Agrupar, type Medida } from '../lib/gestaoOsPrevisao';
import { requireChamadosAccess } from './gestaoOsAcervo';

/** Análise preditiva das OS (POC E2, req 45). Montado em /gestao-os/previsao (já autenticado). */
const router = Router();

router.get('/', requireChamadosAccess, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw createError('Usuário não autenticado', 401);
    const access = await resolveGestaoOsAccessAllowPersonal({ userId: req.user.id, isAdmin: !!req.user.isAdmin });
    const medida: Medida = req.query.medida === 'custo' || req.query.medida === 'material' ? req.query.medida : 'qtd';
    const agrupar: Agrupar = req.query.agrupar === 'tipo' || req.query.agrupar === 'imovel' ? req.query.agrupar : 'geral';
    const alvo = typeof req.query.alvo === 'string' && req.query.alvo ? req.query.alvo : null;
    const data = await buildPrevisao(access, { medida, agrupar, alvo, horizonte: Number(req.query.horizonte) || 6 });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
