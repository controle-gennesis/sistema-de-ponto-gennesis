import { Response, NextFunction } from 'express';
import { criarPleitoComNumero } from '../lib/pleitoNumero';
import { createError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { Prisma } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { parseDateInput } from '../utils/dateInput';
import { assertContractModulePermission, assertLiberadoContractAccess } from '../lib/contractAccess';
import { normalizeRevisionsExtra, resolvePleitoCreateCore } from '../utils/pleitoCreateHelpers';
import { OrcamentoService } from '../services/OrcamentoService';
import { propagateOsChangeToDiarios } from '../lib/diarioObraOsSync';
import { levarOsParaOrcamento } from '../lib/orcamentoOsVinculada';
const toDec = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
};

/**
 * Parcela somada ao orçamento base da OS. `tipo: 'orcamento'` = outro orçamento (não aditivo) com a mesma
 * OS definitiva do contrato; `orcamentoId` então é a família do orçamento (as revisões substituem o valor).
 */
type BudgetAdditive = { orcamentoId: string; descricao: string; valor: number; tipo?: 'orcamento' };

const flagBody = (v: unknown): boolean => v === true || v === 'true' || v === 1;

const orcamentoServicePleito = new OrcamentoService();

/** Ids da família (revisões) do orçamento, lidos do índice do centro de custo; inclui os enviados pelo cliente. */
async function idsFamiliaOrcamento(
  costCenterId: string,
  orcamentoId: string,
  enviados: unknown
): Promise<{ ids: Set<string>; familiaId: string; resolvida: boolean }> {
  const ids = new Set<string>(
    [orcamentoId, ...(Array.isArray(enviados) ? enviados : [])].map((x) => String(x ?? '').trim()).filter(Boolean)
  );
  let familiaId = orcamentoId;
  let resolvida = false;
  if (!orcamentoId || !costCenterId) return { ids, familiaId, resolvida };
  try {
    const index = await orcamentoServicePleito.getIndex(costCenterId);
    const atual = index.orcamentos.find((o) => o.id === orcamentoId);
    if (atual) {
      familiaId = String(atual.familiaId || atual.id);
      ids.add(familiaId);
      for (const o of index.orcamentos) {
        if (String(o.familiaId || o.id) === familiaId) ids.add(o.id);
      }
      resolvida = true;
    }
  } catch {
    /* índice indisponível: fica só com os ids recebidos */
  }
  return { ids, familiaId, resolvida };
}

type OsTemporariaAnterior = {
  codigo: string;
  divSe: string;
  folderNumber: string;
  pleitoId: string;
  orcamentoId: string | null;
  em: string;
};

function parseOsTemporariasAnteriores(raw: unknown): OsTemporariaAnterior[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    .map((r) => ({
      codigo: String(r.codigo ?? '').trim(),
      divSe: String(r.divSe ?? '').trim(),
      folderNumber: String(r.folderNumber ?? '').trim(),
      pleitoId: String(r.pleitoId ?? '').trim(),
      orcamentoId: r.orcamentoId ? String(r.orcamentoId) : null,
      em: String(r.em ?? ''),
    }))
    .filter((r) => r.codigo || r.pleitoId);
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseBudgetAdditives(raw: unknown): BudgetAdditive[] {
  if (!Array.isArray(raw)) return [];
  const out: BudgetAdditive[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const orcamentoId = String(row.orcamentoId ?? '').trim();
    const descricao = String(row.descricao ?? '').trim() || 'Aditivo';
    const valor = Number(row.valor);
    if (!orcamentoId || !Number.isFinite(valor)) continue;
    out.push({
      orcamentoId,
      descricao,
      valor: roundMoney(valor),
      ...(row.tipo === 'orcamento' ? { tipo: 'orcamento' as const } : {}),
    });
  }
  return out;
}

function sumAdditives(list: readonly BudgetAdditive[]): number {
  return roundMoney(list.reduce((sum, item) => sum + item.valor, 0));
}

function serializePleito(p: any) {
  const dec = (v: unknown) => (v != null ? Number(v) : null);
  return {
    ...p,
    accumulatedBilled: dec(p.accumulatedBilled),
    billingRequest: dec(p.billingRequest),
    budgetAmount1: dec(p.budgetAmount1),
    budgetAmount2: dec(p.budgetAmount2),
    budgetAmount3: dec(p.budgetAmount3),
    budgetAmount4: dec(p.budgetAmount4),
    budgetRevisionsExtra: normalizeRevisionsExtra(p.budgetRevisionsExtra),
    budgetComplement: dec(p.budgetComplement),
    budgetAdditives: parseBudgetAdditives(p.budgetAdditives),
  };
}

/**
 * As abas «Ordens de Serviço» e «Pleitos» do contrato leem os mesmos registros.
 * Cada aba tem a sua flag; o endpoint aceita quem tem qualquer uma delas.
 */
async function assertOsOrPleitosPermission(req: AuthRequest, contractId: string): Promise<void> {
  try {
    await assertContractModulePermission(req, contractId, 'ordemServico');
  } catch {
    await assertContractModulePermission(req, contractId, 'pleitos');
  }
}

export class ContractPleitoController {
  async getPleitosByContract(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId } = req.params;
      await assertOsOrPleitosPermission(req, contractId);

      const contract = await prisma.contract.findUnique({ where: { id: contractId } });
      if (!contract) throw createError('Contrato não encontrado', 404);

      const rows = await prisma.pleito.findMany({
        where: { updatedContractId: contractId },
        orderBy: { createdAt: 'desc' }
      });

      res.json({ success: true, data: rows.map(serializePleito) });
    } catch (error) {
      return next(error);
    }
  }

  async createPleito(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId } = req.params;
      await assertOsOrPleitosPermission(req, contractId);

      const b = req.body;

      const contract = await prisma.contract.findUnique({ where: { id: contractId } });
      if (!contract) throw createError('Contrato não encontrado', 404);
      if (!b.serviceDescription?.trim()) throw createError('Descrição do serviço é obrigatória', 400);

      const creationYear = b.creationYear != null && b.creationYear !== '' ? Number(b.creationYear) : null;
      const core = await resolvePleitoCreateCore(
        b as Record<string, unknown>,
        Number.isInteger(creationYear) ? creationYear : null,
        {
          costCenterId: contract.costCenterId,
          contractStartDate: contract.startDate,
          contractEndDate: contract.endDate
        },
        // O valor vem do orçamento vinculado; a OS pode ser criada sem ele e vinculada depois.
        { allowZeroValor: true }
      );
      const data: Prisma.PleitoCreateInput = {
        mes: core.mes,
        ano: core.ano,
        valorPrevisto: core.valorPrevisto,
        service_orders: { connect: { id: core.serviceOrderId } },
        creationMonth: b.creationMonth?.trim() || null,
        creationYear: Number.isInteger(creationYear) ? creationYear : null,
        startDate: b.startDate ? parseDateInput(b.startDate) : null,
        endDate: b.endDate ? parseDateInput(b.endDate) : null,
        budgetStatus: b.budgetStatus?.trim() || null,
        folderNumber: b.folderNumber?.trim() || null,
        lot: b.lot?.trim() || null,
        divSe: b.divSe?.trim() || null,
        location: b.location?.trim() || null,
        obra: b.obra?.trim() || null,
        unit: b.unit?.trim() || null,
        serviceDescription: b.serviceDescription.trim(),
        budget: b.budget?.trim() || null,
        executionStatus: b.executionStatus?.trim() || null,
        billingStatus: b.billingStatus?.trim() || null,
        accumulatedBilled: toDec(b.accumulatedBilled),
        billingRequest: toDec(b.billingRequest),
        invoiceNumber: b.invoiceNumber?.trim() || null,
        estimator: b.estimator?.trim() || null,
        budgetAmount1: toDec(b.budgetAmount1),
        budgetAmount2: toDec(b.budgetAmount2),
        budgetAmount3: toDec(b.budgetAmount3),
        budgetAmount4: toDec(b.budgetAmount4),
        budgetRevisionsExtra: normalizeRevisionsExtra(b.budgetRevisionsExtra),
        budgetComplement: toDec(b.budgetComplement),
        budgetValueConfirmed:
          b.budgetValueConfirmed === true ||
          b.budgetValueConfirmed === 'true' ||
          b.budgetValueConfirmed === 1,
        pv: b.pv?.trim() || null,
        ipi: b.ipi?.trim() || null,
        reportsBilling: b.reportsBilling?.trim() || null,
        engineer: b.engineer?.trim() || null,
        supervisor: b.supervisor?.trim() || null,
        linkedOrcamentoId: b.linkedOrcamentoId?.trim() || null,
        updatedContract: { connect: { id: contractId } }
      };

      const existing = await prisma.pleito.findUnique({
        where: {
          serviceOrderId_mes_ano: {
            serviceOrderId: core.serviceOrderId,
            mes: core.mes,
            ano: core.ano,
          },
        },
      });

      if (existing) {
        /** Já existe pleito nesta mesma OS + competência (único no BD). Gerar novamente acumula valor pleiteado. */
        const incrementoBR = new Decimal(toDec(b.billingRequest) ?? 0);
        const baseBR =
          existing.billingRequest != null ? new Decimal(existing.billingRequest.toString()) : new Decimal(0);
        const requestedReportsBilling = typeof data.reportsBilling === 'string' ? data.reportsBilling : null;
        const existingReportsBilling = existing.reportsBilling || null;
        const requestedIsGerado100 = requestedReportsBilling === '__PLEITO_HISTORICO__GERADO_100__';
        const reportsBillingToPersist =
          requestedIsGerado100
            ? existingReportsBilling
            : existingReportsBilling === '__PLEITO_HISTORICO__' || existingReportsBilling === '__PLEITO_HISTORICO__GERADO_100__'
            ? requestedReportsBilling
            : existingReportsBilling;
        const row = await prisma.pleito.update({
          where: { id: existing.id },
          data: {
            valorPrevisto: core.valorPrevisto,
            creationMonth: data.creationMonth,
            creationYear: data.creationYear,
            startDate: data.startDate,
            endDate: data.endDate,
            budgetStatus: data.budgetStatus,
            folderNumber: data.folderNumber,
            lot: data.lot,
            divSe: data.divSe,
            location: data.location,
            ...(data.obra ? { obra: data.obra } : {}),
            unit: data.unit,
            serviceDescription: data.serviceDescription,
            budget: data.budget,
            executionStatus: data.executionStatus,
            billingStatus: data.billingStatus,
            billingRequest: incrementoBR.gt(0) ? baseBR.plus(incrementoBR) : baseBR,
            accumulatedBilled: data.accumulatedBilled,
            invoiceNumber: data.invoiceNumber,
            estimator: data.estimator,
            budgetAmount1: data.budgetAmount1,
            budgetAmount2: data.budgetAmount2,
            budgetAmount3: data.budgetAmount3,
            budgetAmount4: data.budgetAmount4,
            budgetRevisionsExtra: data.budgetRevisionsExtra,
            budgetComplement: data.budgetComplement,
            pv: data.pv,
            ipi: data.ipi,
            reportsBilling: reportsBillingToPersist,
            engineer: data.engineer,
            supervisor: data.supervisor,
            updatedContract: { connect: { id: contractId } },
          },
        });
        return res.status(200).json({
          success: true,
          data: serializePleito(row),
          message: 'Pleito atualizado nesta mesma competência — valor pleiteado acumulado.',
        });
      }

      const row = await criarPleitoComNumero(data);
      // Orçamento escolhido na OS: ele passa a mostrar esta OS.
      void levarOsParaOrcamento(row);
      return res.status(201).json({
        success: true,
        data: serializePleito(row),
        message: 'Andamento da OS cadastrado com sucesso'
      });
    } catch (error) {
      return next(error);
    }
  }

  /**
   * Cria ou atualiza a OS do contrato a partir de orçamento (criação/importação/revisão/aditivo).
   * Só age no contrato informado — nunca em outro contrato.
   */
  async syncFromOrcamento(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { contractId } = req.params;
      // Quem importa/cria orçamento no contrato (Liberado) pode gerar a OS —
      // não exige a coluna O.S. da aba Contratos.
      await assertLiberadoContractAccess(req, contractId);

      const contract = await prisma.contract.findUnique({ where: { id: contractId } });
      if (!contract) throw createError('Contrato não encontrado', 404);

      const b = req.body ?? {};
      const divSe = String(b.divSe ?? '').trim();
      const folderNumber = String(b.folderNumber ?? '').trim();
      const serviceDescription = String(b.serviceDescription ?? '').trim();
      const isAditivo = b.isAditivo === true || b.isAditivo === 'true' || b.isAditivo === 1;
      const confirmValor = b.confirmValor === true || b.confirmValor === 'true' || b.confirmValor === 1;
      const confirmSomarAditivo =
        b.confirmSomarAditivo === true ||
        b.confirmSomarAditivo === 'true' ||
        b.confirmSomarAditivo === 1;
      const linkOnly = b.linkOnly === true || b.linkOnly === 'true' || b.linkOnly === 1;
      const modeRaw = String(b.mode ?? (isAditivo ? 'aditivo' : 'create')).trim().toLowerCase();
      const mode =
        modeRaw === 'revisao' ||
        modeRaw === 'aditivo' ||
        modeRaw === 'sync-base' ||
        modeRaw === 'sync-aditivo' ||
        modeRaw === 'create'
          ? modeRaw
          : 'create';
      const valorInformado = Number(b.valor);
      const valor = Number.isFinite(valorInformado) ? roundMoney(valorInformado) : NaN;
      const gravaValorNaFinalizacao = mode === 'sync-base' || mode === 'sync-aditivo';
      const criaZerada = mode === 'create' && !isAditivo;

      if (!divSe) throw createError('Informe a OS.', 400);
      if (!folderNumber) throw createError('Informe o número da pasta.', 400);
      if (!serviceDescription) throw createError('Informe a descrição do serviço da OS.', 400);
      if (!criaZerada && !linkOnly && !confirmValor) {
        throw createError('Confirme o valor do orçamento para gravar na OS.', 400);
      }
      if (gravaValorNaFinalizacao && (!Number.isFinite(valor) || valor < 0)) {
        throw createError('Informe um valor de orçamento válido.', 400);
      }
      if (!criaZerada && !linkOnly && !gravaValorNaFinalizacao && (!Number.isFinite(valor) || valor <= 0)) {
        throw createError('Informe um valor de orçamento válido (maior que zero).', 400);
      }
      if ((isAditivo || mode === 'aditivo' || mode === 'sync-aditivo') && !confirmSomarAditivo && !linkOnly) {
        throw createError('Confirme a soma do valor aditivo ao total da OS.', 400);
      }

      // OS temporária: código genérico (ex.: XX/2026) até a OS verdadeira existir — nunca se junta a outra OS.
      // Aditivo entra numa OS existente, então é sempre definitiva.
      const osTemporaria = flagBody(b.osTemporaria) && !isAditivo && mode !== 'aditivo' && mode !== 'sync-aditivo';
      const linkedPleitoId = String(b.linkedPleitoId ?? '').trim();
      const orcamentoIdBody = String(b.orcamentoId ?? '').trim();
      const familia = await idsFamiliaOrcamento(contract.costCenterId, orcamentoIdBody, b.orcamentoFamiliaIds);

      const norm = (s: string) => s.trim().toLowerCase();
      // Só OSs deste contrato: o mesmo código em outro contrato é outra OS.
      const existingList = await prisma.pleito.findMany({
        where: { updatedContractId: contractId },
        orderBy: { createdAt: 'desc' },
      });
      const existing = osTemporaria
        ? // A OS temporária do próprio orçamento (criada na importação dele).
          existingList.find(
            (row) =>
              row.osTemporaria &&
              (row.id === linkedPleitoId ||
                (!!row.linkedOrcamentoId && familia.ids.has(row.linkedOrcamentoId.trim())))
          )
        : // A OS definitiva do contrato com este código e esta pasta (temporárias com o mesmo código ficam de fora).
          existingList.find(
            (row) =>
              !row.osTemporaria &&
              norm(row.divSe || '') === norm(divSe) &&
              norm(row.folderNumber || '') === norm(folderNumber)
          );

      // Virando definitiva: a OS temporária do próprio orçamento (fica registrada na definitiva).
      const tempAnterior =
        !osTemporaria && mode === 'create' && !isAditivo
          ? existingList.find(
              (row) =>
                row.osTemporaria &&
                (row.id === linkedPleitoId ||
                  (!!row.linkedOrcamentoId && familia.ids.has(row.linkedOrcamentoId.trim())))
            )
          : undefined;
      const registrarTempAnterior = (atual: unknown): OsTemporariaAnterior[] | null => {
        if (!tempAnterior) return null;
        const lista = parseOsTemporariasAnteriores(atual);
        if (lista.some((r) => r.pleitoId === tempAnterior.id)) return null;
        const div = String(tempAnterior.divSe || '').trim();
        const pasta = String(tempAnterior.folderNumber || '').trim();
        lista.push({
          codigo: div && pasta ? `${div} - ${pasta}` : div || pasta,
          divSe: div,
          folderNumber: pasta,
          pleitoId: tempAnterior.id,
          orcamentoId: orcamentoIdBody || null,
          em: new Date().toISOString(),
        });
        return lista;
      };

      // A OS temporária do orçamento já existe (voltou para temporária na aba Dados): reaproveita a mesma.
      if (existing && mode === 'create' && osTemporaria) {
        return res.status(200).json({
          success: true,
          data: { ...serializePleito(existing), action: 'linked' as const },
          message: 'OS temporária do orçamento mantida.',
        });
      }

      // OS definitiva que já existe no contrato: o orçamento passa a fazer parte dela (soma ao finalizar).
      if (existing && mode === 'create' && !isAditivo && !osTemporaria) {
        const additives = parseBudgetAdditives(existing.budgetAdditives);
        const doOrcamento = (id: string | null | undefined) => !!id && familia.ids.has(id.trim());
        if (!existing.linkedOrcamentoId) {
          if (orcamentoIdBody) {
            await prisma.pleito.update({ where: { id: existing.id }, data: { linkedOrcamentoId: orcamentoIdBody } });
          }
        } else if (
          !doOrcamento(existing.linkedOrcamentoId) &&
          !additives.some((a) => a.tipo === 'orcamento' && doOrcamento(a.orcamentoId))
        ) {
          additives.push({
            orcamentoId: familia.familiaId,
            descricao: serviceDescription,
            valor: 0,
            tipo: 'orcamento',
          });
          await prisma.pleito.update({
            where: { id: existing.id },
            data: { budgetAdditives: additives as unknown as Prisma.InputJsonValue },
          });
        }
        const anteriores = registrarTempAnterior(existing.osTemporariasAnteriores);
        if (anteriores) {
          await prisma.pleito.update({
            where: { id: existing.id },
            data: { osTemporariasAnteriores: anteriores as unknown as Prisma.InputJsonValue },
          });
        }
        if (tempAnterior) {
          await propagateOsChangeToDiarios(contractId, tempAnterior, existing);
        }
        const row = await prisma.pleito.findUnique({ where: { id: existing.id } });
        return res.status(200).json({
          success: true,
          data: { ...serializePleito(row ?? existing), action: 'linked' as const },
          message: 'Orçamento vinculado à OS existente do contrato. O valor soma na OS ao finalizar o orçamento.',
        });
      }

      if (!existing && (isAditivo || mode === 'aditivo' || mode === 'sync-aditivo' || mode === 'sync-base' || mode === 'revisao')) {
        throw createError(
          'Não há OS com esta OS e número da pasta neste contrato para receber o valor do orçamento.',
          400
        );
      }

      const persistTotal = async (
        pleitoId: string,
        serviceOrderId: string | null | undefined,
        total: number,
        data: Prisma.PleitoUpdateInput
      ) => {
        const row = await prisma.pleito.update({
          where: { id: pleitoId },
          data: {
            ...data,
            budget: total.toFixed(2),
            serviceDescription,
            updatedContract: { connect: { id: contractId } },
          },
        });
        if (serviceOrderId) {
          await prisma.service_orders.update({
            where: { id: serviceOrderId },
            data: { valor: total },
          });
        }
        return row;
      };

      if (existing && linkOnly && (isAditivo || mode === 'aditivo')) {
        const orcIdLink = String(b.orcamentoId ?? '').trim() || null;
        if (orcIdLink && !existing.linkedOrcamentoId) {
          await prisma.pleito.update({ where: { id: existing.id }, data: { linkedOrcamentoId: orcIdLink } });
        }
        return res.status(200).json({
          success: true,
          data: { ...serializePleito(existing), action: 'additive' as const },
          message: 'OS vinculada. O valor do aditivo entra ao finalizar o orçamento.',
        });
      }

      if (existing && (mode === 'sync-base' || mode === 'revisao')) {
        const orcIdLink = String(b.orcamentoId ?? '').trim() || null;
        const additives = parseBudgetAdditives(existing.budgetAdditives);
        const doOrcamento = (id: string | null | undefined) => !!id && familia.ids.has(id.trim());
        const idxParcela = additives.findIndex((a) => a.tipo === 'orcamento' && doOrcamento(a.orcamentoId));
        // Sem conseguir ler as revisões do orçamento, não arrisca somar duas vezes: grava como antes (base).
        const ehBase =
          osTemporaria ||
          (idxParcela < 0 &&
            (!familia.resolvida || !existing.linkedOrcamentoId || doOrcamento(existing.linkedOrcamentoId)));
        if (!ehBase) {
          // Outro orçamento da mesma OS definitiva: grava o valor na parcela dele (as revisões substituem).
          const entry: BudgetAdditive = {
            orcamentoId: idxParcela >= 0 ? additives[idxParcela].orcamentoId : familia.familiaId,
            descricao: serviceDescription,
            valor,
            tipo: 'orcamento',
          };
          if (idxParcela >= 0) additives[idxParcela] = entry;
          else additives.push(entry);
          const baseAtual = toDec(existing.budgetAmount1) ?? 0;
          const totalParcelas = roundMoney(baseAtual + sumAdditives(additives));
          const row = await prisma.pleito.update({
            where: { id: existing.id },
            data: { budgetAdditives: additives as unknown as Prisma.InputJsonValue, budget: totalParcelas.toFixed(2) },
          });
          if (existing.serviceOrderId) {
            await prisma.service_orders.update({
              where: { id: existing.serviceOrderId },
              data: { valor: totalParcelas },
            });
          }
          return res.status(200).json({
            success: true,
            data: { ...serializePleito(row), action: 'revised' as const },
            message: 'Valor do orçamento somado na OS.',
          });
        }
        const base = valor;
        const total = roundMoney(base + sumAdditives(additives));
        const row = await persistTotal(existing.id, existing.serviceOrderId, total, {
          budgetAmount1: base,
          ...(orcIdLink ? { linkedOrcamentoId: orcIdLink } : {}),
        });
        return res.status(200).json({
          success: true,
          data: { ...serializePleito(row), action: 'revised' as const },
          message: 'Valor do orçamento gravado na OS.',
        });
      }

      if (existing && (mode === 'sync-aditivo' || isAditivo || mode === 'aditivo')) {
        const orcamentoId = String(b.orcamentoId ?? '').trim();
        const additives = parseBudgetAdditives(existing.budgetAdditives);
        if (!orcamentoId) {
          throw createError('Informe o orçamento aditivo para gravar na OS.', 400);
        }
        const descricao = String(b.aditivoDescricao || serviceDescription || 'Aditivo').trim() || 'Aditivo';
        const idx = additives.findIndex((item) => item.orcamentoId === orcamentoId);
        const entry: BudgetAdditive = { orcamentoId, descricao, valor };
        if (idx >= 0) additives[idx] = entry;
        else additives.push(entry);
        const base = toDec(existing.budgetAmount1) ?? 0;
        const total = roundMoney(base + sumAdditives(additives));
        const row = await persistTotal(existing.id, existing.serviceOrderId, total, {
          budgetAdditives: additives as unknown as Prisma.InputJsonValue,
        });
        return res.status(200).json({
          success: true,
          data: { ...serializePleito(row), action: 'additive' as const },
          message: 'Aditivo gravado na OS. O total é a soma do orçamento com os aditivos.',
        });
      }

      const now = new Date();
      const creationMonth = String(now.getMonth() + 1).padStart(2, '0');
      const creationYear = now.getFullYear();
      const core = await resolvePleitoCreateCore(
        {
          creationMonth,
          creationYear,
          valorPrevisto: 0,
          budgetAmount1: 0,
          valor: 0,
          serviceDescription,
          startDate: b.startDate,
          endDate: b.endDate,
        },
        creationYear,
        {
          costCenterId: contract.costCenterId,
          contractStartDate: contract.startDate,
          contractEndDate: contract.endDate,
        },
        { allowZeroValor: true }
      );

      const orcIdForLink = String(b.orcamentoId ?? '').trim() || null;

      const data: Prisma.PleitoCreateInput = {
        mes: core.mes,
        ano: core.ano,
        valorPrevisto: core.valorPrevisto,
        service_orders: { connect: { id: core.serviceOrderId } },
        creationMonth,
        creationYear,
        startDate: b.startDate ? parseDateInput(String(b.startDate)) : null,
        endDate: b.endDate ? parseDateInput(String(b.endDate)) : null,
        folderNumber,
        divSe,
        serviceDescription,
        budget: '0.00',
        budgetAmount1: 0,
        budgetAdditives: [],
        osTemporaria,
        ...(() => {
          const anteriores = registrarTempAnterior(null);
          return anteriores ? { osTemporariasAnteriores: anteriores as unknown as Prisma.InputJsonValue } : {};
        })(),
        updatedContract: { connect: { id: contractId } },
        ...(orcIdForLink ? { linkedOrcamentoId: orcIdForLink } : {}),
      };

      const row = await criarPleitoComNumero(data);
      if (tempAnterior && !osTemporaria) {
        await propagateOsChangeToDiarios(contractId, tempAnterior, row);
      }
      return res.status(201).json({
        success: true,
        data: { ...serializePleito(row), action: 'created' as const },
        message: 'OS criada com orçamento zerado. O valor entra ao finalizar o orçamento.',
      });
    } catch (error) {
      return next(error);
    }
  }
}
