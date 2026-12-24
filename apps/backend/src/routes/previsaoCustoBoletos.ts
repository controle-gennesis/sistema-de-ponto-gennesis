import { Router, Response, NextFunction } from 'express';
import {
  pathToModuleKey,
  PERMISSION_ACCESS_ACTION,
  PERMISSION_MODULE_CRUD_ACTIONS,
} from '@sistema-ponto/permission-modules';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { todayBrasilia } from '../lib/contractCommitments';

/**
 * Controladoria → Previsão de Custo em Boletos: boletos ainda não pagos do Controle de Boletos
 * (Suprimentos), vencidos e a vencer. Somente leitura.
 * Mesma regra de status do Controle de Boletos: confirmado pelo técnico = pago (fica de fora);
 * senão vencido se o vencimento já passou; senão a vencer.
 * Módulo da diretoria: quem tem a permissão vê todos os boletos (sem filtro por centro de custo).
 */
export const PREVISAO_CUSTO_BOLETOS_MODULE_KEY = pathToModuleKey('/ponto/metricas/previsao-custo-boletos');

const NO_MANAGER = 'NÃO DEFINIDO';

async function assertAcesso(req: AuthRequest): Promise<void> {
  if (!req.user?.id) throw createError('Usuário não autenticado', 401);
  if (req.user.isAdmin) return;
  const row = await prisma.userPermission.findFirst({
    where: {
      userId: req.user.id,
      module: PREVISAO_CUSTO_BOLETOS_MODULE_KEY,
      allowed: true,
      action: { in: [PERMISSION_ACCESS_ACTION, ...PERMISSION_MODULE_CRUD_ACTIONS] },
    },
    select: { id: true },
  });
  if (!row) throw createError('Você não tem permissão para acessar a Previsão de Custo em Boletos', 403);
}

/** Boletos não pagos do Controle de Boletos (usado também pelo Controladoria Gennesis). */
export async function carregarBoletosEmAberto() {
  const hoje = todayBrasilia();
  const [rows, managers] = await Promise.all([
    prisma.boletoControlEntry.findMany({
      where: { technicalConfirmed: false },
      orderBy: [{ dueDate: 'asc' }, { displayNumber: 'asc' }],
      select: {
        id: true,
        displayNumber: true,
        polo: true,
        supplierName: true,
        costCenterName: true,
        ocNumber: true,
        idMov: true,
        value: true,
        nfNumber: true,
        paymentCondition: true,
        dueDate: true,
        notes: true,
      },
    }),
    prisma.boletoControlManager.findMany({ select: { costCenterName: true, managerName: true } }),
  ]);
  const gestor = new Map(managers.map((m) => [m.costCenterName, m.managerName]));

  const boletos = rows.map((r) => {
    const vencimento = r.dueDate ? r.dueDate.toISOString().slice(0, 10) : null;
    return {
      id: r.id,
      numero: r.displayNumber,
      polo: r.polo || '',
      fornecedor: r.supplierName || '',
      centroCusto: r.costCenterName || '',
      gestor: (r.costCenterName && gestor.get(r.costCenterName)) || NO_MANAGER,
      oc: r.ocNumber || '',
      idMov: r.idMov || '',
      valor: r.value != null ? Number(r.value) : 0,
      nf: r.nfNumber || '',
      condicaoPagamento: r.paymentCondition || '',
      vencimento,
      observacao: r.notes || '',
      status: vencimento && vencimento < hoje ? ('VENCIDO' as const) : ('A_VENCER' as const),
    };
  });

  return { hoje, boletos };
}

const router = Router();
router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    return res.json({ success: true, data: await carregarBoletosEmAberto() });
  } catch (error) {
    return next(error);
  }
});

export default router;
