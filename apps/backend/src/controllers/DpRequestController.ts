import { Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { PERMISSION_ACCESS_ACTION, pathToModuleKey } from '@sistema-ponto/permission-modules';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { createError } from '../middleware/errorHandler';
import { isConcurrentUpdateConflict, CONCURRENT_UPDATE_CONFLICT_MESSAGE } from '../lib/prismaConflict';
import {
  assertCanAttachCostCenterToDpRequest,
  assertCanAttachContractToDpRequest,
  assertManagerCanApproveDpRequest,
  getDpManagerApprovalVisibilityWhere,
  getDpRequestViewCostCenterIds,
  isSensitiveDpRequestType,
  userMayCreateSensitiveDpRequest,
} from '../lib/dpApprovalAccess';
import {
  parseDpRequestDetails,
  isAccountingDirectRequestType,
  ACCOUNTING_DIRECT_REQUEST_TYPES,
} from '../lib/dpRequestDetails';
import {
  isAdmTstDpRequestType,
  isDepartamentoPessoalSector,
  admTstManagerApprovalExclusionWhere,
  admTstOnlyWhere,
  ADM_TST_FEEDBACK_NEXT_STATUSES,
  ADM_TST_MAY_ACT_STATUSES,
} from '../lib/dpRequestAdmTst';
import { assertUserCanManageDpRequest } from '../lib/dpApprovalAccess';
import {
  createDpContabilidadeFromConcludedInterna,
  createDpContabilidadeFromDirectInterna,
  deleteStoredAccountingAttachments,
  dpRequestGoesToAccounting,
  findDpRequestIdsLinkedToAccounting,
  storeAccountingAttachments,
} from '../lib/dpContabilidadeFromInterna';
import {
  getDpApprovalNotifyUserIds,
  notifyApprovalDecisionWhatsApp,
  notifyNewPendingApprovalWhatsApp,
  notifyRequesterApprovedWhatsApp,
  notifyRequesterCancelledWhatsApp,
} from '../lib/approvalWhatsAppNotify';
import { notifyManagersNewDpRequest } from '../lib/dpRequestMessages';

const DP_REQUEST_TYPES = [
  'ADMISSAO',
  'ADVERTENCIA_SUSPENSAO',
  'ALTERACAO_FUNCAO_SALARIO',
  'ATESTADO_MEDICO',
  'BENEFICIOS_VIAGEM',
  'FERIAS',
  'HORA_EXTRA',
  'OUTRAS_SOLICITACOES',
  'RESCISAO',
  'RETIFICACAO_ALOCACAO',
  'ADM_VIAGENS',
  'ADM_EPI_FARDAMENTO',
  'ADM_MANUTENCAO_ESCRITORIO',
  'ADM_MATERIAL_ESCRITORIO',
  'ADM_MATERIAL_LIMPEZA',
  'ADM_INFORMATICA',
  'ADM_TREINAMENTOS_NR',
  'ADM_ASOS',
  'ADM_OUTROS',
  'CONVENCAO_COLETIVA',
  'FECHAMENTO_FOLHA',
  'IMPOSTOS_ENCARGOS',
  'REALOCACAO_COLABORADOR',
  'RETIFICACAO_RECALCULO',
  'SOLICITACAO_GERAL',
  'CONTAB_ADMISSAO',
  'CONTAB_AFASTAMENTO',
  'CONTAB_ATESTADO',
  'CONTAB_ALTERACAO_FUNCAO',
  'CONTAB_ALTERACAO_SALARIAL',
  'CONTAB_FERIAS',
  'CONTAB_RESCISAO',
] as const;

const createDpRequestSchema = z.object({
  urgency: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  requestType: z.enum(DP_REQUEST_TYPES),

  /** Prazo desejado para retorno/acompanhamento pelo DP (independe das datas de período em férias, atestado etc.). */
  prazoInicio: z.string().min(1).optional(),
  prazoFim: z.string().min(1).optional(),
  contractId: z.string().min(1).optional(),
  costCenterId: z.string().min(1).optional(),

  // Persistimos para histórico (mesmo que possamos derivar do centro de custo depois).
  company: z.string().min(1).optional(),
  polo: z.string().min(1).optional(),

  details: z.unknown().optional(),
}).refine((data) => Boolean(data.costCenterId || data.contractId || data.requestType === 'CONTAB_ATESTADO'), {
  message: 'Selecione o contrato',
  path: ['costCenterId'],
});

const approveDpRequestSchema = z.object({
  /** Vazio é permitido (aprovação sem observação). */
  comment: z.string().optional().transform((s) => (typeof s === 'string' ? s.trim() : '')),
  isInternal: z.boolean().default(false), // Mantemos por compatibilidade futura.
});

const rejectDpRequestSchema = z
  .object({
    cancellationReason: z.string().optional(),
    /** Compatibilidade: aceita `comment` legado como motivo. */
    comment: z.string().optional(),
  })
  .transform((data) => ({
    cancellationReason: (data.cancellationReason ?? data.comment ?? '').trim(),
  }))
  .refine((data) => data.cancellationReason.length > 0, {
    message: 'Informe o motivo do cancelamento',
    path: ['cancellationReason'],
  });

const DP_FEEDBACK_NEXT_STATUSES = [
  'PENDING_DP',
  'IN_REVIEW_DP',
  'IN_FINANCEIRO',
  'IN_ACCOUNTING',
  'WAITING_RETURN',
  'WAITING_RETURN_ADM_TST',
  'WAITING_RETURN_ENGINEERING',
  'CONCLUDED',
  'CANCELLED',
] as const;

const FEEDBACK_NEXT_STATUSES = [
  ...DP_FEEDBACK_NEXT_STATUSES,
  ...ADM_TST_FEEDBACK_NEXT_STATUSES.filter(
    (status) => !(DP_FEEDBACK_NEXT_STATUSES as readonly string[]).includes(status)
  ),
] as const;

const feedbackDpRequestSchema = z
  .object({
    feedback: z.string().min(1),
    nextStatus: z.enum(FEEDBACK_NEXT_STATUSES),
    /** Texto extra ao concluir (se vazio, usa `feedback` como comentário de conclusão). */
    conclusionComment: z.string().optional(),
    responsibleNote: z.string().optional(),
    cancellationReason: z.string().optional(),
    /** Só na conclusão de Hora Extra: como foi atendida. */
    resultado: z.enum(['PAGO_FINANCEIRO', 'CREDITADO_BANCO']).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.nextStatus === 'CANCELLED' && !(data.cancellationReason || '').trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Informe o motivo do cancelamento',
        path: ['cancellationReason'],
      });
    }
  });

const requesterReturnSchema = z.object({
  comment: z.string().min(1, 'Informe o retorno para o DP'),
});

function toDate(input: string, fieldName: string): Date {
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw createError(`Data inválida em ${fieldName}`, 400);
  }
  return d;
}

/** Prazo de acompanhamento pelo DP: só usa datas enviadas no payload; não replica período de férias/atestado. */
function computePrazos(prazoInicioRaw?: string, prazoFimRaw?: string): { prazoInicio: Date; prazoFim: Date } {
  if (prazoInicioRaw && prazoFimRaw) {
    const a = toDate(prazoInicioRaw, 'prazoInicio');
    const b = toDate(prazoFimRaw, 'prazoFim');
    if (b < a) throw createError('Prazo - fim deve ser posterior ao prazo - início', 400);
    return { prazoInicio: a, prazoFim: b };
  }

  const today = new Date();
  const end = new Date(today);
  end.setDate(end.getDate() + 7);
  return { prazoInicio: today, prazoFim: end };
}

type DpStatusHistoryEntry = {
  at: string;
  status: string;
  note?: string;
  actorUserId?: string;
  actorName?: string;
};

async function getUserDisplayName(userId: string): Promise<string> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, email: true },
  });
  if (!u) return userId;
  const n = (u.name || '').trim();
  return n || u.email || userId;
}

type StatusTransitionMeta = {
  note?: string | null;
  actorUserId?: string;
  actorName?: string | null;
};

/** Acrescenta transição ao histórico (e reconstrói linha base se o registro for antigo). */
function appendStatusTransition(
  row: {
    createdAt: Date;
    updatedAt: Date;
    managerApprovedAt: Date | null;
    status: string;
  },
  existing: unknown,
  nextStatus: string,
  meta?: StatusTransitionMeta
): Prisma.InputJsonValue {
  let list: DpStatusHistoryEntry[] = Array.isArray(existing)
    ? (existing as unknown[]).filter(
        (e): e is DpStatusHistoryEntry =>
          e !== null &&
          typeof e === 'object' &&
          typeof (e as DpStatusHistoryEntry).at === 'string' &&
          typeof (e as DpStatusHistoryEntry).status === 'string'
      )
    : [];
  if (list.length === 0) {
    list.push({ at: row.createdAt.toISOString(), status: 'WAITING_MANAGER' });
    if (row.managerApprovedAt) {
      list.push({ at: row.managerApprovedAt.toISOString(), status: 'PENDING_DP' });
    }
  }
  const last = list[list.length - 1];
  if (!last || last.status !== row.status) {
    list.push({ at: row.updatedAt.toISOString(), status: row.status });
  }
  const at = new Date().toISOString();
  const entry: DpStatusHistoryEntry = { at, status: nextStatus };
  if (meta?.note != null && String(meta.note).trim()) {
    entry.note = String(meta.note).trim();
  }
  if (meta?.actorUserId) {
    entry.actorUserId = meta.actorUserId;
  }
  if (meta?.actorName != null && String(meta.actorName).trim()) {
    entry.actorName = String(meta.actorName).trim();
  }
  list.push(entry);
  return list as unknown as Prisma.InputJsonValue;
}

type DpContractSummary = { id: string; number: string; name: string };
type DpCostCenterSummary = {
  id: string;
  name: string;
  code: string;
  company: string | null;
  polo: string | null;
};

function approverNameFromStatusHistory(history: unknown): string | null {
  if (!Array.isArray(history)) return null;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const entry = history[i] as { status?: unknown; actorName?: unknown };
    if (
      entry &&
      typeof entry === 'object' &&
      (entry.status === 'PENDING_DP' || entry.status === 'IN_REVIEW_DP') &&
      typeof entry.actorName === 'string' &&
      entry.actorName.trim()
    ) {
      return entry.actorName.trim();
    }
  }
  return null;
}

/**
 * Anexos antigos ficam em Base64 dentro de `details` (até ~22 MB cada). Na lista da fila isso gerava
 * respostas gigantes e o timeout de 30 s do navegador. Aqui o Base64 sai da lista; o conteúdo completo
 * vem do detalhe da solicitação aberta (rota /:id/detalhes).
 */
function stripInlineAttachmentData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripInlineAttachmentData);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'dataBase64' && typeof v === 'string' && v.length > 2000) {
        out[k] = '';
        out.inlineDataOmitted = true;
      } else {
        out[k] = stripInlineAttachmentData(v);
      }
    }
    return out;
  }
  return value;
}

/** Ids de colaboradores citados nos detalhes (itens com employeeId/employeeIds, ou no formato antigo plano). */
function collectDetailsEmployeeIds(details: unknown): string[] {
  const ids: string[] = [];
  const push = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    const row = o as Record<string, unknown>;
    if (typeof row.employeeId === 'string' && row.employeeId) ids.push(row.employeeId);
    if (Array.isArray(row.employeeIds)) {
      for (const v of row.employeeIds) if (typeof v === 'string' && v) ids.push(v);
    }
  };
  if (!details || typeof details !== 'object') return ids;
  push(details);
  for (const v of Object.values(details as Record<string, unknown>)) {
    if (Array.isArray(v)) v.forEach(push);
  }
  return ids;
}

/** Acrescenta `colaboradoresNomes`: quem é o colaborador de cada solicitação (HE, atestado etc.), para as listas. */
async function attachColaboradoresNomes<T extends { details?: unknown }>(
  rows: T[]
): Promise<(T & { colaboradoresNomes: string[] })[]> {
  const idsByRow = rows.map((r) => [...new Set(collectDetailsEmployeeIds(r.details))]);
  const all = [...new Set(idsByRow.flat())];
  const names = new Map<string, string>();
  if (all.length) {
    const emps = await prisma.employee.findMany({
      where: { id: { in: all } },
      select: { id: true, user: { select: { name: true } } },
    });
    for (const e of emps) names.set(e.id, (e.user?.name || '').trim());
  }
  return rows.map((r, i) => ({
    ...r,
    colaboradoresNomes: idsByRow[i].map((id) => names.get(id)).filter((n): n is string => !!n),
  }));
}

async function attachDpContractSummaries<
  T extends {
    contractId: string | null;
    costCenterId?: string | null;
    managerApprovedBy?: string | null;
    statusHistory?: unknown;
    details?: unknown;
  },
>(
  rows: T[]
): Promise<
  (T & {
    contract: DpContractSummary | null;
    costCenter: DpCostCenterSummary | null;
    managerApprovedByName: string | null;
    colaboradoresNomes: string[];
  })[]
> {
  const contractIds = [...new Set(rows.map((r) => r.contractId).filter((id): id is string => !!id))];
  const costCenterIds = [
    ...new Set(rows.map((r) => r.costCenterId).filter((id): id is string => !!id)),
  ];

  const approverIds = [
    ...new Set(rows.map((r) => r.managerApprovedBy).filter((id): id is string => !!id)),
  ];

  const [contracts, costCenters, approvers] = await Promise.all([
    contractIds.length
      ? prisma.contract.findMany({
          where: { id: { in: contractIds } },
          select: { id: true, number: true, name: true, costCenterId: true },
        })
      : Promise.resolve([]),
    costCenterIds.length
      ? prisma.costCenter.findMany({
          where: { id: { in: costCenterIds } },
          select: { id: true, name: true, code: true, company: true, polo: true },
        })
      : Promise.resolve([]),
    approverIds.length
      ? prisma.user.findMany({
          where: { id: { in: approverIds } },
          select: { id: true, name: true, email: true },
        })
      : Promise.resolve([]),
  ]);

  const approverNameById = new Map(
    approvers.map((u) => [u.id, (u.name || '').trim() || u.email || u.id])
  );

  const contractById = new Map(contracts.map((c) => [c.id, c]));
  const extraCcIds = contracts
    .map((c) => c.costCenterId)
    .filter((id): id is string => !!id && !costCenterIds.includes(id));
  const extraCenters =
    extraCcIds.length > 0
      ? await prisma.costCenter.findMany({
          where: { id: { in: extraCcIds } },
          select: { id: true, name: true, code: true, company: true, polo: true },
        })
      : [];
  const centerById = new Map(
    [...costCenters, ...extraCenters].map((c) => [
      c.id,
      {
        id: c.id,
        name: c.name,
        code: c.code,
        company: c.company ?? null,
        polo: c.polo ?? null,
      },
    ])
  );

  const withNames = await attachColaboradoresNomes(rows);
  return withNames.map((r) => {
    const contract = r.contractId
      ? contractById.get(r.contractId)
        ? {
            id: contractById.get(r.contractId)!.id,
            number: contractById.get(r.contractId)!.number,
            name: contractById.get(r.contractId)!.name,
          }
        : null
      : null;
    const ccId = r.costCenterId || (r.contractId ? contractById.get(r.contractId)?.costCenterId : null);
    const fromUser = r.managerApprovedBy ? approverNameById.get(r.managerApprovedBy) ?? null : null;
    return {
      ...r,
      contract,
      costCenter: ccId ? centerById.get(ccId) ?? null : null,
      managerApprovedByName: fromUser || approverNameFromStatusHistory(r.statusHistory),
    };
  });
}

export class DpRequestController {
  /** Contratos ativos (via centro de custo) para o formulário de solicitação geral. */
  async getEligibleContracts(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const contracts = await prisma.contract.findMany({
        where: { costCenter: { isActive: true } },
        select: {
          id: true,
          name: true,
          number: true,
          costCenterId: true,
          costCenter: {
            select: { company: true, polo: true, name: true, code: true },
          },
        },
        orderBy: { name: 'asc' },
        take: 2000,
      });

      const data = contracts.map((c) => ({
        id: c.id,
        name: c.name.trim() || c.number,
        number: c.number,
        costCenterId: c.costCenterId,
        costCenter: {
          company: c.costCenter.company ?? null,
          polo: c.costCenter.polo ?? null,
          name: c.costCenter.name ?? null,
          code: c.costCenter.code ?? null,
        },
      }));

      return res.json({ success: true, data });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode && typeof err.statusCode === 'number') {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao listar contratos' });
    }
  }

  /** Centros de custo ativos para o campo «Contrato» das solicitações internas. */
  async getEligibleCostCenters(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const centers = await prisma.costCenter.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          code: true,
          company: true,
          polo: true,
          contracts: { select: { id: true } },
        },
        orderBy: { name: 'asc' },
        take: 2000,
      });

      const data = centers.map((c) => ({
        id: c.id,
        name: c.name.trim() || c.code,
        code: c.code,
        company: c.company ?? null,
        polo: c.polo ?? null,
        contractIds: c.contracts.map((x) => x.id),
      }));

      return res.json({ success: true, data });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode && typeof err.statusCode === 'number') {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao listar centros de custo' });
    }
  }

  /** Quantas solicitações do próprio usuário estão devolvidas para ele (correção/pendência). */
  async getMyReturnPendingCount(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const employee = await prisma.employee.findUnique({
        where: { userId: req.user.id },
        select: { id: true },
      });
      if (!employee) return res.json({ success: true, data: { count: 0 } });
      const count = await prisma.dpRequest.count({
        where: { employeeId: employee.id, status: 'WAITING_RETURN' },
      });
      return res.json({ success: true, data: { count } });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode && typeof err.statusCode === 'number') {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao contar pendências do solicitante' });
    }
  }

  /** Detalhes completos (com anexos) de uma solicitação que aparece em "Minhas solicitações". */
  async getMyRequestDetails(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const employee = await prisma.employee.findUnique({
        where: { userId: req.user.id },
        select: { id: true },
      });
      const viewCostCenterIds = await getDpRequestViewCostCenterIds(req.user.id);
      const row = employee
        ? await prisma.dpRequest.findFirst({
            where: {
              id: String(req.params.id || '').trim(),
              OR: [
                { employeeId: employee.id },
                ...(viewCostCenterIds.length > 0 ? [{ costCenterId: { in: viewCostCenterIds } }] : []),
              ],
            },
            select: { id: true, details: true },
          })
        : null;
      if (!row) return res.status(404).json({ error: 'Solicitação não encontrada' });
      return res.json({ success: true, data: row });
    } catch (e) {
      return res.status(500).json({ error: 'Erro ao buscar detalhes' });
    }
  }

  async getMyRequests(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const employee = await prisma.employee.findUnique({
        where: { userId: req.user.id },
        select: { id: true, department: true, employeeId: true },
      });

      if (!employee) throw createError('Funcionário não encontrado', 404);

      const { status } = req.query;
      const viewCostCenterIds = await getDpRequestViewCostCenterIds(req.user.id);

      const where: Prisma.DpRequestWhereInput = {
        OR: [
          { employeeId: employee.id },
          ...(viewCostCenterIds.length > 0
            ? [{ costCenterId: { in: viewCostCenterIds } }]
            : []),
        ],
      };
      if (status && typeof status === 'string' && status !== 'all') {
        where.status = status as Prisma.DpRequestWhereInput['status'];
      }

      const requests = await prisma.dpRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
      });

      const summarized = await attachDpContractSummaries(requests);

      // Pedidos diretos à Contabilidade cujo envio falhou (sem pedido lá): permite reenviar.
      const directInQueue = requests.filter(
        (r) => r.status === 'IN_ACCOUNTING' && isAccountingDirectRequestType(r.requestType)
      );
      const linked = await findDpRequestIdsLinkedToAccounting(directInQueue.map((r) => r.id));
      const notSent = new Set(directInQueue.filter((r) => !linked.has(r.id)).map((r) => r.id));
      // Sem o Base64 dos anexos (a lista passava de 200 MB); o conteúdo vem em /minhas/:id/detalhes.
      const data = summarized.map((r) => ({
        ...r,
        details: stripInlineAttachmentData(r.details) as typeof r.details,
        contabilidadePendente: notSent.has(r.id),
      }));

      return res.json({ success: true, data });
    } catch (e) {
      return res.status(500).json({ error: 'Erro ao buscar solicitações DP' });
    }
  }

  /**
   * Visão da página Solicitações Contábeis: todos os pedidos diretos à Contabilidade e as solicitações
   * internas finalizadas que seguiram para lá, de qualquer solicitante (o acesso é controlado por permissão).
   */
  async getAccountingRequests(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const requests = await prisma.dpRequest.findMany({
        // Só os pedidos criados direto para a Contabilidade. As solicitações do fluxo do DP que eram enviadas
        // automaticamente ao finalizar não aparecem mais aqui.
        where: { requestType: { in: [...ACCOUNTING_DIRECT_REQUEST_TYPES] } },
        orderBy: { createdAt: 'desc' },
      });

      const summarized = await attachDpContractSummaries(requests);
      const directInQueue = requests.filter(
        (r) => r.status === 'IN_ACCOUNTING' && isAccountingDirectRequestType(r.requestType)
      );
      const linked = await findDpRequestIdsLinkedToAccounting(directInQueue.map((r) => r.id));
      const notSent = new Set(directInQueue.filter((r) => !linked.has(r.id)).map((r) => r.id));

      // Solicitações internas finalizadas pelo DP: situação do pedido ligado na Contabilidade (encerrar / reenviar).
      const sentCandidates = requests.filter(
        (r) =>
          isAccountingDirectRequestType(r.requestType) ||
          (r.status === 'CONCLUDED' && dpRequestGoesToAccounting(r))
      );
      const linkedRows = sentCandidates.length
        ? await prisma.dpContabilidadeRequest.findMany({
            where: { sourceDpRequestId: { in: sentCandidates.map((c) => c.id) } },
            select: { id: true, status: true, accountingDoneAt: true, dpClosedAt: true, sourceDpRequestId: true },
          })
        : [];
      const linkByDp = new Map(
        linkedRows.map((l) => [
          l.sourceDpRequestId,
          {
            id: l.id,
            status: l.status,
            accountingDoneAt: l.accountingDoneAt ? l.accountingDoneAt.toISOString() : null,
            dpClosedAt: l.dpClosedAt ? l.dpClosedAt.toISOString() : null,
          },
        ])
      );
      const sentIds = new Set(sentCandidates.map((c) => c.id));
      const data = (summarized as Array<(typeof summarized)[number] & { id: string; requestType: string }>).map((r) => ({
        ...r,
        // Pedido direto: "pendente de envio" só enquanto está na fila sem pedido ligado (regra de antes).
        contabilidadePendente: isAccountingDirectRequestType(r.requestType)
          ? notSent.has(r.id)
          : sentIds.has(r.id)
            ? !linkByDp.has(r.id)
            : false,
        contabilidade: sentIds.has(r.id) ? (linkByDp.get(r.id) ?? null) : null,
      }));

      return res.json({ success: true, data });
    } catch (e) {
      return res.status(500).json({ error: 'Erro ao buscar solicitações à Contabilidade' });
    }
  }

  /** Quantos pedidos a Contabilidade já concluiu e o DP ainda precisa finalizar (badge do menu e do sino). */
  async getAccountingToCloseCount(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      // Só conta pedidos criados direto para a Contabilidade (os antigos enviados pelo DP não aparecem mais).
      const diretos = await prisma.dpRequest.findMany({
        where: { requestType: { in: [...ACCOUNTING_DIRECT_REQUEST_TYPES] } },
        select: { id: true },
      });
      const count = diretos.length
        ? await prisma.dpContabilidadeRequest.count({
            where: { status: 'CONCLUDED', dpClosedAt: null, sourceDpRequestId: { in: diretos.map((d) => d.id) } },
          })
        : 0;
      return res.json({ success: true, data: { count } });
    } catch (e) {
      return res.status(500).json({ error: 'Erro ao contar pedidos para encerrar' });
    }
  }

  async createRequest(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const { id: actorUserId, email: actorEmail } = req.user;

      const employee = await prisma.employee.findUnique({
        where: { userId: actorUserId },
        include: { user: true },
      });
      if (!employee) throw createError('Funcionário não encontrado', 404);

      const validated = createDpRequestSchema.parse(req.body);

      if (
        validated.requestType === 'ADM_ASOS' &&
        !isDepartamentoPessoalSector(employee.department)
      ) {
        throw createError("ASO's disponível apenas para o setor Departamento Pessoal", 403);
      }

      const isAccountingDirect = isAccountingDirectRequestType(validated.requestType);
      if (
        isAccountingDirect &&
        !req.user.isAdmin &&
        !isDepartamentoPessoalSector(employee.department)
      ) {
        throw createError('Solicitações Contábeis disponíveis apenas para o setor Departamento Pessoal', 403);
      }

      let parsedDetails: Record<string, unknown>;
      try {
        parsedDetails = parseDpRequestDetails(validated.requestType, validated.details);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Detalhes do formulário inválidos';
        return res.status(400).json({ error: msg });
      }

      let costCenter: {
        id: string;
        company: string | null;
        polo: string | null;
        isActive: boolean;
      } | null = null;
      let contract: { id: string } | null = null;

      if (validated.costCenterId) {
        await assertCanAttachCostCenterToDpRequest(req, validated.costCenterId);
        costCenter = await prisma.costCenter.findFirst({
          where: { id: validated.costCenterId, isActive: true },
          select: { id: true, company: true, polo: true, isActive: true },
        });
        if (!costCenter) throw createError('Centro de custo não encontrado', 404);

        if (validated.contractId) {
          const linked = await prisma.contract.findUnique({
            where: { id: validated.contractId },
            select: { id: true, costCenterId: true },
          });
          if (!linked || linked.costCenterId !== costCenter.id) {
            throw createError('Contrato não pertence ao centro de custo selecionado', 400);
          }
          contract = { id: linked.id };
        } else {
          const first = await prisma.contract.findFirst({
            where: { costCenterId: costCenter.id },
            select: { id: true },
          });
          contract = first;
        }
      } else if (validated.contractId) {
        await assertCanAttachContractToDpRequest(req, validated.contractId);
        const found = await prisma.contract.findUnique({
          where: { id: validated.contractId },
          include: { costCenter: true },
        });
        if (!found || !found.costCenter?.isActive) {
          throw createError('Contrato não encontrado', 404);
        }
        contract = { id: found.id };
        costCenter = found.costCenter;
      }

      // Atestados são enviados por empresa: não exigem unidade/contrato.
      if (!costCenter && validated.requestType !== 'CONTAB_ATESTADO') throw createError('Selecione o contrato', 400);
      if (!costCenter && !validated.company) throw createError('Selecione a empresa', 400);

      if (isSensitiveDpRequestType(validated.requestType)) {
        const ok = await userMayCreateSensitiveDpRequest(
          actorUserId,
          req.user.isAdmin,
          contract?.id ?? null,
          costCenter!.id
        );
        if (!ok) {
          throw createError(
            'Somente administradores, equipe que gerencia solicitações DP, quem tem permissão em Controle (criar solicitações restritas) ou gestores autorizados para este contrato podem criar rescisão ou alteração de função/salário.',
            403
          );
        }
      }

      const company = validated.company ?? costCenter?.company ?? '';
      const polo = validated.polo ?? costCenter?.polo ?? '';
      const sectorSolicitante = (employee.department ?? '').trim();
      if (!sectorSolicitante) {
        throw createError('Setor do solicitante não cadastrado no perfil do funcionário', 400);
      }

      const typeLabel: Record<string, string> = {
        ADMISSAO: 'Admissão',
        FERIAS: 'Férias',
        RESCISAO: 'Rescisão',
        ALTERACAO_FUNCAO_SALARIO: 'Alteração de função/salário',
        ADVERTENCIA_SUSPENSAO: 'Medida disciplinar',
        ATESTADO_MEDICO: 'Atestado médico',
        RETIFICACAO_ALOCACAO: 'Retificação de alocação',
        HORA_EXTRA: 'Hora extra',
        BENEFICIOS_VIAGEM: 'Benefícios de viagem',
        OUTRAS_SOLICITACOES: 'Outras solicitações',
        ADM_VIAGENS: 'Viagens',
        ADM_EPI_FARDAMENTO: "EPI's e fardamento",
        ADM_MANUTENCAO_ESCRITORIO: 'Manutenção do escritório',
        ADM_MATERIAL_ESCRITORIO: 'Material de escritório',
        ADM_MATERIAL_LIMPEZA: 'Material de limpeza',
        ADM_INFORMATICA: 'Informática',
        ADM_TREINAMENTOS_NR: "Treinamentos e NR's",
        ADM_ASOS: "ASO's",
        ADM_OUTROS: 'Outros',
        CONVENCAO_COLETIVA: 'Convenção Coletiva / CCT',
        FECHAMENTO_FOLHA: 'Fechamento da Folha',
        IMPOSTOS_ENCARGOS: 'Impostos / Encargos da Folha',
        REALOCACAO_COLABORADOR: 'Realocação de Colaborador',
        RETIFICACAO_RECALCULO: 'Retificação / Recálculo',
        SOLICITACAO_GERAL: 'Solicitação Geral',
        CONTAB_ADMISSAO: 'Admissão',
        CONTAB_AFASTAMENTO: 'Afastamento',
        CONTAB_ATESTADO: 'Atestados',
        CONTAB_ALTERACAO_FUNCAO: 'Alteração de Função',
        CONTAB_ALTERACAO_SALARIAL: 'Alteração Salarial',
        CONTAB_FERIAS: 'Férias',
        CONTAB_RESCISAO: 'Rescisão',
      };
      const isAdmRequest = isAdmTstDpRequestType(validated.requestType);
      const titlePrefix = isAccountingDirect
        ? 'Solicitação Contábil'
        : isAdmRequest
          ? 'Solicitação ADM/TST'
          : 'Solicitação DP';
      const title = `${titlePrefix} · ${typeLabel[validated.requestType] ?? validated.requestType.replace(/_/g, ' ')}`;

      const { prazoInicio, prazoFim } = computePrazos(validated.prazoInicio, validated.prazoFim);

      const DP_DISPLAY_NUMBER_ADVISORY_LOCK = 91827364;
      const createdAtIso = new Date().toISOString();
      const actorName = (employee.user?.name || employee.user?.email || '').trim() || undefined;
      const initialStatus = isAccountingDirect
        ? 'IN_ACCOUNTING'
        : isAdmRequest
          ? 'PENDING_DP'
          : 'WAITING_MANAGER';

      // Anexos do fluxo direto vão para o S3; no banco fica só a referência.
      let storedAttachmentKeys: string[] = [];
      if (isAccountingDirect) {
        const stored = await storeAccountingAttachments(parsedDetails);
        parsedDetails = stored.details;
        storedAttachmentKeys = stored.storedKeys;
      } else if (isAdmRequest) {
        // Administração: anexos opcionais, também gravados no S3 (no banco fica só a referência).
        const stored = await storeAccountingAttachments(parsedDetails, {
          folder: validated.requestType === 'ADM_OUTROS' ? 'dp-adm-outros' : 'dp-adm',
          fileNamePrefix: 'adm-',
        });
        parsedDetails = stored.details;
        storedAttachmentKeys = stored.storedKeys;
      }

      let created: Awaited<ReturnType<typeof prisma.dpRequest.create>>;
      try {
      created = await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${DP_DISPLAY_NUMBER_ADVISORY_LOCK})`);
        // Contabilidade e Solicitações Internas têm cada uma a sua numeração.
        const agg = await tx.dpRequest.aggregate({
          where: { contabDireta: isAccountingDirect },
          _max: { displayNumber: true },
        });
        const nextDisplay = (agg._max.displayNumber ?? 0) + 1;
        return tx.dpRequest.create({
          data: {
            displayNumber: nextDisplay,
            contabDireta: isAccountingDirect,
            employeeId: employee.id,
            urgency: validated.urgency,
            requestType: validated.requestType,
            title,
            sectorSolicitante,
            solicitanteNome: employee.user?.name ?? '',
            solicitanteEmail: employee.user?.email ?? actorEmail,
            prazoInicio,
            prazoFim,
            details: parsedDetails as Prisma.InputJsonValue,
            contractId: contract?.id ?? null,
            costCenterId: costCenter?.id ?? null,
            company: company || null,
            polo: polo || null,
            status: initialStatus,
            statusHistory: [
              {
                at: createdAtIso,
                status: initialStatus,
                actorUserId: actorUserId,
                actorName,
                ...(isAdmRequest
                  ? { note: 'Encaminhada para ADM/TST (sem aprovação do gestor)' }
                  : {}),
                ...(isAccountingDirect
                  ? { note: 'Enviada diretamente à Contabilidade (sem aprovação do gestor)' }
                  : {}),
              },
            ] as Prisma.InputJsonValue,
          },
        });
      });
      } catch (createErr) {
        await deleteStoredAccountingAttachments(storedAttachmentKeys);
        throw createErr;
      }

      if (isAccountingDirect) {
        let contabilidadeError = false;
        try {
          await createDpContabilidadeFromDirectInterna(created, {
            id: actorUserId,
            name: actorName || employee.user?.email || 'Usuário',
          });
        } catch (mirrorErr) {
          contabilidadeError = true;
          console.error('[dp-contabilidade] falha ao enviar solicitação direta:', mirrorErr);
        }
        return res.status(201).json({ success: true, data: created, contabilidadeError });
      }

      if (initialStatus === 'WAITING_MANAGER') {
        const approverIds = await getDpApprovalNotifyUserIds({
          contractId: contract?.id ?? null,
          costCenterId: costCenter!.id,
          isSensitive: isSensitiveDpRequestType(validated.requestType),
          sectorSolicitante,
        });
        // Mesmo padrão do abastecimento: «Solicitação DP #12 (Férias) · Fulano · Contrato: X».
        const contractRow = contract?.id
          ? await prisma.contract.findUnique({
              where: { id: contract.id },
              select: { name: true, number: true },
            })
          : null;
        const contractLabel = contractRow?.name?.trim() || contractRow?.number?.trim() || '—';
        const typeName = typeLabel[validated.requestType] ?? validated.requestType.replace(/_/g, ' ');
        void notifyNewPendingApprovalWhatsApp(
          approverIds,
          `${titlePrefix} #${created.displayNumber} (${typeName}) · Solicitante: ${employee.user?.name ?? 'Funcionário'} · Contrato: ${contractLabel}`
        );
      }

      // Pedido administrativo já nasce na fila de quem gerencia: avisa essa equipe.
      if (initialStatus === 'PENDING_DP') {
        notifyManagersNewDpRequest(created as never, actorUserId);
      }

      return res.status(201).json({ success: true, data: created });
    } catch (e: unknown) {
      if (e instanceof z.ZodError) {
        return res.status(400).json({ error: 'Dados inválidos', details: e.issues });
      }
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode && typeof err.statusCode === 'number') {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao criar solicitação DP' });
    }
  }

  private async listManageQueue(req: AuthRequest, res: Response, scope: 'DP' | 'ADM_TST') {
    if (!req.user) throw createError('Usuário não autenticado', 401);

    const { status } = req.query;
    const andParts: Prisma.DpRequestWhereInput[] = [
      scope === 'ADM_TST' ? admTstOnlyWhere() : admTstManagerApprovalExclusionWhere(),
    ];
    // Gerenciar DP: só após aprovação do gestor (não lista "Aguardando aprovação").
    if (scope === 'DP') {
      andParts.push({ status: { not: 'WAITING_MANAGER' } });
    }
    if (status && typeof status === 'string' && status !== 'all') {
      if (scope === 'DP' && status === 'WAITING_MANAGER') {
        return res.json({ success: true, data: [] });
      }
      andParts.push({
        status: status as Prisma.EnumDpRequestStatusFilter['equals'],
      });
    }

    const where: Prisma.DpRequestWhereInput = { AND: andParts };

    const requests = await prisma.dpRequest.findMany({
      where,
      include: {
        employee: {
          select: {
            costCenter: true,
            user: { select: { name: true, email: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const summarized = await attachDpContractSummaries(
      requests.map((r) => ({ ...r, details: stripInlineAttachmentData(r.details) as typeof r.details }))
    );

    // Finalizadas que deveriam ter ido à Contabilidade e não têm pedido lá (envio falhou).
    let data: Array<(typeof summarized)[number] & { contabilidadePendente?: boolean }> = summarized;
    if (scope === 'DP') {
      const candidates = requests.filter(
        (r) => r.status === 'CONCLUDED' && dpRequestGoesToAccounting(r)
      );
      const linked = await findDpRequestIdsLinkedToAccounting(candidates.map((r) => r.id));
      const pending = new Set(candidates.filter((r) => !linked.has(r.id)).map((r) => r.id));
      data = summarized.map((r) => ({ ...r, contabilidadePendente: pending.has(r.id) }));
      // Pedido ligado na Contabilidade (para o botão "Concluir atendimento da Contabilidade").
      const linkedRows = candidates.length
        ? await prisma.dpContabilidadeRequest.findMany({
            where: { sourceDpRequestId: { in: candidates.map((c) => c.id) } },
            select: { id: true, status: true, accountingDoneAt: true, dpClosedAt: true, sourceDpRequestId: true },
          })
        : [];
      const byDp = new Map(linkedRows.map((l) => [l.sourceDpRequestId, { id: l.id, status: l.status, accountingDoneAt: l.accountingDoneAt ? l.accountingDoneAt.toISOString() : null, dpClosedAt: l.dpClosedAt ? l.dpClosedAt.toISOString() : null }]));
      data = (data as Array<(typeof data)[number] & { id: string }>).map((r) => ({
        ...r,
        contabilidade: isAccountingDirectRequestType(r.requestType) ? null : (byDp.get(r.id) ?? null),
      })) as typeof data;
    }
    return res.json({ success: true, data });
  }

  /** Detalhes completos (com anexos em Base64) de uma solicitação da fila de gerenciamento. */
  private async manageRequestDetails(req: AuthRequest, res: Response, scope: 'DP' | 'ADM_TST') {
    if (!req.user) throw createError('Usuário não autenticado', 401);
    const id = String(req.params.id || '').trim();
    if (!id) throw createError('ID inválido', 400);
    const row = await prisma.dpRequest.findFirst({
      where: {
        AND: [{ id }, scope === 'ADM_TST' ? admTstOnlyWhere() : admTstManagerApprovalExclusionWhere()],
      },
      select: { id: true, details: true },
    });
    if (!row) throw createError('Solicitação não encontrada', 404);
    return res.json({ success: true, data: { id: row.id, details: row.details } });
  }

  async getManageDetailsDp(req: AuthRequest, res: Response) {
    try {
      return await this.manageRequestDetails(req, res, 'DP');
    } catch (e) {
      const err = e as { statusCode?: number; message?: string };
      return res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao buscar detalhes' });
    }
  }

  async getManageDetailsAdmTst(req: AuthRequest, res: Response) {
    try {
      return await this.manageRequestDetails(req, res, 'ADM_TST');
    } catch (e) {
      const err = e as { statusCode?: number; message?: string };
      return res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao buscar detalhes' });
    }
  }

  /** Fila de gerenciamento do Departamento Pessoal (sem solicitações ADM/TST). */
  async getForApproval(req: AuthRequest, res: Response) {
    try {
      return await this.listManageQueue(req, res, 'DP');
    } catch (e) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao buscar solicitações para gerenciamento' });
    }
  }

  /** Fila de gerenciamento ADM/TST. */
  async getForAdmTstManagement(req: AuthRequest, res: Response) {
    try {
      return await this.listManageQueue(req, res, 'ADM_TST');
    } catch (e) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao buscar solicitações ADM/TST' });
    }
  }

  /**
   * Lista solicitações DP que o gestor pode visualizar, filtradas pela fase:
   *  - `PENDING` (padrão): aguardando decisão do gestor (`WAITING_MANAGER`).
   *  - `APPROVED`: já aprovadas pelo gestor (`managerApprovedAt` preenchido).
   *  - `REJECTED`: reprovadas pelo gestor (`managerRejectionReason` preenchido).
   *  - `ALL`: união das três fases acima.
   * O escopo (contratos visíveis ao gestor) é aplicado em todas as fases.
   */
  async getWaitingManagerApprovals(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const visibility = await getDpManagerApprovalVisibilityWhere(req.user.id, req.user.isAdmin);
      if (visibility === null) {
        return res.json({ success: true, data: [], count: 0 });
      }

      const rawPhase = String(req.query.phase ?? 'PENDING').toUpperCase();
      type Phase = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
      const phase: Phase = (['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).includes(
        rawPhase as Phase
      )
        ? (rawPhase as Phase)
        : 'PENDING';

      const phaseFilter: Prisma.DpRequestWhereInput =
        phase === 'PENDING'
          ? { status: 'WAITING_MANAGER' as const }
          : phase === 'APPROVED'
            ? { managerApprovedAt: { not: null } }
            : phase === 'REJECTED'
              ? { managerRejectionReason: { not: null } }
              : {
                  OR: [
                    { status: 'WAITING_MANAGER' as const },
                    { managerApprovedAt: { not: null } },
                    { managerRejectionReason: { not: null } },
                  ],
                };

      const phaseWhere: Prisma.DpRequestWhereInput = {
        AND: [phaseFilter, visibility as Prisma.DpRequestWhereInput, admTstManagerApprovalExclusionWhere()],
      };
      // Só a contagem (cartões da tela): não baixa nem monta as linhas.
      if (String(req.query.countOnly ?? '') === '1') {
        const count = await prisma.dpRequest.count({ where: phaseWhere });
        return res.json({ success: true, count });
      }

      const requests = await prisma.dpRequest.findMany({
        where: phaseWhere,
        include: {
          employee: {
            select: {
              costCenter: true,
              user: { select: { name: true, email: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      const summarized = await attachDpContractSummaries(requests);
      // Sem o Base64 dos anexos: a lista chegava a passar de 100 MB e estourava o tempo do navegador.
      const data = summarized.map((r) => ({
        ...r,
        details: stripInlineAttachmentData(r.details) as typeof r.details,
      }));

      return res.json({ success: true, data });
    } catch (e) {
      return res.status(500).json({ error: 'Erro ao buscar aprovações pendentes do DP' });
    }
  }

  /** Detalhes completos (com anexos) de uma solicitação que o gestor pode ver nas Aprovações. */
  async getApprovalDetails(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const visibility = await getDpManagerApprovalVisibilityWhere(req.user.id, req.user.isAdmin);
      const row =
        visibility === null
          ? null
          : await prisma.dpRequest.findFirst({
              where: {
                AND: [
                  { id: String(req.params.id || '').trim() },
                  visibility as Prisma.DpRequestWhereInput,
                  admTstManagerApprovalExclusionWhere(),
                ],
              },
              select: { id: true, details: true },
            });
      if (!row) return res.status(404).json({ error: 'Solicitação não encontrada' });
      return res.json({ success: true, data: row });
    } catch (e) {
      return res.status(500).json({ error: 'Erro ao buscar detalhes' });
    }
  }

  async approveManager(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const requestId = String(req.params.id || '').trim();
      if (!requestId) throw createError('ID inválido', 400);

      const dpRequest = await prisma.dpRequest.findUnique({ where: { id: requestId } });
      if (!dpRequest) throw createError('Solicitação DP não encontrada', 404);
      if (dpRequest.status !== 'WAITING_MANAGER') {
        throw createError('A solicitação não está aguardando aprovação do gestor', 400);
      }
      if (isAdmTstDpRequestType(dpRequest.requestType)) {
        throw createError('Solicitações ADM/TST não passam por aprovação do gestor', 400);
      }

      await assertManagerCanApproveDpRequest(
        req.user.id,
        req.user.isAdmin,
        dpRequest.requestType,
        dpRequest.contractId,
        dpRequest.costCenterId,
        dpRequest.sectorSolicitante
      );

      const payload = approveDpRequestSchema.parse(req.body);
      const approverName = await getUserDisplayName(req.user.id);

      const updated = await prisma.dpRequest.update({
        // Compare-and-swap: só grava se o status continuar WAITING_MANAGER (o que foi lido e
        // validado acima) — evita que duplo clique/aprovação concorrente sobrescreva uma
        // decisão que já aconteceu nesse meio-tempo. Se não bater, o Prisma lança P2025,
        // tratado no catch abaixo como 409.
        where: { id: requestId, status: 'WAITING_MANAGER' },
        data: {
          status: 'PENDING_DP',
          managerApprovedBy: req.user.id,
          managerApprovedAt: new Date(),
          managerApprovalComment: payload.comment || null,
          managerRejectionReason: null,
          managerRejectionComment: null,
          statusHistory: appendStatusTransition(
            {
              createdAt: dpRequest.createdAt,
              updatedAt: dpRequest.updatedAt,
              managerApprovedAt: dpRequest.managerApprovedAt,
              status: dpRequest.status,
            },
            dpRequest.statusHistory,
            'PENDING_DP',
            {
              note: payload.comment || undefined,
              actorUserId: req.user.id,
              actorName: approverName,
            }
          ),
        },
      });

      const requesterEmployee = await prisma.employee.findUnique({
        where: { id: dpRequest.employeeId },
        select: { userId: true },
      });
      if (requesterEmployee) {
        void notifyRequesterApprovedWhatsApp({
          requesterUserId: requesterEmployee.userId,
          approverUserId: req.user.id,
          subjectLine: updated.title,
        });
      }

      if (dpRequest.costCenterId) {
        const notifyIds = await getDpApprovalNotifyUserIds({
          contractId: dpRequest.contractId,
          costCenterId: dpRequest.costCenterId,
          isSensitive: isSensitiveDpRequestType(dpRequest.requestType),
          sectorSolicitante: dpRequest.sectorSolicitante,
        });
        void notifyApprovalDecisionWhatsApp(
          notifyIds,
          updated.title,
          `Aprovada pelo gestor (${approverName}).`,
          true
        );
      }

      // Aprovada pelo gestor: a solicitação entra na fila de quem gerencia.
      notifyManagersNewDpRequest(updated as never, req.user.id);

      return res.json({ success: true, data: updated });
    } catch (e: unknown) {
      if (isConcurrentUpdateConflict(e)) {
        return res.status(409).json({ error: CONCURRENT_UPDATE_CONFLICT_MESSAGE });
      }
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode && typeof err.statusCode === 'number') {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao aprovar solicitação DP' });
    }
  }

  async rejectManager(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const requestId = String(req.params.id || '').trim();
      if (!requestId) throw createError('ID inválido', 400);

      const dpRequest = await prisma.dpRequest.findUnique({ where: { id: requestId } });
      if (!dpRequest) throw createError('Solicitação DP não encontrada', 404);
      if (dpRequest.status !== 'WAITING_MANAGER') {
        throw createError('A solicitação não está aguardando aprovação do gestor', 400);
      }
      if (isAdmTstDpRequestType(dpRequest.requestType)) {
        throw createError('Solicitações ADM/TST não passam por aprovação do gestor', 400);
      }

      await assertManagerCanApproveDpRequest(
        req.user.id,
        req.user.isAdmin,
        dpRequest.requestType,
        dpRequest.contractId,
        dpRequest.costCenterId,
        dpRequest.sectorSolicitante
      );

      const payload = rejectDpRequestSchema.parse(req.body);
      const rejectionReason = payload.cancellationReason;
      const rejecterName = await getUserDisplayName(req.user.id);

      const updated = await prisma.dpRequest.update({
        where: { id: requestId, status: 'WAITING_MANAGER' },
        data: {
          status: 'CANCELLED',
          managerApprovedBy: null,
          managerApprovedAt: null,
          managerApprovalComment: null,
          managerRejectionReason: rejectionReason,
          managerRejectionComment: null,
          statusHistory: appendStatusTransition(
            {
              createdAt: dpRequest.createdAt,
              updatedAt: dpRequest.updatedAt,
              managerApprovedAt: dpRequest.managerApprovedAt,
              status: dpRequest.status,
            },
            dpRequest.statusHistory,
            'CANCELLED',
            {
              note: rejectionReason,
              actorUserId: req.user.id,
              actorName: rejecterName,
            }
          ),
        },
      });

      const requesterEmployee = await prisma.employee.findUnique({
        where: { id: dpRequest.employeeId },
        select: { userId: true },
      });
      if (requesterEmployee) {
        void notifyRequesterCancelledWhatsApp({
          requesterUserId: requesterEmployee.userId,
          actorUserId: req.user.id,
          subjectLine: updated.title,
        });
      }

      if (dpRequest.costCenterId) {
        const notifyIds = await getDpApprovalNotifyUserIds({
          contractId: dpRequest.contractId,
          costCenterId: dpRequest.costCenterId,
          isSensitive: isSensitiveDpRequestType(dpRequest.requestType),
          sectorSolicitante: dpRequest.sectorSolicitante,
        });
        void notifyApprovalDecisionWhatsApp(
          notifyIds,
          updated.title,
          `Rejeitada pelo gestor (${rejecterName}).`,
          false
        );
      }

      return res.json({ success: true, data: updated });
    } catch (e: unknown) {
      if (e instanceof z.ZodError) {
        return res.status(400).json({ error: 'Dados inválidos', details: e.issues });
      }
      if (isConcurrentUpdateConflict(e)) {
        return res.status(409).json({ error: CONCURRENT_UPDATE_CONFLICT_MESSAGE });
      }
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode && typeof err.statusCode === 'number') {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao rejeitar solicitação DP' });
    }
  }

  /**
   * Cancelamento administrativo — permite cancelar mesmo depois da aprovação do gestor
   * (ou em qualquer etapa, exceto se já estiver cancelada).
   */
  async adminCancel(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      if (!req.user.isAdmin) {
        throw createError('Apenas administrador pode cancelar solicitações já aprovadas', 403);
      }
      const requestId = String(req.params.id || '').trim();
      if (!requestId) throw createError('ID inválido', 400);

      const dpRequest = await prisma.dpRequest.findUnique({ where: { id: requestId } });
      if (!dpRequest) throw createError('Solicitação DP não encontrada', 404);
      if (dpRequest.status === 'CANCELLED') {
        throw createError('Esta solicitação já está cancelada', 400);
      }

      const payload = rejectDpRequestSchema.parse(req.body);
      const cancellationReason = payload.cancellationReason;
      const actorName = await getUserDisplayName(req.user.id);

      const updated = await prisma.dpRequest.update({
        where: { id: requestId, status: dpRequest.status },
        data: {
          status: 'CANCELLED',
          managerRejectionReason: cancellationReason,
          managerRejectionComment: null,
          statusHistory: appendStatusTransition(
            {
              createdAt: dpRequest.createdAt,
              updatedAt: dpRequest.updatedAt,
              managerApprovedAt: dpRequest.managerApprovedAt,
              status: dpRequest.status,
            },
            dpRequest.statusHistory,
            'CANCELLED',
            {
              note: `Cancelamento administrativo: ${cancellationReason}`,
              actorUserId: req.user.id,
              actorName,
            }
          ),
        },
      });

      const requesterEmployee = await prisma.employee.findUnique({
        where: { id: dpRequest.employeeId },
        select: { userId: true },
      });
      if (requesterEmployee) {
        void notifyRequesterCancelledWhatsApp({
          requesterUserId: requesterEmployee.userId,
          actorUserId: req.user.id,
          subjectLine: updated.title,
        });
      }

      if (dpRequest.costCenterId) {
        const notifyIds = await getDpApprovalNotifyUserIds({
          contractId: dpRequest.contractId,
          costCenterId: dpRequest.costCenterId,
          isSensitive: isSensitiveDpRequestType(dpRequest.requestType),
          sectorSolicitante: dpRequest.sectorSolicitante,
        });
        void notifyApprovalDecisionWhatsApp(
          notifyIds,
          updated.title,
          `Cancelada pelo administrador (${actorName}).`,
          false
        );
      }

      return res.json({ success: true, data: updated });
    } catch (e: unknown) {
      if (e instanceof z.ZodError) {
        return res.status(400).json({ error: 'Dados inválidos', details: e.issues });
      }
      if (isConcurrentUpdateConflict(e)) {
        return res.status(409).json({ error: CONCURRENT_UPDATE_CONFLICT_MESSAGE });
      }
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode && typeof err.statusCode === 'number') {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao cancelar solicitação DP' });
    }
  }

  async dpFeedback(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const requestId = String(req.params.id || '').trim();
      if (!requestId) throw createError('ID inválido', 400);

      const dpRequest = await prisma.dpRequest.findUnique({ where: { id: requestId } });
      if (!dpRequest) throw createError('Solicitação DP não encontrada', 404);

      await assertUserCanManageDpRequest(
        req.user.id,
        req.user.isAdmin,
        dpRequest.requestType
      );

      const payload = feedbackDpRequestSchema.parse(req.body);

      const current = dpRequest.status;
      const isAdmTst = isAdmTstDpRequestType(dpRequest.requestType);

      if (isAdmTst) {
        if (!(ADM_TST_MAY_ACT_STATUSES as readonly string[]).includes(current)) {
          throw createError('A solicitação não está na etapa correta para feedback ADM/TST', 400);
        }
      } else {
        const dpMayAct: string[] = [
          'PENDING_DP',
          'IN_REVIEW_DP',
          'IN_FINANCEIRO',
          'IN_ACCOUNTING',
          'WAITING_RETURN',
          'WAITING_RETURN_ACCOUNTING',
          'WAITING_RETURN_ADM_TST',
          'WAITING_RETURN_ENGINEERING',
        ];
        if (!dpMayAct.includes(current)) {
          throw createError('A solicitação não está na etapa correta para feedback do DP', 400);
        }
      }

      const next = payload.nextStatus;
      if (isAdmTst && !(ADM_TST_FEEDBACK_NEXT_STATUSES as readonly string[]).includes(next)) {
        throw createError('Etapa inválida para solicitação ADM/TST', 400);
      }
      const responsible = (payload.responsibleNote || '').trim();
      const dpActorName = await getUserDisplayName(req.user.id);
      const cancellationReason = (payload.cancellationReason || '').trim();
      const isHoraExtra = dpRequest.requestType === 'HORA_EXTRA';
      if (isHoraExtra && next === 'CONCLUDED' && !payload.resultado) {
        throw createError(
          'Informe se a hora extra foi paga pelo financeiro ou creditada no banco de horas',
          400
        );
      }
      const resultadoLabel =
        payload.resultado === 'PAGO_FINANCEIRO'
          ? 'Pago pelo financeiro'
          : payload.resultado === 'CREDITADO_BANCO'
            ? 'Creditado no banco de horas'
            : '';
      const historyNote =
        next === 'CONCLUDED'
          ? [
              resultadoLabel && isHoraExtra ? `Resultado: ${resultadoLabel}` : '',
              (payload.conclusionComment || payload.feedback).trim(),
            ]
              .filter(Boolean)
              .join('\n')
          : next === 'CANCELLED'
            ? [
                `Motivo do cancelamento: ${cancellationReason}`,
                payload.feedback.trim(),
                responsible ? `Responsável: ${responsible}` : '',
              ]
                .filter(Boolean)
                .join('\n')
            : [payload.feedback.trim(), responsible ? `Responsável: ${responsible}` : ''].filter(Boolean).join('\n');

      const data: Prisma.DpRequestUpdateInput = {
        dpFeedback: payload.feedback.trim(),
        dpFeedbackAt: new Date(),
        dpHandledBy: req.user.id,
        status: next,
        dpResponsibleNote: responsible || null,
        statusHistory: appendStatusTransition(
          {
            createdAt: dpRequest.createdAt,
            updatedAt: dpRequest.updatedAt,
            managerApprovedAt: dpRequest.managerApprovedAt,
            status: dpRequest.status,
          },
          dpRequest.statusHistory,
          next,
          {
            note: historyNote || undefined,
            actorUserId: req.user.id,
            actorName: dpActorName,
          }
        ),
      };

      if (next === 'CONCLUDED') {
        data.dpConcludedAt = new Date();
        data.dpConclusionComment = (payload.conclusionComment || payload.feedback).trim();
        data.dpResultado = isHoraExtra ? payload.resultado ?? null : null;
      } else {
        data.dpConcludedAt = null;
        data.dpResultado = null;
      }

      if (next === 'CANCELLED') {
        data.dpCancellationReason = cancellationReason;
      }

      const updated = await prisma.dpRequest.update({
        where: { id: requestId },
        data,
      });

      let contabilidadeCreated = false;
      let contabilidadeError = false;
      if (next === 'CONCLUDED') {
        try {
          contabilidadeCreated = await createDpContabilidadeFromConcludedInterna(updated, {
            id: req.user.id,
            name: dpActorName,
          });
        } catch (mirrorErr) {
          contabilidadeError = true;
          console.error('[dp-contabilidade] falha ao espelhar solicitação interna:', mirrorErr);
        }
      }

      return res.json({ success: true, data: updated, contabilidadeCreated, contabilidadeError });
    } catch (e: unknown) {
      if (e instanceof z.ZodError) {
        return res.status(400).json({ error: 'Dados inválidos', details: e.issues });
      }
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode && typeof err.statusCode === 'number') {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao registrar feedback DP' });
    }
  }

  /** Reenvia ao Atendimento Contábil uma solicitação finalizada cujo envio automático falhou. */
  async resendToAccounting(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const requestId = String(req.params.id || '').trim();
      if (!requestId) throw createError('ID inválido', 400);

      const dpRequest = await prisma.dpRequest.findUnique({ where: { id: requestId } });
      if (!dpRequest) throw createError('Solicitação DP não encontrada', 404);

      if (isAccountingDirectRequestType(dpRequest.requestType)) {
        // Fluxo direto: quem abriu (ou administrador) pode reenviar se o envio inicial falhou.
        const owner = await prisma.employee.findUnique({
          where: { id: dpRequest.employeeId },
          select: { userId: true },
        });
        if (!req.user.isAdmin && owner?.userId !== req.user.id) {
          throw createError('Sem permissão para reenviar esta solicitação', 403);
        }
        if (dpRequest.status !== 'IN_ACCOUNTING') {
          throw createError('Esta solicitação já foi atendida pela Contabilidade.', 400);
        }
        const actorName = await getUserDisplayName(req.user.id);
        const contabilidadeCreated = await createDpContabilidadeFromDirectInterna(dpRequest, {
          id: req.user.id,
          name: actorName,
        });
        return res.json({ success: true, contabilidadeCreated });
      }

      try {
        await assertUserCanManageDpRequest(req.user.id, req.user.isAdmin, dpRequest.requestType);
      } catch (permErr) {
        // Também pode reenviar quem usa a tela Solicitações Contábeis.
        const hasAccountingPage = await prisma.userPermission.findFirst({
          where: {
            userId: req.user.id,
            module: pathToModuleKey('/ponto/solicitacoes-contabilidade'),
            action: PERMISSION_ACCESS_ACTION,
            allowed: true,
          },
          select: { id: true },
        });
        if (!hasAccountingPage) throw permErr;
      }

      if (dpRequest.status !== 'CONCLUDED') {
        throw createError('Só é possível reenviar solicitações já finalizadas.', 400);
      }
      if (!dpRequestGoesToAccounting(dpRequest)) {
        throw createError('Este tipo de solicitação não é enviado à Contabilidade.', 400);
      }

      const actorName = await getUserDisplayName(req.user.id);
      const contabilidadeCreated = await createDpContabilidadeFromConcludedInterna(dpRequest, {
        id: req.user.id,
        name: actorName,
      });

      return res.json({ success: true, contabilidadeCreated });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode && typeof err.statusCode === 'number') {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      console.error('[dp-contabilidade] falha ao reenviar solicitação:', e);
      return res.status(500).json({ error: 'Erro ao reenviar à Contabilidade' });
    }
  }

  /**
   * Atualiza o código (CID) e a observação de um atestado. Pode quem abriu a solicitação ou quem
   * gerencia o tipo (DP). Só mexe nesses dois campos e não vale para solicitação cancelada.
   */
  async updateAtestado(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const requestId = String(req.params.id || '').trim();
      if (!requestId) throw createError('ID inválido', 400);

      const payload = z
        .object({
          employeeId: z.string().min(1).optional(),
          codigoAtestado: z.string().max(40).optional(),
          observacao: z.string().max(1000).optional(),
        })
        .parse(req.body);

      const dpRequest = await prisma.dpRequest.findUnique({
        where: { id: requestId },
        include: { employee: { select: { userId: true } } },
      });
      if (!dpRequest) throw createError('Solicitação DP não encontrada', 404);
      if (dpRequest.requestType !== 'ATESTADO_MEDICO') {
        throw createError('Esta solicitação não é um atestado', 400);
      }
      if (dpRequest.status === 'CANCELLED') {
        throw createError('Solicitação cancelada não pode ser editada', 400);
      }
      const isOwner = dpRequest.employee?.userId === req.user.id;
      if (!isOwner) {
        await assertUserCanManageDpRequest(req.user.id, req.user.isAdmin, dpRequest.requestType);
      }

      const details = (dpRequest.details && typeof dpRequest.details === 'object'
        ? { ...(dpRequest.details as Record<string, unknown>) }
        : {}) as Record<string, unknown>;
      const apply = (row: Record<string, unknown>) => {
        const next = { ...row };
        if (payload.codigoAtestado !== undefined) next.codigoAtestado = payload.codigoAtestado.trim();
        if (payload.observacao !== undefined) next.observacao = payload.observacao.trim();
        return next;
      };
      if (Array.isArray(details.atestados)) {
        const lista = details.atestados as Record<string, unknown>[];
        if (lista.length > 1 && !payload.employeeId) {
          throw createError('Informe qual colaborador (atestado) será atualizado', 400);
        }
        details.atestados = lista.map((row) =>
          !payload.employeeId || row.employeeId === payload.employeeId ? apply(row) : row
        );
      } else {
        // Formato antigo (atestado do WhatsApp): campos direto em details.
        Object.assign(details, apply({}));
      }

      const updated = await prisma.dpRequest.update({
        where: { id: requestId },
        data: { details: details as Prisma.InputJsonValue },
        select: { id: true, details: true },
      });
      return res.json({
        success: true,
        data: { id: updated.id, details: stripInlineAttachmentData(updated.details) },
      });
    } catch (e) {
      if (e instanceof z.ZodError) {
        return res.status(400).json({ error: 'Dados inválidos', details: e.issues });
      }
      const status = (e as { statusCode?: number })?.statusCode;
      if (status) return res.status(status).json({ error: (e as Error).message });
      return res.status(500).json({ error: 'Erro ao atualizar o atestado' });
    }
  }

  async requesterReturn(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const requestId = String(req.params.id || '').trim();
      if (!requestId) throw createError('ID inválido', 400);

      const employee = await prisma.employee.findUnique({
        where: { userId: req.user.id },
        select: {
          id: true,
          user: { select: { name: true, email: true } },
        },
      });
      if (!employee) throw createError('Funcionário não encontrado', 404);

      const dpRequest = await prisma.dpRequest.findUnique({ where: { id: requestId } });
      if (!dpRequest) throw createError('Solicitação DP não encontrada', 404);
      if (dpRequest.employeeId !== employee.id) {
        throw createError('Sem permissão para responder esta solicitação', 403);
      }
      if (dpRequest.status !== 'WAITING_RETURN') {
        throw createError('A solicitação não está aguardando retorno', 400);
      }

      const payload = requesterReturnSchema.parse(req.body);
      const returnerName =
        (employee.user?.name || employee.user?.email || '').trim() || (await getUserDisplayName(req.user.id));

      const updated = await prisma.dpRequest.update({
        where: { id: requestId },
        data: {
          requesterReturnComment: payload.comment.trim(),
          requesterReturnedAt: new Date(),
          status: 'IN_REVIEW_DP',
          statusHistory: appendStatusTransition(
            {
              createdAt: dpRequest.createdAt,
              updatedAt: dpRequest.updatedAt,
              managerApprovedAt: dpRequest.managerApprovedAt,
              status: dpRequest.status,
            },
            dpRequest.statusHistory,
            'IN_REVIEW_DP',
            {
              note: payload.comment.trim(),
              actorUserId: req.user.id,
              actorName: returnerName,
            }
          ),
        },
      });

      return res.json({ success: true, data: updated });
    } catch (e) {
           if (e instanceof z.ZodError) {
        return res.status(400).json({ error: 'Dados inválidos', details: e.issues });
      }
      return res.status(500).json({ error: 'Erro ao registrar retorno do solicitante' });
    }
  }
}

