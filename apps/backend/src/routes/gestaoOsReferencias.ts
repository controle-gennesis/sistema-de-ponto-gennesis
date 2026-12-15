import { Router, Response, NextFunction } from 'express';
import multer from 'multer';
import { PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import {
  GESTAO_OS_ANALISAR_KEY,
  GESTAO_OS_EXECUTAR_KEY,
  GESTAO_OS_MEUS_CHAMADOS_KEY,
  GESTAO_OS_MODULE_KEY,
  isGestaoOsManager,
  resolveGestaoOsAccessAllowPersonal
} from '../lib/gestaoOsAccess';
import { BUDGET_APROVAR_KEY, BUDGET_VALIDAR_KEY } from '../services/GestaoOsBudgetService';
import { importReference, listImports, lookupReference, searchReferences } from '../lib/precoReferencia';

/**
 * Bases de preço de referência (SINAPI, SBC e outras) para a trava de preço do orçamento (req 16).
 * Montado em /gestao-os/referencias (já autenticado). Consultar: quem elabora, valida ou aprova orçamento.
 * Importar planilha: administrador ou gestor dos chamados.
 */
const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 40 * 1024 * 1024 } });

const READ_MODULES = [
  GESTAO_OS_MODULE_KEY,
  GESTAO_OS_MEUS_CHAMADOS_KEY,
  GESTAO_OS_EXECUTAR_KEY,
  GESTAO_OS_ANALISAR_KEY,
  BUDGET_VALIDAR_KEY,
  BUDGET_APROVAR_KEY
];

router.use(async (req: AuthRequest, _res: Response, next: NextFunction) => {
  try {
    if (!req.user) return next(createError('Usuário não autenticado', 401));
    if (req.user.isAdmin) return next();
    const allowed = await prisma.userPermission.findFirst({
      where: { userId: req.user.id, module: { in: READ_MODULES }, action: PERMISSION_ACCESS_ACTION, allowed: true },
      select: { id: true }
    });
    if (!allowed) return next(createError('Você não tem permissão para esta ação', 403));
    return next();
  } catch (error) {
    return next(error);
  }
});

const wrap = (fn: (req: AuthRequest) => Promise<unknown>) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

router.get('/imports', wrap(() => listImports()));
router.get('/lookup', wrap((req) => lookupReference(req.query.base, req.query.uf, req.query.code)));
router.get('/search', wrap((req) => searchReferences(req.query.base, req.query.uf, req.query.q)));

router.post(
  '/import',
  (req: AuthRequest, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const msg = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE' ? 'Arquivo muito grande (máximo 40 MB)' : 'Erro no envio do arquivo';
        res.status(400).json({ success: false, message: msg });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const access = await resolveGestaoOsAccessAllowPersonal({ userId: req.user!.id, isAdmin: !!req.user!.isAdmin });
      if (!req.user!.isAdmin && !isGestaoOsManager(access)) {
        throw createError('Só o administrador ou o gestor dos chamados importa as bases de preço', 403);
      }
      if (!req.file?.buffer) throw createError('Selecione a planilha', 400);
      const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, name: true } });
      const data = await importReference({
        base: req.body?.base,
        refMonth: req.body?.refMonth,
        uf: req.body?.uf,
        sheet: req.body?.sheet,
        regime: req.body?.regime,
        file: { buffer: req.file.buffer, originalname: req.file.originalname },
        user: { id: req.user!.id, name: user?.name ?? null }
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
