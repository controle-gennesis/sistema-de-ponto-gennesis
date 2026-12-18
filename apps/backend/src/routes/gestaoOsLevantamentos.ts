import { Router, Response, NextFunction } from 'express';
import type { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { resolveGestaoOsAccessAllowPersonal } from '../lib/gestaoOsAccess';
import {
  conferir,
  createLevantamento,
  descartar,
  getLevantamento,
  incorporar,
  listLevantamentos,
  reabrir,
  updateItems
} from '../lib/gestaoOsLevantamento';
import { requireChamadosAccess } from './gestaoOsAcervo';

/** Levantamento de quantitativos de projetos (POC 2.11, req 44). Montado em /gestao-os/levantamentos (já autenticado). */
const router = Router();
router.use(requireChamadosAccess);

const actorOf = (req: AuthRequest) => {
  if (!req.user) throw createError('Usuário não autenticado', 401);
  return { id: req.user.id, isAdmin: !!req.user.isAdmin };
};
const accessOf = (actor: { id: string; isAdmin: boolean }) => resolveGestaoOsAccessAllowPersonal({ userId: actor.id, isAdmin: actor.isAdmin });

type Fn = (req: AuthRequest, actor: { id: string; isAdmin: boolean }) => Promise<unknown>;
const wrap = (fn: Fn, status = 200) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.status(status).json({ success: true, data: await fn(req, actorOf(req)) });
  } catch (error) {
    next(error);
  }
};

router.get('/', wrap((req, actor) => listLevantamentos(actor, { url: req.query.url })));
router.get('/:id', wrap((req, actor) => getLevantamento(actor, req.params.id)));
router.post('/', wrap((req, actor) => createLevantamento(actor, req.body ?? {}), 201));
router.put('/:id/itens', wrap((req, actor) => updateItems(actor, req.params.id, req.body ?? {})));
router.post('/:id/conferir', wrap(async (req, actor) => conferir(await accessOf(actor), actor, req.params.id, req.body ?? {})));
router.post('/:id/reabrir', wrap(async (req, actor) => reabrir(await accessOf(actor), actor, req.params.id)));
router.post('/:id/incorporar', wrap(async (req, actor) => incorporar(await accessOf(actor), actor, req.params.id, req.body ?? {})));
router.delete('/:id', wrap((req, actor) => descartar(actor, req.params.id)));

export default router;
