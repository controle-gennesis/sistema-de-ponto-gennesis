import type { Prisma } from '@prisma/client';
import { PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import { prisma } from './prisma';
import { effectiveApprovalLimit } from './approvalLimits';
import {
  GESTAO_OS_ANALISAR_KEY,
  isGestaoOsManager,
  workOrderVisibilityWhere,
  type GestaoOsAccessContext,
} from './gestaoOsAccess';
import { parseMeasurements, round2 } from './gestaoOsSchedule';
import { workOrderLocation } from './gestaoOsAuthorization';
import { BUDGET_APROVAR_KEY, BUDGET_VALIDAR_KEY, gestaoOsBudgetService } from '../services/GestaoOsBudgetService';

/**
 * Demonstrativo de acompanhamento das demandas (POC, req 39): para cada OS, a etapa entre o orçamento
 * e a autorização, quem precisa agir agora, o prazo, as pendências e os valores.
 */

export const STAGES = [
  { id: 'ORCAMENTO', label: 'Elaboração do orçamento' },
  { id: 'COTACAO', label: 'Cotação com a rede' },
  { id: 'VALIDACAO', label: 'Validação técnica' },
  { id: 'APROVACAO', label: 'Aprovação' },
  { id: 'AUTORIZACAO', label: 'Autorização' },
  { id: 'EXECUCAO', label: 'Execução' },
  { id: 'CONCLUIDA', label: 'Concluída' },
] as const;
export type StageId = (typeof STAGES)[number]['id'];

type Person = { id: string; name: string };
type TrailStep = { step: string; done: boolean; at: Date | null; by: string | null; detail: string | null };

const day = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

async function usersWithPermission(module: string): Promise<Person[]> {
  const rows = await prisma.userPermission.findMany({
    where: { module, action: PERMISSION_ACCESS_ACTION, allowed: true, user: { isActive: true } },
    select: { user: { select: { id: true, name: true } } },
  });
  return [...new Map(rows.map((r) => [r.user.id, r.user])).values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function administrators(): Promise<Person[]> {
  return prisma.user.findMany({
    where: { isActive: true, employee: { is: { position: { equals: 'Administrador', mode: 'insensitive' } } } },
    select: { id: true, name: true },
  });
}

/** Quem pode ver todas as demandas do seu escopo; os demais veem só as OS em que atuam. */
async function canSeeAll(access: GestaoOsAccessContext) {
  if (isGestaoOsManager(access) || access.canViewAll) return true;
  const rights = await gestaoOsBudgetService.rights(access);
  return rights.canValidate || rights.canApprove;
}

export async function buildDemonstrativo(access: GestaoOsAccessContext) {
  const scope = workOrderVisibilityWhere(access);
  const where: Prisma.GestaoOsWorkOrderWhereInput = {
    status: { not: 'CANCELLED' },
    AND: [
      scope,
      (await canSeeAll(access))
        ? {}
        : { OR: [{ assigneeId: access.userId }, { teamUserIds: { array_contains: [access.userId] } }] },
    ],
  };
  const orders = await prisma.gestaoOsWorkOrder.findMany({
    where,
    select: {
      id: true,
      displayNumber: true,
      osNumber: true,
      status: true,
      category: true,
      description: true,
      locationLabel: true,
      dueAt: true,
      openedAt: true,
      closedAt: true,
      completedAt: true,
      providerId: true,
      progressLogs: true,
      measurements: true,
      building: { select: { name: true } },
      sector: { select: { name: true } },
      place: { select: { name: true } },
      assignee: { select: { id: true, name: true } },
      provider: { select: { name: true, tradeName: true } },
    },
    orderBy: { openedAt: 'desc' },
    take: 500,
  });
  const ids = orders.map((o) => o.id);

  const [budgets, requests, authorizations, admins, managerUsers, validatorUsers, approverUsers] = await Promise.all([
    prisma.gestaoOsBudget.findMany({
      where: { workOrderId: { in: ids } },
      include: { items: { orderBy: { position: 'asc' } } },
      orderBy: { number: 'desc' },
    }),
    prisma.gestaoOsProposalRequest.findMany({ where: { workOrderId: { in: ids }, status: 'OPEN' } }),
    prisma.gestaoOsAuthorization.findMany({ where: { workOrderId: { in: ids }, status: 'ACTIVE' } }),
    administrators(),
    usersWithPermission(GESTAO_OS_ANALISAR_KEY),
    usersWithPermission(BUDGET_VALIDAR_KEY),
    usersWithPermission(BUDGET_APROVAR_KEY),
  ]);
  const invites = requests.length
    ? await prisma.gestaoOsProposalInvite.findMany({ where: { requestId: { in: requests.map((r) => r.id) } } })
    : [];
  const managers = managerUsers.length ? managerUsers : admins;
  const validators = validatorUsers.length ? validatorUsers : admins;
  const approvers = approverUsers.length ? approverUsers : admins;
  const limits = new Map(
    await Promise.all(
      approvers.map(async (u) => [u.id, (await effectiveApprovalLimit(u.id, 'BUDGET')).limit] as const)
    )
  );

  const now = new Date();
  const rows = orders.map((os) => {
    const own = budgets.filter((b) => b.workOrderId === os.id);
    const budget = own.find((b) => !['REJECTED', 'CANCELLED'].includes(b.status)) ?? null;
    const rejected = !budget ? own.find((b) => b.status === 'REJECTED') ?? null : null;
    const request = requests.find((r) => r.workOrderId === os.id) ?? null;
    const requestInvites = request ? invites.filter((i) => i.requestId === request.id) : [];
    const waiting = requestInvites.filter((i) => i.status === 'SENT' || i.status === 'VIEWED');
    const answered = requestInvites.filter((i) => i.status === 'ANSWERED');
    const authorization = authorizations.find((a) => a.workOrderId === os.id) ?? null;
    const finished = os.status === 'COMPLETED' || os.status === 'CLOSED';
    const executing = ['IN_PROGRESS', 'WAITING_PARTS', 'REWORK'].includes(os.status);
    const providerName = os.provider ? os.provider.tradeName || os.provider.name : null;
    const total = budget ? Number(budget.total) : null;
    const manager = managers;
    const elaborators = os.assignee ? [os.assignee] : manager;

    let stage: StageId;
    let responsibles: Person[] = [];
    let responsibleLabel: string | null = null;
    let dueAt: Date | null = os.dueAt;
    let dueLabel = 'Prazo da OS';
    const pending: string[] = [];

    if (finished) {
      stage = 'CONCLUIDA';
    } else if (authorization) {
      stage = 'EXECUCAO';
      responsibles = elaborators;
      responsibleLabel = providerName ?? os.assignee?.name ?? null;
      if (authorization.deadlineAt) {
        dueAt = authorization.deadlineAt;
        dueLabel = 'Prazo da autorização';
      }
    } else if (!budget) {
      stage = 'ORCAMENTO';
      responsibles = elaborators;
      pending.push(rejected ? `Orçamento nº ${rejected.number} rejeitado: elaborar outro` : 'Elaborar o orçamento');
    } else if (budget.status === 'DRAFT' || budget.status === 'NEEDS_COMPLEMENT') {
      if (request && waiting.length && request.dueAt >= now) {
        stage = 'COTACAO';
        responsibles = elaborators;
        responsibleLabel = waiting.map((i) => i.providerName).join(', ');
        dueAt = request.dueAt;
        dueLabel = 'Prazo das propostas';
        pending.push(`Aguardando ${waiting.length} proposta(s); ${answered.length} recebida(s)`);
      } else {
        stage = 'ORCAMENTO';
        responsibles = elaborators;
        if (budget.status === 'NEEDS_COMPLEMENT') pending.push('Orçamento devolvido para complementação');
        else if (answered.length) pending.push(`${answered.length} proposta(s) recebida(s): concluir o orçamento e enviar para validação`);
        else if (waiting.length) pending.push('Prazo das propostas encerrado sem resposta');
        else pending.push('Concluir o orçamento e enviar para validação');
      }
    } else if (budget.status === 'IN_ANALYSIS' || budget.status === 'CONTESTED') {
      stage = 'VALIDACAO';
      responsibles = validators.filter((u) => u.id !== budget.createdById);
      pending.push(budget.status === 'CONTESTED' ? 'Orçamento contestado: revisar a validação' : 'Validar o orçamento');
      if (!responsibles.length) pending.push('Sem validador disponível: quem elaborou não pode validar');
    } else if (budget.status === 'VALIDATED') {
      stage = 'APROVACAO';
      responsibles = approvers.filter((u) => {
        const limit = limits.get(u.id);
        return u.id !== budget.createdById && u.id !== budget.validatedById && (limit == null || Number(budget.total) <= limit);
      });
      pending.push(responsibles.length ? 'Aprovar o orçamento' : 'Nenhum aprovador com alçada para este valor');
    } else {
      stage = 'AUTORIZACAO';
      responsibles = manager;
      pending.push(os.providerId ? 'Autorizar a execução' : 'Definir a empresa executora e autorizar a execução');
    }

    if (executing && !authorization && providerName && stage !== 'CONCLUIDA') {
      pending.push('OS em execução sem autorização da credenciada');
    }
    const overdue = stage !== 'CONCLUIDA' && !!dueAt && dueAt < now;
    if (overdue && dueAt) pending.push(`${dueLabel} venceu em ${day(dueAt)}`);

    const measurements = parseMeasurements(os.measurements);
    const measured = round2(
      measurements.filter((m) => m.status === 'APPROVED').reduce((s, m) => s + (Number(m.total) || 0), 0)
    );
    const logs = Array.isArray(os.progressLogs) ? (os.progressLogs as Array<{ percent?: unknown; description?: unknown; createdAt?: unknown }>) : [];
    const percent = logs.length ? Number(logs[logs.length - 1]?.percent) : NaN;
    const items = (budget?.items ?? []).map((i) => ({
      kind: i.kind,
      description: i.description,
      unit: i.unit,
      quantity: Number(i.quantity),
      unitPrice: Number(i.unitPrice),
      total: Number(i.total),
    }));
    const materials = round2(items.filter((i) => i.kind === 'MATERIAL').reduce((s, i) => s + i.total, 0));

    const trail: TrailStep[] = [
      {
        step: 'Orçamento',
        done: !!budget,
        at: budget?.createdAt ?? null,
        by: budget?.createdByName ?? null,
        detail: budget ? `Nº ${budget.number}` : null,
      },
      {
        step: 'Propostas',
        done: answered.length > 0,
        at: request?.createdAt ?? null,
        by: request?.createdByName ?? null,
        detail: request ? `${answered.length} de ${requestInvites.length} respondida(s)` : 'Sem pedido em aberto',
      },
      { step: 'Validação', done: !!budget?.validatedAt, at: budget?.validatedAt ?? null, by: budget?.validatedByName ?? null, detail: null },
      { step: 'Aprovação', done: !!budget?.approvedAt, at: budget?.approvedAt ?? null, by: budget?.approvedByName ?? null, detail: null },
      {
        step: 'Autorização',
        done: !!authorization,
        at: authorization?.authorizedAt ?? null,
        by: authorization?.authorizedByName ?? null,
        detail: authorization ? `AUT-${String(authorization.number).padStart(4, '0')}` : null,
      },
      {
        step: 'Execução',
        done: finished,
        at: finished ? os.completedAt ?? os.closedAt : null,
        by: null,
        detail: Number.isFinite(percent) ? `${percent}% executado` : null,
      },
    ];

    return {
      id: os.id,
      number: os.osNumber ?? os.displayNumber,
      category: os.category,
      description: os.description,
      location: workOrderLocation(os),
      osStatus: os.status,
      openedAt: os.openedAt,
      provider: providerName,
      stage,
      stageLabel: STAGES.find((s) => s.id === stage)!.label,
      responsible: responsibleLabel ?? (responsibles.map((r) => r.name).join(', ') || null),
      mine: responsibles.some((r) => r.id === access.userId),
      dueAt,
      dueLabel,
      overdue,
      pending,
      budgetNumber: budget?.number ?? null,
      total,
      materials,
      services: total === null ? 0 : round2(items.reduce((s, i) => s + i.total, 0) - materials),
      measured,
      percent: Number.isFinite(percent) ? percent : null,
      items,
      trail,
    };
  });

  const summary = STAGES.map((s) => {
    const list = rows.filter((r) => r.stage === s.id);
    return {
      id: s.id,
      label: s.label,
      count: list.length,
      total: round2(list.reduce((sum, r) => sum + (r.total ?? 0), 0)),
      pending: list.filter((r) => r.pending.length).length,
    };
  });
  return { rows, summary };
}

/**
 * Alerta do sino: demandas em que a pessoa precisa agir e que ainda não têm aviso próprio
 * (validar e aprovar orçamento já aparecem na fila de orçamentos).
 */
export async function countDemonstrativoAlerts(access: GestaoOsAccessContext) {
  const { rows } = await buildDemonstrativo(access);
  const mine = rows.filter(
    (r) => r.mine && r.pending.length && (r.overdue || r.stage === 'ORCAMENTO' || r.stage === 'AUTORIZACAO')
  );
  return { count: mine.length, overdue: mine.filter((r) => r.overdue).length };
}
