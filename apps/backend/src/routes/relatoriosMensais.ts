import { Router, Response, NextFunction } from 'express';
import {
  pathToModuleKey,
  PERMISSION_ACCESS_ACTION,
  PERMISSION_MODULE_CRUD_ACTIONS,
} from '@sistema-ponto/permission-modules';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { getContractAccessForUser } from '../lib/contractAccess';
import { ReuniaoService } from '../services/ReuniaoService';

/**
 * Métricas → Relatórios mensais: planilha com as respostas dos relatórios mensais
 * (aba Reuniões dos contratos). Somente leitura.
 */
export const RELATORIOS_MENSAIS_MODULE_KEY = pathToModuleKey('/ponto/metricas/relatorios-mensais');

async function assertAcessoRelatoriosMensais(req: AuthRequest): Promise<void> {
  if (!req.user?.id) throw createError('Usuário não autenticado', 401);
  if (req.user.isAdmin) return;
  const row = await prisma.userPermission.findFirst({
    where: {
      userId: req.user.id,
      module: RELATORIOS_MENSAIS_MODULE_KEY,
      allowed: true,
      action: { in: [PERMISSION_ACCESS_ACTION, ...PERMISSION_MODULE_CRUD_ACTIONS] },
    },
    select: { id: true },
  });
  if (!row) throw createError('Você não tem permissão para acessar os Relatórios mensais', 403);
}

const service = new ReuniaoService();
const router = Router();
router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcessoRelatoriosMensais(req);
    const access = await getContractAccessForUser(req.user!.id, req.user!.isAdmin);
    if (access.filter === 'none') return res.json({ success: true, data: [] });
    const contracts = await prisma.contract.findMany({
      where: access.filter === 'ids' ? { id: { in: access.ids } } : {},
      orderBy: { name: 'asc' },
      select: { id: true, name: true, number: true, costCenter: { select: { code: true } } },
    });
    const data = await service.listMensalRespostas(contracts);
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
});

export default router;
