import { Router, Response, NextFunction } from 'express';
import {
  pathToModuleKey,
  PERMISSION_ACCESS_ACTION,
  PERMISSION_MODULE_CRUD_ACTIONS,
} from '@sistema-ponto/permission-modules';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import {
  agendaPagamentosAtualizando,
  atualizarAgendaPagamentos,
  obterAgendaPagamentos,
} from '../services/AgendaPagamentosService';

/**
 * Agenda de Pagamentos — SOMENTE CONSULTA. Não existe (nem deve existir) rota que grave no TOTVS ou no Fluig.
 * POST /atualizar só relê a consulta CONTASAPAGAR e guarda a cópia no Conecta.
 */
export const AGENDA_PAGAMENTOS_MODULE_KEY = pathToModuleKey('/ponto/metricas/agenda-pagamentos');

async function assertAcessoAgendaPagamentos(req: AuthRequest): Promise<void> {
  if (!req.user?.id) throw createError('Usuário não autenticado', 401);
  if (req.user.isAdmin) return;
  const row = await prisma.userPermission.findFirst({
    where: {
      userId: req.user.id,
      module: AGENDA_PAGAMENTOS_MODULE_KEY,
      allowed: true,
      action: { in: [PERMISSION_ACCESS_ACTION, ...PERMISSION_MODULE_CRUD_ACTIONS] },
    },
    select: { id: true },
  });
  if (!row) throw createError('Você não tem permissão para acessar a Agenda de Pagamentos', 403);
}

const router = Router();
router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcessoAgendaPagamentos(req);
    const snap = await obterAgendaPagamentos();
    res.json({ success: true, data: { ...snap, atualizando: agendaPagamentosAtualizando() } });
  } catch (error) {
    next(error);
  }
});

router.post('/atualizar', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcessoAgendaPagamentos(req);
    const usuario = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
    try {
      const snap = await atualizarAgendaPagamentos('manual', usuario?.name ?? null);
      res.json({ success: true, data: { ...snap, atualizando: false } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw createError(`Não foi possível consultar as contas a pagar no TOTVS: ${msg}`, 502);
    }
  } catch (error) {
    next(error);
  }
});

export default router;
