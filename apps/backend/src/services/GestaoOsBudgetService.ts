import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PERMISSION_ACCESS_ACTION, pathToModuleKey } from '@sistema-ponto/permission-modules';
import { prisma } from '../lib/prisma';
import { createError } from '../middleware/errorHandler';
import {
  GestaoOsAccessContext,
  isGestaoOsManager,
  isWorkOrderFieldExecutor,
  workOrderVisibilityWhere
} from '../lib/gestaoOsAccess';
import { OUT_OF_SCOPE_MESSAGE, scopeAllowsWorkOrder } from '../lib/gestaoOsScope';
import { computeBalance, fmtMoney, normalizeContractStatus } from '../lib/contractCommitments';
import { parseSchedule, type GestaoOsStage } from '../lib/gestaoOsSchedule';
import { aboveReferenceMessage, attachReferences, itemsAboveReference } from '../lib/precoReferencia';
import { aboveLimitMessage, effectiveApprovalLimit, limitCovers, limitLabel } from '../lib/approvalLimits';

/**
 * Orçamento da OS (POC 2.2, req 13) com validação técnica e aprovação por pessoas diferentes (req 18).
 * Um orçamento ativo por OS; os rejeitados e cancelados ficam no histórico.
 */

export const BUDGET_VALIDAR_KEY = pathToModuleKey('/ponto/controle/gestao-os-validar-orcamento');
export const BUDGET_APROVAR_KEY = pathToModuleKey('/ponto/controle/gestao-os-aprovar-orcamento');

export type BudgetStatus =
  | 'DRAFT'
  | 'IN_ANALYSIS'
  | 'NEEDS_COMPLEMENT'
  | 'CONTESTED'
  | 'VALIDATED'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';

export const BUDGET_STATUS_LABEL: Record<BudgetStatus, string> = {
  DRAFT: 'Em elaboração',
  IN_ANALYSIS: 'Em análise',
  NEEDS_COMPLEMENT: 'Em complementação',
  CONTESTED: 'Em contestação',
  VALIDATED: 'Validado',
  APPROVED: 'Aprovado',
  REJECTED: 'Rejeitado',
  CANCELLED: 'Cancelado'
};

const ACTIVE: BudgetStatus[] = ['DRAFT', 'IN_ANALYSIS', 'NEEDS_COMPLEMENT', 'CONTESTED', 'VALIDATED', 'APPROVED'];

export type BudgetAction =
  | 'SUBMIT'
  | 'VALIDATE'
  | 'REQUEST_COMPLEMENT'
  | 'REJECT'
  | 'APPROVE'
  | 'CONTEST'
  | 'CANCEL';

const ACTION_LABEL: Record<BudgetAction | 'CREATE' | 'EDIT' | 'GENERATE_SCHEDULE' | 'FORWARD' | 'PRICE_BLOCK', string> = {
  CREATE: 'Orçamento criado',
  EDIT: 'Orçamento alterado',
  SUBMIT: 'Enviado para validação técnica',
  VALIDATE: 'Validação técnica: aprovado tecnicamente',
  REQUEST_COMPLEMENT: 'Correção solicitada (complementação)',
  REJECT: 'Orçamento rejeitado',
  APPROVE: 'Orçamento aprovado',
  CONTEST: 'Contestação registrada',
  CANCEL: 'Orçamento cancelado',
  FORWARD: 'Acima da alçada: encaminhado à alçada superior',
  PRICE_BLOCK: 'Aprovação bloqueada: item acima do preço de referência',
  GENERATE_SCHEDULE: 'Cronograma gerado a partir do orçamento'
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10000) / 10000;
const num = (v: unknown) => Number(v ?? 0) || 0;

type Identity = { id: string; name: string; cpf: string | null; registration: string | null };

async function identity(userId: string): Promise<Identity> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, cpf: true, employee: { select: { employeeId: true } } }
  });
  if (!u) throw createError('Usuário não encontrado', 404);
  return { id: u.id, name: u.name, cpf: u.cpf ?? null, registration: u.employee?.employeeId ?? null };
}

async function hasModule(access: GestaoOsAccessContext, key: string) {
  if (access.isAdmin) return true;
  const row = await prisma.userPermission.findFirst({
    where: { userId: access.userId, module: key, action: PERMISSION_ACCESS_ACTION, allowed: true },
    select: { id: true }
  });
  return !!row;
}

type ItemInput = {
  kind?: unknown;
  description?: unknown;
  unit?: unknown;
  quantity?: unknown;
  unitPrice?: unknown;
  referenceCode?: unknown;
  referenceBase?: unknown;
  referenceUf?: unknown;
};

function normalizeItems(raw: unknown) {
  if (!Array.isArray(raw)) throw createError('Informe os itens do orçamento', 400);
  if (raw.length > 300) throw createError('Máximo de 300 itens', 400);
  return (raw as ItemInput[]).map((it, i) => {
    const pos = i + 1;
    const kind = String(it.kind ?? '').toUpperCase() === 'MATERIAL' ? 'MATERIAL' : 'SERVICO';
    const description = String(it.description ?? '').trim();
    if (description.length < 2) throw createError(`Item ${pos}: informe a descrição`, 400);
    const unit = String(it.unit ?? '').trim();
    if (!unit) throw createError(`Item ${pos}: informe a unidade`, 400);
    const quantity = round4(Number(it.quantity));
    if (!Number.isFinite(quantity) || quantity <= 0) throw createError(`Item ${pos}: quantidade inválida`, 400);
    const unitPrice = round4(Number(it.unitPrice));
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) throw createError(`Item ${pos}: preço unitário inválido`, 400);
    return {
      position: pos,
      kind,
      description: description.slice(0, 500),
      unit: unit.slice(0, 20),
      quantity,
      unitPrice,
      total: round2(quantity * unitPrice),
      referenceCode: String(it.referenceCode ?? '').trim().slice(0, 40) || null,
      referenceBase: it.referenceBase,
      referenceUf: it.referenceUf
    };
  });
}

function normalizeAttachments(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<{ url?: unknown; name?: unknown; mimeType?: unknown }>)
    .filter((a) => typeof a?.url === 'string' && String(a.url).startsWith('/uploads/gestao-os/'))
    .slice(0, 20)
    .map((a) => ({ url: String(a.url), name: String(a.name ?? 'arquivo').slice(0, 200), mimeType: String(a.mimeType ?? '') }));
}

const osSelect = {
  id: true,
  requesterId: true,
  displayNumber: true,
  osNumber: true,
  status: true,
  category: true,
  assigneeId: true,
  teamUserIds: true,
  buildingId: true,
  commitmentId: true,
  schedule: true,
  building: { select: { id: true, name: true, costCenterId: true } }
} as const;

type OsRow = Prisma.GestaoOsWorkOrderGetPayload<{ select: typeof osSelect }>;

class GestaoOsBudgetService {
  private async loadOs(workOrderId: string): Promise<OsRow> {
    const os = await prisma.gestaoOsWorkOrder.findUnique({ where: { id: workOrderId }, select: osSelect });
    if (!os) throw createError('OS não encontrada', 404);
    return os;
  }

  private canElaborate(access: GestaoOsAccessContext, os: OsRow) {
    return isGestaoOsManager(access) || isWorkOrderFieldExecutor(access.userId, os);
  }

  async rights(access: GestaoOsAccessContext, os?: OsRow) {
    const [canValidate, canApprove] = await Promise.all([
      hasModule(access, BUDGET_VALIDAR_KEY),
      hasModule(access, BUDGET_APROVAR_KEY)
    ]);
    const approvalLimit = canApprove ? await effectiveApprovalLimit(access.userId, 'BUDGET') : null;
    return {
      canValidate,
      canApprove,
      approvalLimit: approvalLimit ? { ...approvalLimit, label: limitLabel(approvalLimit) } : null,
      canElaborate: os ? this.canElaborate(access, os) : false,
      isManager: isGestaoOsManager(access),
      viewerId: access.userId,
      viewerIsAdmin: access.isAdmin
    };
  }

  private async assertCanView(access: GestaoOsAccessContext, os: OsRow) {
    if (!access.isAdmin && !scopeAllowsWorkOrder(access.scopeBuildingIds, access.userId, os)) {
      throw createError(OUT_OF_SCOPE_MESSAGE, 403);
    }
    const r = await this.rights(access, os);
    if (r.canElaborate || r.canValidate || r.canApprove || access.canViewAll || access.isAdmin) return r;
    throw createError('Você não tem acesso aos orçamentos desta OS', 403);
  }

  private async serialize(budgetId: string) {
    const b = await prisma.gestaoOsBudget.findUnique({
      where: { id: budgetId },
      include: {
        items: { orderBy: { position: 'asc' } },
        events: { orderBy: { createdAt: 'asc' } }
      }
    });
    if (!b) throw createError('Orçamento não encontrado', 404);
    const osLive = await prisma.gestaoOsWorkOrder.findUnique({
      where: { id: b.workOrderId },
      select: { displayNumber: true, osNumber: true, category: true, commitmentId: true }
    });
    // Até a aprovação o orçamento acompanha o empenho atual da OS; aprovado, fica o que foi conferido.
    const commitmentId = b.status === 'APPROVED' ? b.commitmentId : osLive?.commitmentId ?? null;
    const commitment = commitmentId
      ? await prisma.contractCommitment.findUnique({
          where: { id: commitmentId },
          include: { movements: { select: { kind: true, amount: true } } }
        })
      : null;
    const contractId = commitment?.contractId ?? b.contractId;
    const contract = contractId
      ? await prisma.contract.findUnique({ where: { id: contractId }, select: { id: true, number: true, name: true } })
      : null;
    const os = osLive;
    const totals = b.items.reduce(
      (acc, it) => {
        const t = num(it.total);
        if (it.kind === 'MATERIAL') acc.materials += t;
        else acc.services += t;
        return acc;
      },
      { services: 0, materials: 0 }
    );
    return {
      id: b.id,
      number: b.number,
      workOrderId: b.workOrderId,
      osNumber: os?.osNumber ?? null,
      displayNumber: os?.displayNumber ?? null,
      osTitle: os?.category ?? null,
      status: b.status as BudgetStatus,
      statusLabel: BUDGET_STATUS_LABEL[b.status as BudgetStatus] ?? b.status,
      scope: b.scope,
      total: num(b.total),
      servicesTotal: round2(totals.services),
      materialsTotal: round2(totals.materials),
      buildingName: b.buildingName,
      unitLabel: b.unitLabel,
      costCenterId: b.costCenterId,
      contract,
      commitment: commitment
        ? { id: commitment.id, number: commitment.number, ...computeBalance(commitment.originalValue, commitment.movements) }
        : null,
      attachments: Array.isArray(b.attachments) ? b.attachments : [],
      createdById: b.createdById,
      createdByName: b.createdByName,
      validatedById: b.validatedById,
      validatedByName: b.validatedByName,
      validatedAt: b.validatedAt?.toISOString() ?? null,
      approvedById: b.approvedById,
      approvedByName: b.approvedByName,
      approvedAt: b.approvedAt?.toISOString() ?? null,
      scheduleGeneratedAt: b.scheduleGeneratedAt?.toISOString() ?? null,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
      items: b.items.map((it) => ({
        id: it.id,
        position: it.position,
        kind: it.kind,
        description: it.description,
        unit: it.unit,
        quantity: num(it.quantity),
        unitPrice: num(it.unitPrice),
        total: num(it.total),
        referenceCode: it.referenceCode,
        referenceBase: it.referenceBase,
        referenceMonth: it.referenceMonth,
        referenceUf: it.referenceUf,
        referencePrice: it.referencePrice === null ? null : num(it.referencePrice),
        aboveReference: it.referencePrice !== null && num(it.unitPrice) > num(it.referencePrice) + 0.00001
      })),
      itemsAboveReference: itemsAboveReference(b.items),
      events: b.events.map((e) => ({
        id: e.id,
        action: e.action,
        label: ACTION_LABEL[e.action as keyof typeof ACTION_LABEL] ?? e.action,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        fromLabel: e.fromStatus ? BUDGET_STATUS_LABEL[e.fromStatus as BudgetStatus] : null,
        toLabel: e.toStatus ? BUDGET_STATUS_LABEL[e.toStatus as BudgetStatus] : null,
        reason: e.reason,
        detail: e.detail,
        role: e.byRole,
        byName: e.byName,
        byCpf: e.byCpf,
        byRegistration: e.byRegistration,
        at: e.createdAt.toISOString()
      }))
    };
  }

  /** Aba Orçamento da OS: o ativo, os anteriores e o que o usuário pode fazer. */
  async listForWorkOrder(workOrderId: string, access: GestaoOsAccessContext) {
    const os = await this.loadOs(workOrderId);
    const rights = await this.assertCanView(access, os);
    const rows = await prisma.gestaoOsBudget.findMany({
      where: { workOrderId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true }
    });
    const active = rows.find((r) => ACTIVE.includes(r.status as BudgetStatus));
    const history = await Promise.all(rows.filter((r) => r.id !== active?.id).map((r) => this.serialize(r.id)));
    return {
      active: active ? await this.serialize(active.id) : null,
      history,
      rights: { ...rights, osClosed: os.status === 'CLOSED' || os.status === 'CANCELLED' }
    };
  }

  async get(budgetId: string, access: GestaoOsAccessContext) {
    const b = await prisma.gestaoOsBudget.findUnique({ where: { id: budgetId }, select: { workOrderId: true } });
    if (!b) throw createError('Orçamento não encontrado', 404);
    const os = await this.loadOs(b.workOrderId);
    const rights = await this.assertCanView(access, os);
    return { budget: await this.serialize(budgetId), rights };
  }

  /** Vínculos do orçamento: prédio, unidade (centro de custo), contrato e empenho da OS. */
  private async links(os: OsRow) {
    const costCenterId = os.building?.costCenterId ?? null;
    const cc = costCenterId
      ? await prisma.costCenter.findUnique({ where: { id: costCenterId }, select: { code: true, name: true } })
      : null;
    let contractId: string | null = null;
    if (os.commitmentId) {
      const c = await prisma.contractCommitment.findUnique({ where: { id: os.commitmentId }, select: { contractId: true } });
      contractId = c?.contractId ?? null;
    }
    if (!contractId && costCenterId) {
      const contracts = await prisma.contract.findMany({
        where: { costCenterId },
        select: { id: true, status: true, endDate: true },
        orderBy: { endDate: 'desc' }
      });
      const vigente = contracts.find((c) => normalizeContractStatus(c.status) === 'VIGENTE') ?? contracts[0];
      contractId = vigente?.id ?? null;
    }
    return {
      buildingId: os.buildingId,
      buildingName: os.building?.name ?? null,
      costCenterId,
      unitLabel: cc ? [cc.code, cc.name].filter(Boolean).join(' - ') : null,
      contractId,
      commitmentId: os.commitmentId ?? null
    };
  }

  private async addEvent(
    tx: Prisma.TransactionClient,
    budgetId: string,
    who: Identity,
    data: {
      action: keyof typeof ACTION_LABEL;
      fromStatus?: string | null;
      toStatus?: string | null;
      reason?: string | null;
      detail?: string | null;
      role: string;
    }
  ) {
    await tx.gestaoOsBudgetEvent.create({
      data: {
        budgetId,
        action: data.action,
        fromStatus: data.fromStatus ?? null,
        toStatus: data.toStatus ?? null,
        reason: data.reason ?? null,
        detail: data.detail ?? null,
        byId: who.id,
        byName: who.name,
        byCpf: who.cpf,
        byRegistration: who.registration,
        byRole: data.role
      }
    });
  }

  async create(
    workOrderId: string,
    access: GestaoOsAccessContext,
    input: { scope?: unknown; items?: unknown; attachments?: unknown }
  ) {
    const os = await this.loadOs(workOrderId);
    if (!this.canElaborate(access, os)) {
      throw createError('Só o técnico, a equipe ou o gestor da OS elaboram o orçamento', 403);
    }
    if (os.status === 'CLOSED' || os.status === 'CANCELLED') throw createError('A OS está encerrada', 400);
    const scope = String(input.scope ?? '').trim();
    if (scope.length < 5) throw createError('Descreva o escopo do orçamento', 400);
    const items = await attachReferences(normalizeItems(input.items));
    if (!items.length) throw createError('Inclua ao menos um item (serviço ou material)', 400);
    const who = await identity(access.userId);
    const links = await this.links(os);
    const total = round2(items.reduce((a, it) => a + it.total, 0));

    const id = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${workOrderId} FOR UPDATE`;
      const open = await tx.gestaoOsBudget.findFirst({
        where: { workOrderId, status: { in: ACTIVE } },
        select: { number: true }
      });
      if (open) throw createError(`A OS já tem o orçamento nº ${open.number} em andamento`, 400);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(724113)`;
      const last = await tx.gestaoOsBudget.aggregate({ _max: { number: true } });
      const budget = await tx.gestaoOsBudget.create({
        data: {
          number: (last._max.number ?? 0) + 1,
          workOrderId,
          status: 'DRAFT',
          scope: scope.slice(0, 4000),
          total: new Prisma.Decimal(total),
          ...links,
          attachments: normalizeAttachments(input.attachments) as unknown as Prisma.InputJsonValue,
          createdById: who.id,
          createdByName: who.name,
          items: {
            create: items.map((it) => ({
              ...it,
              quantity: new Prisma.Decimal(it.quantity),
              unitPrice: new Prisma.Decimal(it.unitPrice),
              total: new Prisma.Decimal(it.total)
            }))
          }
        }
      });
      await this.addEvent(tx, budget.id, who, {
        action: 'CREATE',
        toStatus: 'DRAFT',
        role: 'Elaborador',
        detail: `${items.length} item(ns), total ${fmtMoney(total)}`
      });
      return budget.id;
    });
    return this.get(id, access);
  }

  /** Edita escopo, itens e anexos: só em elaboração ou complementação, por quem elabora. */
  async update(
    budgetId: string,
    access: GestaoOsAccessContext,
    input: { scope?: unknown; items?: unknown; attachments?: unknown }
  ) {
    const b = await prisma.gestaoOsBudget.findUnique({
      where: { id: budgetId },
      include: { items: { orderBy: { position: 'asc' } } }
    });
    if (!b) throw createError('Orçamento não encontrado', 404);
    const os = await this.loadOs(b.workOrderId);
    if (!this.canElaborate(access, os)) throw createError('Só quem elabora pode alterar o orçamento', 403);
    if (b.status !== 'DRAFT' && b.status !== 'NEEDS_COMPLEMENT') {
      throw createError(`Orçamento ${BUDGET_STATUS_LABEL[b.status as BudgetStatus].toLowerCase()} não pode ser alterado`, 400);
    }
    const scope = String(input.scope ?? b.scope ?? '').trim();
    if (scope.length < 5) throw createError('Descreva o escopo do orçamento', 400);
    const items = await attachReferences(normalizeItems(input.items));
    if (!items.length) throw createError('Inclua ao menos um item (serviço ou material)', 400);
    const total = round2(items.reduce((a, it) => a + it.total, 0));
    const who = await identity(access.userId);
    const before = num(b.total);
    const changes: string[] = [];
    if (scope !== (b.scope ?? '')) changes.push('escopo alterado');
    if (items.length !== b.items.length) changes.push(`itens: ${b.items.length} → ${items.length}`);
    if (round2(before) !== total) changes.push(`total: ${fmtMoney(before)} → ${fmtMoney(total)}`);
    const attachments = normalizeAttachments(input.attachments);
    const prevAttachments = Array.isArray(b.attachments) ? (b.attachments as unknown[]).length : 0;
    if (attachments.length !== prevAttachments) changes.push(`anexos: ${prevAttachments} → ${attachments.length}`);

    await prisma.$transaction(async (tx) => {
      await tx.gestaoOsBudgetItem.deleteMany({ where: { budgetId } });
      await tx.gestaoOsBudget.update({
        where: { id: budgetId },
        data: {
          scope: scope.slice(0, 4000),
          total: new Prisma.Decimal(total),
          attachments: attachments as unknown as Prisma.InputJsonValue,
          items: {
            create: items.map((it) => ({
              ...it,
              quantity: new Prisma.Decimal(it.quantity),
              unitPrice: new Prisma.Decimal(it.unitPrice),
              total: new Prisma.Decimal(it.total)
            }))
          }
        }
      });
      await this.addEvent(tx, budgetId, who, {
        action: 'EDIT',
        role: 'Elaborador',
        detail: changes.length ? changes.join('; ') : 'itens revisados'
      });
    });
    return this.get(budgetId, access);
  }

  /** Muda a situação conforme o fluxo; cada ato grava nome, CPF, matrícula, data e justificativa. */
  async act(budgetId: string, access: GestaoOsAccessContext, input: { action?: unknown; reason?: unknown }) {
    const action = String(input.action ?? '').toUpperCase() as BudgetAction;
    const reason = String(input.reason ?? '').trim();
    const b = await prisma.gestaoOsBudget.findUnique({ where: { id: budgetId } });
    if (!b) throw createError('Orçamento não encontrado', 404);
    const os = await this.loadOs(b.workOrderId);
    const rights = await this.rights(access, os);
    const status = b.status as BudgetStatus;
    const who = await identity(access.userId);
    const isCreator = b.createdById === access.userId;
    const needReason = (min = 5) => {
      if (reason.length < min) throw createError('Informe a justificativa', 400);
    };
    const wrong = () => {
      throw createError(`Ação não permitida com o orçamento ${BUDGET_STATUS_LABEL[status].toLowerCase()}`, 400);
    };

    let to: BudgetStatus;
    let role = 'Elaborador';
    const extra: Prisma.GestaoOsBudgetUpdateInput = {};
    switch (action) {
      case 'SUBMIT':
        if (!rights.canElaborate) throw createError('Só quem elabora envia o orçamento para validação', 403);
        if (status !== 'DRAFT' && status !== 'NEEDS_COMPLEMENT') wrong();
        to = 'IN_ANALYSIS';
        break;
      case 'VALIDATE':
      case 'REQUEST_COMPLEMENT':
        if (!rights.canValidate) throw createError('Você não tem a permissão «Validar orçamento»', 403);
        if (isCreator) throw createError('Quem elaborou o orçamento não pode fazer a validação técnica', 403);
        if (status !== 'IN_ANALYSIS' && status !== 'CONTESTED') wrong();
        role = 'Validador técnico';
        if (action === 'REQUEST_COMPLEMENT') {
          needReason();
          to = 'NEEDS_COMPLEMENT';
        } else {
          to = 'VALIDATED';
          extra.validatedById = who.id;
          extra.validatedByName = who.name;
          extra.validatedAt = new Date();
        }
        break;
      case 'REJECT':
        needReason();
        if (status === 'IN_ANALYSIS' || status === 'CONTESTED') {
          if (!rights.canValidate) throw createError('Você não tem a permissão «Validar orçamento»', 403);
          if (isCreator) throw createError('Quem elaborou o orçamento não pode rejeitá-lo', 403);
          role = 'Validador técnico';
        } else if (status === 'VALIDATED') {
          if (!rights.canApprove) throw createError('Você não tem a permissão «Aprovar orçamento»', 403);
          if (isCreator || b.validatedById === access.userId) {
            throw createError('Quem elaborou ou validou o orçamento não pode decidir a aprovação', 403);
          }
          role = 'Aprovador';
        } else wrong();
        to = 'REJECTED';
        break;
      case 'APPROVE': {
        if (!rights.canApprove) throw createError('Você não tem a permissão «Aprovar orçamento»', 403);
        if (status !== 'VALIDATED') {
          throw createError('O orçamento precisa passar pela validação técnica antes da aprovação', 400);
        }
        if (isCreator || b.validatedById === access.userId) {
          throw createError('A aprovação deve ser feita por pessoa diferente de quem elaborou e de quem validou', 403);
        }
        // Req 16: item acima do preço máximo da referência impede a aprovação e fica registrado.
        const priceItems = await prisma.gestaoOsBudgetItem.findMany({ where: { budgetId }, orderBy: { position: 'asc' } });
        const overPrice = itemsAboveReference(priceItems);
        if (overPrice.length) {
          const message = aboveReferenceMessage(overPrice);
          await prisma.$transaction((tx) =>
            this.addEvent(tx, budgetId, who, {
              action: 'PRICE_BLOCK',
              fromStatus: status,
              toStatus: status,
              role: 'Aprovador',
              detail: message
            })
          );
          throw createError(message, 400);
        }
        // Req 07: alçada de valor. Acima dela não conclui; fica registrado e segue para quem tem alçada.
        const limit = await effectiveApprovalLimit(access.userId, 'BUDGET');
        const amount = num(b.total);
        if (!limitCovers(limit, amount)) {
          await prisma.$transaction((tx) =>
            this.addEvent(tx, budgetId, who, {
              action: 'FORWARD',
              fromStatus: status,
              toStatus: status,
              role: 'Aprovador sem alçada',
              detail: `Alçada de ${who.name}: ${limitLabel(limit)}; orçamento de ${fmtMoney(amount)}. Aguarda aprovador com alçada suficiente.`
            })
          );
          throw createError(aboveLimitMessage('BUDGET', limit, amount), 403);
        }
        role = 'Aprovador';
        to = 'APPROVED';
        extra.approvedById = who.id;
        extra.approvedByName = who.name;
        extra.approvedAt = new Date();
        break;
      }
      case 'CONTEST':
        if (!rights.canElaborate) throw createError('Só quem elabora pode contestar', 403);
        if (status !== 'NEEDS_COMPLEMENT' && status !== 'REJECTED') wrong();
        needReason(10);
        to = 'CONTESTED';
        break;
      case 'CANCEL':
        if (!rights.canElaborate && !rights.isManager) throw createError('Só quem elabora ou o gestor cancelam', 403);
        if (status === 'APPROVED' || status === 'CANCELLED') wrong();
        needReason();
        to = 'CANCELLED';
        break;
      default:
        throw createError('Ação inválida', 400);
    }

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_budgets" WHERE "id" = ${budgetId} FOR UPDATE`;
      const fresh = await tx.gestaoOsBudget.findUnique({ where: { id: budgetId }, select: { status: true, total: true, commitmentId: true } });
      if (!fresh || fresh.status !== status) throw createError('O orçamento mudou de situação; atualize a tela', 409);
      if (action === 'CONTEST') {
        const other = await tx.gestaoOsBudget.findFirst({
          where: { workOrderId: b.workOrderId, id: { not: budgetId }, status: { in: ACTIVE } },
          select: { number: true }
        });
        if (other) throw createError(`A OS já tem o orçamento nº ${other.number} em andamento`, 400);
      }
      let detail: string | null = null;
      if (action === 'APPROVE') {
        // Req 10: com empenho na OS, o total precisa caber no saldo disponível (só confere; quem consome é a medição).
        const links = await this.links(os);
        extra.commitmentId = links.commitmentId;
        extra.contractId = links.contractId;
        extra.buildingId = links.buildingId;
        extra.buildingName = links.buildingName;
        extra.costCenterId = links.costCenterId;
        extra.unitLabel = links.unitLabel;
        const commitmentId = links.commitmentId;
        if (commitmentId) {
          const c = await tx.contractCommitment.findUnique({
            where: { id: commitmentId },
            include: { movements: { select: { kind: true, amount: true } } }
          });
          if (c) {
            const bal = computeBalance(c.originalValue, c.movements);
            const total = num(fresh.total);
            if (total > bal.balance) {
              throw createError(
                `Saldo insuficiente no empenho ${c.number}: disponível ${fmtMoney(bal.balance)}, orçamento de ${fmtMoney(total)} (faltam ${fmtMoney(round2(total - bal.balance))}). Peça reforço do empenho antes de aprovar.`,
                400
              );
            }
            detail = `Saldo do empenho ${c.number} conferido: ${fmtMoney(bal.balance)} disponível`;
          }
        }
      }
      await tx.gestaoOsBudget.update({ where: { id: budgetId }, data: { status: to, ...extra } });
      await this.addEvent(tx, budgetId, who, {
        action,
        fromStatus: status,
        toStatus: to,
        reason: reason ? reason.slice(0, 1000) : null,
        detail,
        role
      });
    });
    return this.get(budgetId, access);
  }

  /** Orçamento aprovado vira etapas do cronograma (req 29), com os preços aprovados. */
  async generateSchedule(budgetId: string, access: GestaoOsAccessContext) {
    const b = await prisma.gestaoOsBudget.findUnique({
      where: { id: budgetId },
      include: { items: { orderBy: { position: 'asc' } } }
    });
    if (!b) throw createError('Orçamento não encontrado', 404);
    if (!access.isAdmin && !access.canAnalisar) throw createError('Só o gestor (Analisar OS) gera o cronograma', 403);
    if (b.status !== 'APPROVED') throw createError('Só orçamento aprovado gera cronograma', 400);
    const os = await this.loadOs(b.workOrderId);
    const schedule = parseSchedule(os.schedule);
    if (schedule.baselineAt) throw createError('O cronograma já tem planejamento inicial fechado', 400);
    if (schedule.stages.length) throw createError('O cronograma já tem etapas; apague-as antes de gerar pelo orçamento', 400);
    const who = await identity(access.userId);
    const start = new Date();
    const end = new Date(start.getTime() + 30 * 86400000);
    const iso = (d: Date) => new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10);
    const stages: GestaoOsStage[] = b.items.map((it) => ({
      id: randomBytes(6).toString('hex'),
      name: `${it.kind === 'MATERIAL' ? 'Material' : 'Serviço'}: ${it.description}`.slice(0, 200),
      unit: it.unit,
      plannedQty: num(it.quantity),
      unitPrice: num(it.unitPrice),
      plannedStart: iso(start),
      plannedEnd: iso(end),
      milestone: false
    }));
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${b.workOrderId} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({ where: { id: b.workOrderId }, select: { scheduleLog: true } });
      const log = Array.isArray(row?.scheduleLog) ? (row!.scheduleLog as unknown[]) : [];
      await tx.gestaoOsWorkOrder.update({
        where: { id: b.workOrderId },
        data: {
          schedule: { stages } as unknown as Prisma.InputJsonValue,
          scheduleLog: [
            ...log,
            {
              id: randomBytes(8).toString('hex'),
              at: new Date().toISOString(),
              byId: who.id,
              byName: who.name,
              kind: 'STAGES_SAVED',
              title: `Etapas geradas do orçamento nº ${b.number} aprovado`,
              detail: `${stages.length} etapa(s) com os preços aprovados; ajuste as datas e feche o planejamento inicial`
            }
          ] as unknown as Prisma.InputJsonValue
        }
      });
      await tx.gestaoOsBudget.update({ where: { id: budgetId }, data: { scheduleGeneratedAt: new Date() } });
      await this.addEvent(tx, budgetId, who, { action: 'GENERATE_SCHEDULE', role: 'Gestor', detail: `${stages.length} etapa(s)` });
    });
    return this.get(budgetId, access);
  }

  /** Página «Orçamentos de OS»: pendências de validação/aprovação e consulta por situação. */
  async list(access: GestaoOsAccessContext, filters: { status?: unknown; search?: unknown }) {
    const rights = await this.rights(access);
    if (!rights.canValidate && !rights.canApprove && !access.canViewAll && !access.isAdmin && !rights.isManager) {
      throw createError('Você não tem acesso aos orçamentos de OS', 403);
    }
    const status = String(filters.status ?? '').toUpperCase();
    const search = String(filters.search ?? '').trim();
    const where: Prisma.GestaoOsBudgetWhereInput = {};
    if (status && status in BUDGET_STATUS_LABEL) where.status = status;
    if (search) {
      const n = Number(search.replace(/\D/g, ''));
      where.OR = [
        { scope: { contains: search, mode: 'insensitive' } },
        { buildingName: { contains: search, mode: 'insensitive' } },
        { createdByName: { contains: search, mode: 'insensitive' } },
        ...(Number.isFinite(n) && n > 0 ? [{ number: n }] : [])
      ];
    }
    const scopeWhere = workOrderVisibilityWhere(access);
    if (Object.keys(scopeWhere).length) where.workOrderId = { in: (await prisma.gestaoOsWorkOrder.findMany({ where: scopeWhere, select: { id: true } })).map((o) => o.id) };
    const rows = await prisma.gestaoOsBudget.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 200 });
    const osRows = await prisma.gestaoOsWorkOrder.findMany({
      where: { id: { in: rows.map((r) => r.workOrderId) } },
      select: { id: true, displayNumber: true, osNumber: true, category: true }
    });
    const osById = new Map(osRows.map((o) => [o.id, o]));
    return {
      rights,
      items: rows.map((r) => {
        const os = osById.get(r.workOrderId);
        const st = r.status as BudgetStatus;
        const mine = r.createdById === access.userId;
        return {
          id: r.id,
          number: r.number,
          workOrderId: r.workOrderId,
          osNumber: os?.osNumber ?? null,
          displayNumber: os?.displayNumber ?? null,
          osTitle: os?.category ?? null,
          status: st,
          statusLabel: BUDGET_STATUS_LABEL[st],
          total: num(r.total),
          buildingName: r.buildingName,
          unitLabel: r.unitLabel,
          createdByName: r.createdByName,
          updatedAt: r.updatedAt.toISOString(),
          waitingMe:
            (rights.canValidate && !mine && (st === 'IN_ANALYSIS' || st === 'CONTESTED')) ||
            (rights.canApprove &&
              !mine &&
              st === 'VALIDATED' &&
              r.validatedById !== access.userId &&
              (rights.approvalLimit?.limit == null || num(r.total) <= rights.approvalLimit.limit + 0.005)) ||
            (mine && st === 'NEEDS_COMPLEMENT')
        };
      })
    };
  }

  /** Sino: quantos orçamentos esperam este usuário. */
  async inboxCount(access: GestaoOsAccessContext) {
    const rights = await this.rights(access);
    const scopeWhere = workOrderVisibilityWhere(access);
    const inScope: Prisma.GestaoOsBudgetWhereInput = Object.keys(scopeWhere).length
      ? { workOrderId: { in: (await prisma.gestaoOsWorkOrder.findMany({ where: scopeWhere, select: { id: true } })).map((o) => o.id) } }
      : {};
    const [toValidate, toApprove, toComplement] = await Promise.all([
      rights.canValidate
        ? prisma.gestaoOsBudget.count({
            where: { ...inScope, status: { in: ['IN_ANALYSIS', 'CONTESTED'] }, createdById: { not: access.userId } }
          })
        : 0,
      rights.canApprove
        ? prisma.gestaoOsBudget.count({
            where: {
              ...inScope,
              status: 'VALIDATED',
              ...(rights.approvalLimit?.limit != null ? { total: { lte: rights.approvalLimit.limit } } : {}),
              createdById: { not: access.userId },
              OR: [{ validatedById: null }, { validatedById: { not: access.userId } }]
            }
          })
        : 0,
      prisma.gestaoOsBudget.count({ where: { status: 'NEEDS_COMPLEMENT', createdById: access.userId } })
    ]);
    return { toValidate, toApprove, toComplement, total: toValidate + toApprove + toComplement };
  }
}

export const gestaoOsBudgetService = new GestaoOsBudgetService();
