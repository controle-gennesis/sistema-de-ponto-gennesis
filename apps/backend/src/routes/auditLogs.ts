import { Router, Response, NextFunction } from 'express';
import type { Prisma } from '@prisma/client';
import { pathToModuleKey } from '@sistema-ponto/permission-modules';
import { authenticate, AuthRequest } from '../middleware/auth';
import { requireModuleAccess } from '../middleware/permissionAuth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { enrichTimelineRefs, entityLabel, resolveTimelineRef } from '../lib/auditLog';
import { auditDetails } from '../controllers/UserActivityController';

/**
 * Consulta de auditoria: só leitura. Não existe rota para alterar ou apagar registros.
 */
const router = Router();
export const AUDIT_MODULE_KEY = pathToModuleKey('/ponto/auditoria');
router.use(authenticate);
router.use(requireModuleAccess(AUDIT_MODULE_KEY));

const MODULES: Record<string, string[]> = {
  'Gestão de OS': ['GestaoOsWorkOrder', 'GestaoOsProvider', 'GestaoOsBudget', 'GestaoOsBudgetEvent', 'GestaoOsApprovalLimit'],
  Contratos: ['Contract', 'ContractCommitment', 'ContractCommitmentMovement', 'ContractAddendum', 'ContractAnnualValue', 'ContractBilling', 'ContractWeeklyProduction', 'Pleito', 'DemandSheetApproval'],
  Suprimentos: [
    'MaterialRequest', 'MaterialRequestItem', 'MaterialRequestComment', 'PurchaseOrder', 'PurchaseOrderItem',
    'PurchaseOrderComment', 'PurchaseOrderInvoiceNumber', 'Supplier', 'ConstructionMaterial', 'EngineeringMaterial',
    'MaterialCategory', 'StockMovement', 'StockShortfall'
  ],
  Financeiro: [
    'FinancialControlEntry', 'ExtratoCaixaAjuste', 'ReceitaFinanceira', 'RepasseFinanceiro', 'EspelhoNfMirror',
    'EspelhoNfServiceProvider', 'EspelhoNfServiceTaker', 'EspelhoNfTaxCode', 'EspelhoNfBankAccount',
    'ControleGeralTetoOrcamentario', 'CostCenter', 'CompanySettings'
  ],
  'Licitações e jurídico': ['Licitacao', 'LicitacaoDocumento', 'LicitacaoOrcamento', 'JuridicoProcesso', 'JuridicoProcessoAnexo', 'JuridicoProcessoComprovante'],
  Documentos: ['DriveFolder', 'DriveFile'],
  'Pessoal e ponto': [
    'User', 'Employee', 'TimeRecord', 'Vacation', 'Overtime', 'MedicalCertificate', 'PointCorrectionRequest',
    'PointCorrectionComment', 'SalaryAdjustment', 'SalaryDiscount', 'DpRequest', 'Holiday', 'PayrollStatus', 'AsoTipo'
  ],
  'Acessos e permissões': ['UserPermission', 'UserContractPermission', 'UserDpApprovalContract', 'PositionPermissionTemplate', 'FluigWorkflowApproverViewer', 'PasswordResetToken'],
  Projetos: ['Project', 'ResponsavelTecnico', 'ControleAnuidade', 'ControlePagamentoArt']
};
const ALL_LISTED = Object.values(MODULES).flat();
const ACTION_LABEL: Record<string, string> = {
  CREATE: 'Inclusão',
  UPDATE: 'Alteração',
  DELETE: 'Exclusão',
  APPROVE: 'Aprovação',
  REJECT: 'Rejeição',
  DENIED: 'Acesso negado'
};

/** Impersonações antigas foram gravadas como "criar funcionário"; aqui aparecem pelo que são. */
const IMPERSONATION_TYPES = ['impersonate', 'stop_impersonate', 'impersonated_by'];
const IMPERSONATION_VALUE: Record<string, string> = {
  impersonate: 'Impersonação iniciada',
  stop_impersonate: 'Impersonação encerrada',
  impersonated_by: 'Acesso feito por administrador'
};
const DETAIL_LABEL: Record<string, string> = {
  type: 'Tipo',
  adminName: 'Administrador',
  targetName: 'Funcionário acessado',
  adminUserId: 'ID do administrador',
  targetUserId: 'ID do funcionário acessado'
};
function isImpersonation(newData: unknown): boolean {
  const type = (newData as { type?: unknown } | null)?.type;
  return typeof type === 'string' && IMPERSONATION_TYPES.includes(type);
}

function moduleOf(entity: string): string {
  for (const [name, list] of Object.entries(MODULES)) if (list.includes(entity)) return name;
  return 'Outros';
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

async function buildWhere(query: Record<string, unknown>): Promise<Prisma.AuditLogWhereInput> {
  const and: Prisma.AuditLogWhereInput[] = [];
  const from = str(query.from);
  const to = str(query.to);
  if (from) and.push({ createdAt: { gte: new Date(`${from}T00:00:00-03:00`) } });
  if (to) and.push({ createdAt: { lte: new Date(`${to}T23:59:59.999-03:00`) } });

  const action = str(query.action);
  if (action === 'IMPERSONATION') {
    and.push({ OR: IMPERSONATION_TYPES.map((type) => ({ newData: { path: ['type'], equals: type } })) });
  } else if (action) {
    and.push({ action });
  }

  const moduleName = str(query.module);
  if (moduleName === 'Outros') and.push({ entity: { notIn: ALL_LISTED } });
  else if (moduleName && MODULES[moduleName]) and.push({ entity: { in: MODULES[moduleName] } });

  const userName = str(query.user);
  const unit = str(query.unit);
  if (userName || unit) {
    const users = await prisma.user.findMany({
      where: {
        ...(userName ? { name: { contains: userName, mode: 'insensitive' } } : {}),
        ...(unit
          ? {
              employee: {
                OR: [
                  { costCenter: { contains: unit, mode: 'insensitive' } },
                  { department: { contains: unit, mode: 'insensitive' } }
                ]
              }
            }
          : {})
      },
      select: { id: true },
      take: 2000
    });
    and.push({ userId: { in: users.map((u) => u.id) } });
  }

  const tx = str(query.transactionId);
  if (tx) and.push({ OR: [{ id: tx }, { entityId: tx }] });

  const q = str(query.q);
  if (q) {
    and.push({
      OR: [
        { summary: { contains: q, mode: 'insensitive' } },
        { entityId: q },
        { newData: { path: ['timelineRef'], string_contains: q } },
        { oldData: { path: ['timelineRef'], string_contains: q } }
      ]
    });
  }
  return and.length ? { AND: and } : {};
}

async function loadRows(where: Prisma.AuditLogWhereInput, skip: number, take: number) {
  const rows = await prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take });
  const userIds = [...new Set(rows.map((r) => r.userId).filter((v): v is string => Boolean(v)))];
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true, employee: { select: { costCenter: true, department: true } } }
      })
    : [];
  const userMap = new Map(users.map((u) => [u.id, u]));
  const refs = await enrichTimelineRefs(rows);
  return rows.map((row) => {
    const user = row.userId ? userMap.get(row.userId) : undefined;
    const impersonation = isImpersonation(row.newData);
    return {
      id: row.id,
      at: row.createdAt.toISOString(),
      userId: row.userId,
      userName: user?.name ?? null,
      unit: user?.employee?.costCenter || user?.employee?.department || null,
      module: moduleOf(row.entity),
      entity: impersonation ? 'Impersonação' : entityLabel(row.entity),
      entityId: row.entityId,
      reference:
        resolveTimelineRef(row.action, row.newData, row.oldData) ||
        (row.entityId ? refs.get(`${row.entity}:${row.entityId}`) : null) ||
        null,
      action: row.action,
      actionLabel: impersonation ? 'Impersonação' : (ACTION_LABEL[row.action] ?? row.action),
      summary: row.summary,
      details: auditDetails(row.oldData, row.newData).map((d) => ({
        ...d,
        label: DETAIL_LABEL[d.label] ?? d.label,
        ...(impersonation && d.label === 'type' && d.to ? { to: IMPERSONATION_VALUE[d.to] ?? d.to } : {})
      })),
      ipAddress: row.ipAddress
    };
  });
}

router.get('/meta', (_req: AuthRequest, res: Response) => {
  res.json({
    success: true,
    data: {
      modules: [...Object.keys(MODULES), 'Outros'],
      actions: [
        ...Object.entries(ACTION_LABEL).map(([value, label]) => ({ value, label })),
        { value: 'IMPERSONATION', label: 'Impersonação' }
      ]
    }
  });
});

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const where = await buildWhere(req.query as Record<string, unknown>);
    const [total, data] = await Promise.all([
      prisma.auditLog.count({ where }),
      loadRows(where, (page - 1) * limit, limit)
    ]);
    res.json({ success: true, data, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
  } catch (error) {
    next(error);
  }
});

router.get('/export', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const where = await buildWhere(req.query as Record<string, unknown>);
    const total = await prisma.auditLog.count({ where });
    if (total > 20000) throw createError('Muitos registros. Restrinja o período ou os filtros (máx. 20.000).', 400);
    const rows = await loadRows(where, 0, 20000);
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const header = [
      'Data/hora', 'Usuário', 'Unidade', 'Módulo', 'Objeto', 'Referência', 'Operação', 'Descrição',
      'Antes', 'Depois', 'ID do evento', 'ID do registro', 'IP'
    ];
    const lines = rows.map((r) =>
      [
        new Date(r.at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
        r.userName, r.unit, r.module, r.entity, r.reference, r.actionLabel, r.summary,
        r.details.filter((d) => d.from !== undefined).map((d) => `${d.label}: ${d.from}`).join('; '),
        r.details.map((d) => `${d.label}: ${d.to}`).join('; '),
        r.id, r.entityId, r.ipAddress
      ].map(cell).join(';')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="auditoria.csv"');
    res.send('\uFEFF' + [header.map(cell).join(';'), ...lines].join('\r\n'));
  } catch (error) {
    next(error);
  }
});

export default router;
