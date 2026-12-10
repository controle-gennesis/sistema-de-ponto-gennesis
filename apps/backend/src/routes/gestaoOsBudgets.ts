import { Router, Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import {
  GESTAO_OS_ANALISAR_KEY,
  GESTAO_OS_EXECUTAR_KEY,
  GESTAO_OS_MEUS_CHAMADOS_KEY,
  GESTAO_OS_MODULE_KEY,
  resolveGestaoOsAccessAllowPersonal
} from '../lib/gestaoOsAccess';
import { BUDGET_APROVAR_KEY, BUDGET_VALIDAR_KEY, gestaoOsBudgetService } from '../services/GestaoOsBudgetService';

/**
 * Orçamento da OS (POC 2.2, req 13 e 18). Montado em /gestao-os/budgets (já autenticado).
 * Entrada só para quem tem algum módulo de chamados ou as permissões de validar/aprovar orçamento;
 * o serviço confere o papel de cada ato.
 */
const router = Router();

const BUDGET_ENTRY_MODULES = [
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
      where: {
        userId: req.user.id,
        module: { in: BUDGET_ENTRY_MODULES },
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
});

type Handler = (req: AuthRequest, access: Awaited<ReturnType<typeof resolveGestaoOsAccessAllowPersonal>>) => Promise<unknown>;
const handle = (fn: Handler) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const access = await resolveGestaoOsAccessAllowPersonal({ userId: req.user!.id, isAdmin: !!req.user!.isAdmin });
    res.json({ success: true, data: await fn(req, access) });
  } catch (error) {
    next(error);
  }
};

router.get('/inbox-count', handle((_req, access) => gestaoOsBudgetService.inboxCount(access)));
router.get('/', handle((req, access) => gestaoOsBudgetService.list(access, req.query)));
router.get('/by-os/:workOrderId', handle((req, access) => gestaoOsBudgetService.listForWorkOrder(req.params.workOrderId, access)));
router.post('/by-os/:workOrderId', handle((req, access) => gestaoOsBudgetService.create(req.params.workOrderId, access, req.body ?? {})));
router.get('/:budgetId', handle((req, access) => gestaoOsBudgetService.get(req.params.budgetId, access)));
router.put('/:budgetId', handle((req, access) => gestaoOsBudgetService.update(req.params.budgetId, access, req.body ?? {})));
router.post('/:budgetId/action', handle((req, access) => gestaoOsBudgetService.act(req.params.budgetId, access, req.body ?? {})));
router.post('/:budgetId/generate-schedule', handle((req, access) => gestaoOsBudgetService.generateSchedule(req.params.budgetId, access)));

export default router;
