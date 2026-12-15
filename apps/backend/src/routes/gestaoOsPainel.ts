import { Router, Response, NextFunction } from 'express';
import { pathToModuleKey, PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { isGestaoOsManager, resolveGestaoOsAccessAllowPersonal } from '../lib/gestaoOsAccess';
import { gestaoOsBudgetService } from '../services/GestaoOsBudgetService';
import { buildPainel } from '../lib/gestaoOsPainel';

/**
 * Painel operacional e financeiro (req 40). Montado em /gestao-os/painel (já autenticado).
 * Só para quem gerencia, valida ou aprova orçamento, ou tem os Relatórios de Chamados;
 * os números respeitam a abrangência de cada um.
 */
const router = Router();
const REPORTS_KEY = pathToModuleKey('/ponto/sistema-gestao-os/relatorios');
const DATE = /^\d{4}-\d{2}-\d{2}$/;

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw createError('Usuário não autenticado', 401);
    const access = await resolveGestaoOsAccessAllowPersonal({ userId: req.user.id, isAdmin: !!req.user.isAdmin });
    let allowed = isGestaoOsManager(access) || access.canViewAll;
    if (!allowed) {
      const rights = await gestaoOsBudgetService.rights(access);
      allowed =
        rights.canValidate ||
        rights.canApprove ||
        !!(await prisma.userPermission.findFirst({
          where: { userId: access.userId, module: REPORTS_KEY, action: PERMISSION_ACCESS_ACTION, allowed: true },
        }));
    }
    if (!allowed) throw createError('Sem permissão para o painel de indicadores', 403);

    const text = (name: string) => (typeof req.query[name] === 'string' && req.query[name] ? String(req.query[name]) : undefined);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const day = (value: string | undefined, fallback: string) => (value && DATE.test(value) ? value : fallback);
    const toDay = day(text('to'), today);
    const fromDay = day(text('from'), new Date(Date.parse(`${toDay}T12:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10));
    const from = new Date(`${fromDay}T00:00:00.000-03:00`);
    const to = new Date(`${toDay}T23:59:59.999-03:00`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      throw createError('Período inválido: a data inicial deve ser anterior à final', 400);
    }

    res.json({
      success: true,
      data: await buildPainel(access, {
        from,
        to,
        unitId: text('unitId'),
        costCenterId: text('costCenterId'),
        contractId: text('contractId'),
        buildingId: text('buildingId'),
        providerId: text('providerId'),
        status: text('status'),
      }),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
