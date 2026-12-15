import { Router, Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { resolveGestaoOsAccessAllowPersonal } from '../lib/gestaoOsAccess';
import { buildDemonstrativo, countDemonstrativoAlerts } from '../lib/gestaoOsDemonstrativo';

/**
 * Demonstrativo de acompanhamento das demandas (req 39). Montado em /gestao-os/demonstrativo
 * (já autenticado). Cada pessoa vê as OS do seu escopo; sem papel de gestão ou de orçamento,
 * só aquelas em que é responsável ou da equipe.
 */
const router = Router();

async function accessOf(req: AuthRequest) {
  if (!req.user) throw createError('Usuário não autenticado', 401);
  return resolveGestaoOsAccessAllowPersonal({ userId: req.user.id, isAdmin: !!req.user.isAdmin });
}

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await buildDemonstrativo(await accessOf(req)) });
  } catch (error) {
    next(error);
  }
});

router.get('/alertas', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await countDemonstrativoAlerts(await accessOf(req)) });
  } catch (error) {
    next(error);
  }
});

export default router;
