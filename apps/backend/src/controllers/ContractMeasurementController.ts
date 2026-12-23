import { Response, NextFunction } from 'express';
import { createError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { parseDateOnlyValue } from '../utils/dateInput';
import { assertContractModulePermission } from '../lib/contractAccess';

export const MEASUREMENT_STATUSES = ['EM_ANALISE', 'APROVADO', 'REPROVADO'] as const;

function parseMoney(value: unknown, label: string, required: boolean): number | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw createError(`${label} é obrigatório`, 400);
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) throw createError(`${label} inválido`, 400);
  return num;
}

/** O valor recebido não pode passar do valor da medição. */
function assertRecebidoNaoExcede(value: unknown, received: unknown) {
  if (received === null || received === undefined || value === null || value === undefined) return;
  if (Math.round(Number(received) * 100) > Math.round(Number(value) * 100)) {
    throw createError('O valor recebido não pode ser maior que o valor da medição', 400);
  }
}

function parseOptionalDate(value: unknown, label: string): Date | null {
  if (value === undefined || value === null || value === '') return null;
  const d = parseDateOnlyValue(value);
  if (!d) throw createError(`${label} inválida`, 400);
  return d;
}

type Row = Awaited<ReturnType<typeof prisma.contractMeasurement.findFirst>>;

function toDto(m: NonNullable<Row>) {
  return {
    ...m,
    value: Number(m.value),
    receivedValue: m.receivedValue === null ? null : Number(m.receivedValue),
  };
}

function buildData(body: Record<string, unknown>, partial: boolean) {
  const data: Record<string, unknown> = {};
  const has = (k: string) => body[k] !== undefined;

  if (!partial || has('code')) {
    const code = String(body.code ?? '').trim();
    if (!code) throw createError('Medição (ex.: BM 01) é obrigatória', 400);
    data.code = code;
  }
  if (!partial || has('groupName')) data.groupName = String(body.groupName ?? '').trim();
  if (!partial || has('invoiceNumbers')) data.invoiceNumbers = String(body.invoiceNumbers ?? '').trim() || null;
  if (!partial || has('value')) data.value = parseMoney(body.value, 'Valor', true);
  if (!partial || has('receivedValue')) data.receivedValue = parseMoney(body.receivedValue, 'Valor recebido', false);
  if (!partial || has('invoiceIssueDate')) data.invoiceIssueDate = parseOptionalDate(body.invoiceIssueDate, 'Data de emissão');
  if (!partial || has('periodStart')) data.periodStart = parseOptionalDate(body.periodStart, 'Início do período');
  if (!partial || has('periodEnd')) data.periodEnd = parseOptionalDate(body.periodEnd, 'Fim do período');
  if (!partial || has('notes')) data.notes = String(body.notes ?? '').trim() || null;
  if (!partial || has('status')) {
    const status = String(body.status ?? 'EM_ANALISE');
    if (!(MEASUREMENT_STATUSES as readonly string[]).includes(status)) throw createError('Status inválido', 400);
    data.status = status;
  }
  return data;
}

export class ContractMeasurementController {
  async list(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId } = req.params;
      await assertContractModulePermission(req, contractId, 'faturamento');
      const rows = await prisma.contractMeasurement.findMany({
        where: { contractId },
        orderBy: [{ groupName: 'asc' }, { code: 'asc' }],
      });
      res.json({ success: true, data: rows.map(toDto) });
    } catch (error) {
      next(error);
    }
  }

  /**
   * O orçamento manda os boletins dele (BM, período e valor com BDI) e cada um vira uma medição do contrato.
   * Os dados financeiros (notas, status, recebido) ficam como a pessoa lançou.
   */
  async syncFromOrcamento(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId } = req.params;
      await assertContractModulePermission(req, contractId, 'orcamento');
      const orcamentoId = String(req.body?.orcamentoId ?? '').trim();
      const orcamentoNome = String(req.body?.orcamentoNome ?? '').trim();
      // Obra do orçamento: é o grupo da medição. Sem obra, usa o nome do orçamento.
      const obra = String(req.body?.obra ?? '').trim();
      const lista = Array.isArray(req.body?.boletins) ? (req.body.boletins as Array<Record<string, unknown>>) : null;
      if (!orcamentoId || !lista) throw createError('Orçamento e boletins são obrigatórios', 400);
      const contract = await prisma.contract.findUnique({ where: { id: contractId }, select: { id: true } });
      if (!contract) throw createError('Contrato não encontrado', 404);

      const ids: string[] = [];
      await prisma.$transaction(async (tx) => {
        for (const b of lista) {
          const boletimId = String(b.id ?? '').trim();
          const code = String(b.code ?? '').trim();
          const value = Number(b.value);
          if (!boletimId || !code || !Number.isFinite(value) || value < 0) continue;
          ids.push(boletimId);
          const periodStart = parseDateOnlyValue(b.periodStart);
          const periodEnd = parseDateOnlyValue(b.periodEnd);
          const existing = await tx.contractMeasurement.findFirst({
            where: { contractId, sourceOrcamentoId: orcamentoId, sourceBoletimId: boletimId },
          });
          if (existing) {
            await tx.contractMeasurement.update({
              where: { id: existing.id },
              data: { code, value, periodStart, periodEnd, ...(obra ? { groupName: obra } : {}) },
            });
          } else {
            await tx.contractMeasurement.create({
              data: {
                contractId,
                groupName: obra || orcamentoNome,
                code,
                value,
                periodStart,
                periodEnd,
                source: 'ORCAMENTO',
                sourceOrcamentoId: orcamentoId,
                sourceBoletimId: boletimId,
                createdById: req.user?.id ?? null,
                createdByName: (req.user as any)?.name ?? null,
              },
            });
          }
        }
        // Boletim excluído no orçamento: some daqui, a não ser que já tenha dado financeiro lançado.
        await tx.contractMeasurement.deleteMany({
          where: {
            contractId,
            sourceOrcamentoId: orcamentoId,
            sourceBoletimId: { notIn: ids },
            invoiceNumbers: null,
            receivedValue: null,
            status: 'EM_ANALISE',
          },
        });
      });
      res.json({ success: true, data: { synced: ids.length } });
    } catch (error) {
      next(error);
    }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId } = req.params;
      await assertContractModulePermission(req, contractId, 'faturamento');
      const contract = await prisma.contract.findUnique({ where: { id: contractId }, select: { id: true } });
      if (!contract) throw createError('Contrato não encontrado', 404);
      const data = buildData(req.body ?? {}, false);
      assertRecebidoNaoExcede(data.value, data.receivedValue);
      const created = await prisma.contractMeasurement.create({
        data: {
          ...(data as any),
          contractId,
          createdById: req.user?.id ?? null,
          createdByName: (req.user as any)?.name ?? null,
        },
      });
      res.status(201).json({ success: true, data: toDto(created), message: 'Medição cadastrada com sucesso' });
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId, id } = req.params;
      await assertContractModulePermission(req, contractId, 'faturamento');
      const existing = await prisma.contractMeasurement.findFirst({ where: { id, contractId } });
      if (!existing) throw createError('Medição não encontrada', 404);
      const data = buildData(req.body ?? {}, true);
      if (existing.source === 'ORCAMENTO') {
        // Código, valor e período vêm do boletim do orçamento: só o resto pode ser editado aqui.
        for (const k of ['code', 'value', 'periodStart', 'periodEnd']) delete data[k];
      }
      assertRecebidoNaoExcede(
        'value' in data ? data.value : existing.value,
        'receivedValue' in data ? data.receivedValue : existing.receivedValue
      );
      const updated = await prisma.contractMeasurement.update({ where: { id }, data: data as any });
      res.json({ success: true, data: toDto(updated), message: 'Medição atualizada com sucesso' });
    } catch (error) {
      next(error);
    }
  }

  async remove(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId, id } = req.params;
      await assertContractModulePermission(req, contractId, 'faturamento');
      const existing = await prisma.contractMeasurement.findFirst({ where: { id, contractId } });
      if (!existing) throw createError('Medição não encontrada', 404);
      if (existing.source === 'ORCAMENTO') {
        throw createError('Esta medição vem do orçamento. Para removê-la, exclua o boletim no orçamento.', 400);
      }
      await prisma.contractMeasurement.delete({ where: { id } });
      res.json({ success: true, message: 'Medição excluída com sucesso' });
    } catch (error) {
      next(error);
    }
  }
}
