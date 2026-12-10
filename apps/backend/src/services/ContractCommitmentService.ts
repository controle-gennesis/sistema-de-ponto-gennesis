import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { createError } from '../middleware/errorHandler';
import {
  CONTRACT_STATUS_LABEL,
  ContractStatusLogEntry,
  MOVEMENT_LABEL,
  MovementKind,
  assertContractOperational,
  computeBalance,
  contractTotalValue,
  fmtMoney,
  isTermExpired,
  normalizeContractStatus,
  num,
  round2
} from '../lib/contractCommitments';

/** Acesso ao contrato: ver (liberado ou gestor) e administrar empenhos/situação (gestor ou admin). */
export async function resolveContractAccess(userId: string, isAdmin: boolean, contractId: string) {
  if (isAdmin) return { canView: true, canManage: true };
  const [gestor, perm] = await Promise.all([
    prisma.userDpApprovalContract.findFirst({ where: { userId, contractId }, select: { id: true } }),
    prisma.userContractPermission.findFirst({
      where: { userId, contractId, accessLiberado: true },
      select: { id: true }
    })
  ]);
  return { canView: !!gestor || !!perm, canManage: !!gestor };
}

function parseStatusLog(value: unknown): ContractStatusLogEntry[] {
  return Array.isArray(value) ? (value as ContractStatusLogEntry[]) : [];
}

function parseMoney(value: unknown, label: string): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) throw createError(`Informe ${label} maior que zero`, 400);
  return round2(n);
}

async function actorName(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return u?.name ?? null;
}

class ContractCommitmentService {
  /** Painel do contrato: vigência, situação, valores e empenhos com extrato. */
  async overview(contractId: string) {
    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      select: {
        id: true,
        name: true,
        number: true,
        startDate: true,
        endDate: true,
        status: true,
        statusLog: true,
        costCenter: { select: { id: true, code: true, name: true } }
      }
    });
    if (!contract) throw createError('Contrato não encontrado', 404);
    const totalValue = await contractTotalValue(prisma, contractId);
    const commitments = await prisma.contractCommitment.findMany({
      where: { contractId },
      orderBy: [{ issueDate: 'asc' }, { createdAt: 'asc' }],
      include: { movements: { orderBy: { createdAt: 'asc' } } }
    });
    const list = commitments.map((c) => {
      const bal = computeBalance(c.originalValue, c.movements);
      return {
        id: c.id,
        number: c.number,
        issueDate: c.issueDate.toISOString().slice(0, 10),
        description: c.description,
        createdAt: c.createdAt.toISOString(),
        createdByName: c.createdByName,
        ...bal,
        movements: c.movements.map((m) => ({
          id: m.id,
          kind: m.kind,
          kindLabel: MOVEMENT_LABEL[m.kind as MovementKind] ?? m.kind,
          amount: num(m.amount),
          reason: m.reason,
          sourceType: m.sourceType,
          sourceId: m.sourceId,
          sourceLabel: m.sourceLabel,
          workOrderId: m.workOrderId,
          byName: m.byName,
          createdAt: m.createdAt.toISOString()
        }))
      };
    });
    const committed = round2(list.reduce((a, c) => a + c.current, 0));
    const used = round2(list.reduce((a, c) => a + c.used, 0));
    const status = normalizeContractStatus(contract.status);
    return {
      contract: {
        id: contract.id,
        name: contract.name,
        number: contract.number,
        startDate: contract.startDate.toISOString().slice(0, 10),
        endDate: contract.endDate.toISOString().slice(0, 10),
        status,
        statusLabel: CONTRACT_STATUS_LABEL[status],
        termExpired: isTermExpired(contract.endDate),
        statusLog: parseStatusLog(contract.statusLog),
        costCenter: contract.costCenter
      },
      totals: {
        contractValue: totalValue,
        committed,
        toCommit: round2(Math.max(0, totalValue - committed)),
        used,
        balance: round2(committed - used)
      },
      commitments: list
    };
  }

  async changeStatus(contractId: string, actorId: string, input: { status?: unknown; reason?: unknown }) {
    const to = String(input.status ?? '').toUpperCase();
    if (!['VIGENTE', 'SUSPENSO', 'ENCERRADO'].includes(to)) throw createError('Situação inválida', 400);
    const reason = String(input.reason ?? '').trim();
    if (reason.length < 5) throw createError('Informe o motivo da mudança de situação', 400);
    const byName = await actorName(actorId);
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "contracts" WHERE "id" = ${contractId} FOR UPDATE`;
      const row = await tx.contract.findUnique({ where: { id: contractId }, select: { status: true, statusLog: true } });
      if (!row) throw createError('Contrato não encontrado', 404);
      const from = normalizeContractStatus(row.status);
      if (from === to) throw createError(`O contrato já está ${CONTRACT_STATUS_LABEL[from].toLowerCase()}`, 400);
      const entry: ContractStatusLogEntry = {
        at: new Date().toISOString(),
        byId: actorId,
        byName: byName ?? undefined,
        from,
        to: to as ContractStatusLogEntry['to'],
        reason: reason.slice(0, 500)
      };
      await tx.contract.update({
        where: { id: contractId },
        data: {
          status: to,
          statusLog: [...parseStatusLog(row.statusLog), entry] as unknown as Prisma.InputJsonValue
        }
      });
    });
    return this.overview(contractId);
  }

  async create(
    contractId: string,
    actorId: string,
    input: { number?: unknown; issueDate?: unknown; originalValue?: unknown; description?: unknown }
  ) {
    const number = String(input.number ?? '').trim().toUpperCase();
    if (number.length < 4) throw createError('Informe o número do empenho (ex.: 2026NE000123)', 400);
    const issueDate = String(input.issueDate ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) throw createError('Informe a data de emissão do empenho', 400);
    const value = parseMoney(input.originalValue, 'o valor do empenho');
    const description = String(input.description ?? '').trim().slice(0, 500) || null;
    const byName = await actorName(actorId);

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "contracts" WHERE "id" = ${contractId} FOR UPDATE`;
      const contract = await tx.contract.findUnique({
        where: { id: contractId },
        select: { number: true, status: true, endDate: true }
      });
      if (!contract) throw createError('Contrato não encontrado', 404);
      assertContractOperational(contract, 'cadastrar empenho');
      const dup = await tx.contractCommitment.findFirst({ where: { contractId, number }, select: { id: true } });
      if (dup) throw createError(`O empenho ${number} já está cadastrado neste contrato`, 400);
      await this.assertWithinContractValue(tx, contractId, value);
      await tx.contractCommitment.create({
        data: {
          contractId,
          number,
          issueDate: new Date(`${issueDate}T00:00:00.000Z`),
          originalValue: new Prisma.Decimal(value),
          description,
          createdById: actorId,
          createdByName: byName
        }
      });
    });
    return this.overview(contractId);
  }

  /** Reforço (aumenta) ou anulação (reduz) do empenho, sempre com justificativa. */
  async adjust(
    contractId: string,
    commitmentId: string,
    actorId: string,
    input: { kind?: unknown; amount?: unknown; reason?: unknown }
  ) {
    const kind = String(input.kind ?? '').toUpperCase();
    if (kind !== 'REFORCO' && kind !== 'ANULACAO') throw createError('Movimento inválido', 400);
    const amount = parseMoney(input.amount, 'o valor');
    const reason = String(input.reason ?? '').trim();
    if (reason.length < 5) throw createError('Informe a justificativa', 400);
    const byName = await actorName(actorId);

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "contract_commitments" WHERE "id" = ${commitmentId} FOR UPDATE`;
      const c = await tx.contractCommitment.findUnique({
        where: { id: commitmentId },
        include: { movements: { select: { kind: true, amount: true } } }
      });
      if (!c || c.contractId !== contractId) throw createError('Empenho não encontrado', 404);
      const bal = computeBalance(c.originalValue, c.movements);
      if (kind === 'REFORCO') {
        const contract = await tx.contract.findUnique({
          where: { id: contractId },
          select: { number: true, status: true, endDate: true }
        });
        if (!contract) throw createError('Contrato não encontrado', 404);
        assertContractOperational(contract, 'reforçar empenho');
        await tx.$queryRaw`SELECT "id" FROM "contracts" WHERE "id" = ${contractId} FOR UPDATE`;
        await this.assertWithinContractValue(tx, contractId, amount);
      } else if (amount > bal.balance) {
        throw createError(
          `A anulação passa do saldo do empenho ${c.number}: saldo ${fmtMoney(bal.balance)}, anulação de ${fmtMoney(amount)}`,
          400
        );
      }
      await tx.contractCommitmentMovement.create({
        data: {
          commitmentId,
          kind,
          amount: new Prisma.Decimal(amount),
          reason: reason.slice(0, 500),
          byId: actorId,
          byName
        }
      });
    });
    return this.overview(contractId);
  }

  /** Soma dos empenhos não pode passar do valor do contrato com aditivos. */
  private async assertWithinContractValue(tx: Prisma.TransactionClient, contractId: string, extra: number) {
    const total = await contractTotalValue(tx, contractId);
    const rows = await tx.contractCommitment.findMany({
      where: { contractId },
      include: { movements: { select: { kind: true, amount: true } } }
    });
    const committed = rows.reduce((a, c) => a + computeBalance(c.originalValue, c.movements).current, 0);
    if (round2(committed + extra) > total) {
      throw createError(
        `O valor passa do disponível para empenhar no contrato: valor do contrato com aditivos ${fmtMoney(total)}, já empenhado ${fmtMoney(round2(committed))}, disponível ${fmtMoney(round2(Math.max(0, total - committed)))}`,
        400
      );
    }
  }

  /** Empenhos com saldo que a OS pode usar (contratos do centro de custo do prédio). */
  async optionsForCostCenter(costCenterId: string | null) {
    const contracts = await prisma.contract.findMany({
      where: costCenterId ? { costCenterId } : {},
      select: { id: true, number: true, name: true, status: true, endDate: true }
    });
    const ids = contracts.map((c) => c.id);
    if (!ids.length) return [];
    const byId = new Map(contracts.map((c) => [c.id, c]));
    const rows = await prisma.contractCommitment.findMany({
      where: { contractId: { in: ids } },
      include: { movements: { select: { kind: true, amount: true } } },
      orderBy: { issueDate: 'asc' }
    });
    return rows.map((c) => {
      const contract = byId.get(c.contractId)!;
      const status = normalizeContractStatus(contract.status);
      return {
        id: c.id,
        number: c.number,
        contractId: c.contractId,
        contractNumber: contract.number,
        contractName: contract.name,
        contractStatus: status,
        termExpired: isTermExpired(contract.endDate),
        ...computeBalance(c.originalValue, c.movements)
      };
    });
  }

  async summaryForCommitment(commitmentId: string) {
    const c = await prisma.contractCommitment.findUnique({
      where: { id: commitmentId },
      include: { movements: { select: { kind: true, amount: true } } }
    });
    if (!c) return null;
    const contract = await prisma.contract.findUnique({
      where: { id: c.contractId },
      select: { number: true, name: true, status: true, endDate: true }
    });
    const status = normalizeContractStatus(contract?.status);
    return {
      id: c.id,
      number: c.number,
      contractId: c.contractId,
      contractNumber: contract?.number ?? '',
      contractName: contract?.name ?? '',
      contractStatus: status,
      termExpired: contract ? isTermExpired(contract.endDate) : false,
      ...computeBalance(c.originalValue, c.movements)
    };
  }
}

export const contractCommitmentService = new ContractCommitmentService();
