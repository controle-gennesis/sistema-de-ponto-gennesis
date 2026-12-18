import { Router, Response, NextFunction } from 'express';
import type { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { resolveGestaoOsAccessAllowPersonal } from '../lib/gestaoOsAccess';
import { addDocumentVersion, listSignatures, signFile, signatureCounts } from '../lib/gestaoOsAssinatura';
import { requireChamadosAccess } from './gestaoOsAcervo';

/** Assinatura eletrônica de documentos (POC 2.10, req 35). Montado em /gestao-os/assinaturas (já autenticado). */
const router = Router();
router.use(requireChamadosAccess);

const actorOf = (req: AuthRequest) => {
  if (!req.user) throw createError('Usuário não autenticado', 401);
  return { id: req.user.id, isAdmin: !!req.user.isAdmin };
};

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await listSignatures(actorOf(req), { url: req.query.url, documentId: req.query.documentId });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/resumo', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    actorOf(req);
    const urls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    res.json({ success: true, data: await signatureCounts(urls) });
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await signFile(actorOf(req), req.body ?? {});
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/documentos/:id/versoes', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const actor = actorOf(req);
    const access = await resolveGestaoOsAccessAllowPersonal({ userId: actor.id, isAdmin: actor.isAdmin });
    const data = await addDocumentVersion(access, { id: actor.id }, req.params.id, req.body ?? {});
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
