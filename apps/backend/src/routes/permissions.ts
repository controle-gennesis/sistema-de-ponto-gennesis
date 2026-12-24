import express from 'express';
import { Prisma } from '@prisma/client';
import { pathToModuleKey, PERMISSION_ACCESS_ACTION, PERMISSION_MODULES } from '@sistema-ponto/permission-modules';
import {
  authenticate,
  requireAdministrator,
  requirePermissionManagerOrAdministrator,
  AuthRequest,
} from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { montarRelatorioAcessos, removerAcesso } from '../lib/pageAccessReport';
import { createError } from '../middleware/errorHandler';
import { parseScope } from '../lib/approvalLimits';
import { DEFAULT_EMPLOYEE_ACCESS_MODULE_KEYS } from '@sistema-ponto/permission-modules';
import { getContractGestorCostCenterIds } from '../lib/contractGestorApprovalAccess';
import {
  getUserUnbCostCenterScope,
  getUserStockCostCenterScope,
  userHidesContractOrcamento,
} from '../lib/unbCostCenterScope';
import { getFluigApproverAccessForUser, userCanManageFluigApproverViewers } from '../lib/fluigApproverAccess';
import { filterValidPermissionPayload, removeOrphanUserPermissions } from '../lib/permissionRegistrySync';
import { CONTRACTS_MODULE_KEY } from '../lib/contractAccess';
import {
  DP_RESTRICTED_APPROVE_MODULE_KEY,
  DP_REQUEST_VIEW_CC_MODULE_KEY,
} from '../lib/dpApprovalAccess';
import { isDfAdmLocalLabel, parseDpApprovalSectorsMap, sanitizeDpApprovalSectors } from '../lib/dpApprovalSectors';
import { FD_APPROVE_MODULE_KEY } from '../lib/fdApprovalAccess';
import { FUEL_APPROVE_MODULE_KEY } from '../lib/fuelApprovalAccess';
import { EMPREITEIRO_APPROVE_MODULE_KEY } from '../lib/empreiteiroDailyApprovalAccess';

const ESPELHO_NF_APPROVE_MODULE_KEY = pathToModuleKey('/ponto/controle/aprovar-espelho-nf');
const ORCAMENTO_UNLOCK_MODULE_KEY = pathToModuleKey('/ponto/controle/destrancar-orcamento-fd');

function asStringIdArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === 'string' && id.length > 0);
}

async function safePermissionRows<T>(label: string, query: () => Promise<T[]>): Promise<T[]> {
  try {
    return await query();
  } catch (err) {
    console.warn(`[permissions] ${label}:`, err instanceof Error ? err.message : err);
    return [];
  }
}

async function publicTableExists(tableName: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ c: bigint }[]>`
    SELECT COUNT(*)::bigint AS c
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = ${tableName}
  `;
  return (rows[0]?.c ?? BigInt(0)) > BigInt(0);
}

function hasPrismaDelegate(name: string): boolean {
  return typeof (prisma as any)[name]?.deleteMany === 'function';
}

function prismaModelHasField(modelName: string, fieldName: string): boolean {
  return (
    Prisma.dmmf.datamodel.models
      .find((m) => m.name === modelName)
      ?.fields.some((f) => f.name === fieldName) === true
  );
}

type ContractPermRow = {
  contractId: string;
  accessLiberado: boolean;
  accessOrcamento: boolean;
  accessRelatorios: boolean;
  accessOrdemServico: boolean;
  accessProducaoSemanal: boolean;
  accessReunioes: boolean;
  accessPleitos: boolean;
  accessFaturamento: boolean;
  accessResumo: boolean;
  accessFluig: boolean;
  accessObras: boolean;
  accessEmpreiteiros: boolean;
  accessComprador: boolean;
};

async function loadUserContractPermissionRows(userId: string): Promise<ContractPermRow[]> {
  const canLiberado = prismaModelHasField('UserContractPermission', 'accessLiberado');
  const canReunioes = prismaModelHasField('UserContractPermission', 'accessReunioes');
  const canPleitosFat = prismaModelHasField('UserContractPermission', 'accessPleitos');
  const rows = await safePermissionRows('userContractPermission', () =>
    prisma.userContractPermission.findMany({
      where: { userId },
      select: {
        contractId: true,
        ...(canLiberado ? { accessLiberado: true } : {}),
        accessOrcamento: true,
        accessRelatorios: true,
        accessOrdemServico: true,
        accessProducaoSemanal: true,
        ...(canReunioes ? { accessReunioes: true } : {}),
        ...(canPleitosFat ? { accessPleitos: true, accessFaturamento: true, accessResumo: true } : {}),
        ...(prismaModelHasField('UserContractPermission', 'accessFluig') ? { accessFluig: true } : {}),
        ...(prismaModelHasField('UserContractPermission', 'accessObras') ? { accessObras: true } : {}),
        ...(prismaModelHasField('UserContractPermission', 'accessEmpreiteiros') ? { accessEmpreiteiros: true } : {}),
        ...(prismaModelHasField('UserContractPermission', 'accessComprador') ? { accessComprador: true } : {}),
      },
    })
  );
  return rows.map((r) => ({
    contractId: r.contractId,
    accessLiberado: canLiberado
      ? Boolean((r as { accessLiberado?: boolean }).accessLiberado !== false)
      : true,
    accessOrcamento: r.accessOrcamento,
    accessRelatorios: r.accessRelatorios,
    accessOrdemServico: r.accessOrdemServico,
    accessProducaoSemanal: r.accessProducaoSemanal,
    accessReunioes: canReunioes
      ? Boolean((r as { accessReunioes?: boolean }).accessReunioes)
      : false,
    accessPleitos: canPleitosFat
      ? Boolean((r as { accessPleitos?: boolean }).accessPleitos !== false)
      : r.accessOrdemServico,
    accessFaturamento: canPleitosFat
      ? Boolean((r as { accessFaturamento?: boolean }).accessFaturamento !== false)
      : true,
    accessResumo: canPleitosFat
      ? Boolean((r as { accessResumo?: boolean }).accessResumo !== false)
      : true,
    accessFluig: canPleitosFat
      ? Boolean((r as { accessFluig?: boolean }).accessFluig === true)
      : false,
    accessObras: canPleitosFat
      ? Boolean((r as { accessObras?: boolean }).accessObras === true)
      : false,
    accessEmpreiteiros: Boolean((r as { accessEmpreiteiros?: boolean }).accessEmpreiteiros === true),
    accessComprador: Boolean((r as { accessComprador?: boolean }).accessComprador === true),
  }));
}

function contractFlagsFromRows(rows: ContractPermRow[]) {
  const contractModuleFlags: Record<
    string,
    {
      orcamento: boolean;
      relatorios: boolean;
      ordemServico: boolean;
      producaoSemanal: boolean;
      reunioes: boolean;
      pleitos: boolean;
      faturamento: boolean;
      resumo: boolean;
      fluig: boolean;
      obras: boolean;
      empreiteiros: boolean;
      comprador: boolean;
    }
  > = {};
  for (const r of rows) {
    contractModuleFlags[r.contractId] = {
      orcamento: r.accessOrcamento,
      relatorios: r.accessRelatorios,
      ordemServico: r.accessOrdemServico,
      producaoSemanal: r.accessProducaoSemanal,
      reunioes: r.accessReunioes,
      pleitos: r.accessPleitos,
      faturamento: r.accessFaturamento,
      resumo: r.accessResumo,
      fluig: r.accessFluig,
      obras: r.accessObras,
      empreiteiros: r.accessEmpreiteiros,
      comprador: r.accessComprador,
    };
  }
  return contractModuleFlags;
}

function toDpApprovalSectorsMap(
  rows: Array<{ contractId: string; allowedSectors?: unknown }>
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const row of rows) {
    const sectors = sanitizeDpApprovalSectors(row.allowedSectors);
    if (sectors.length > 0) out[row.contractId] = sectors;
  }
  return out;
}

function toRestrictedSectorsMap(
  rows: Array<{ costCenterId: string; allowedSectors?: unknown }>
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const row of rows) {
    const sectors = sanitizeDpApprovalSectors(row.allowedSectors);
    if (sectors.length > 0) out[row.costCenterId] = sectors;
  }
  return out;
}

function parseSectorsJson(raw: unknown): Record<string, string[]> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return parseDpApprovalSectorsMap(raw);
  }
  return {};
}

async function filterSectorsToDfAdmLocalContracts(
  contractIds: string[],
  sectorsMap: Record<string, string[]>
): Promise<Record<string, string[]>> {
  if (contractIds.length === 0) return {};
  const rows = await prisma.contract.findMany({
    where: { id: { in: contractIds } },
    select: {
      id: true,
      name: true,
      costCenter: { select: { name: true, code: true } },
    },
  });
  const dfIds = new Set(
    rows
      .filter((r) => isDfAdmLocalLabel(r.name, r.costCenter?.name, r.costCenter?.code))
      .map((r) => r.id)
  );
  const out: Record<string, string[]> = {};
  for (const id of contractIds) {
    if (!dfIds.has(id)) continue;
    const sectors = sectorsMap[id] ?? [];
    if (sectors.length > 0) out[id] = sectors;
  }
  return out;
}

async function filterSectorsToDfAdmLocalCostCenters(
  costCenterIds: string[],
  sectorsMap: Record<string, string[]>
): Promise<Record<string, string[]>> {
  if (costCenterIds.length === 0) return {};
  const rows = await prisma.costCenter.findMany({
    where: { id: { in: costCenterIds } },
    select: { id: true, name: true, code: true },
  });
  const dfIds = new Set(
    rows.filter((r) => isDfAdmLocalLabel(r.name, r.code)).map((r) => r.id)
  );
  const out: Record<string, string[]> = {};
  for (const id of costCenterIds) {
    if (!dfIds.has(id)) continue;
    const sectors = sectorsMap[id] ?? [];
    if (sectors.length > 0) out[id] = sectors;
  }
  return out;
}

const router = express.Router();

const MODULES = PERMISSION_MODULES.map((m) => ({ key: m.key, name: m.name, href: m.href }));

type PositionTemplateDelegate = {
  findMany: (args: any) => Promise<any[]>;
  findUnique: (args: any) => Promise<any | null>;
  upsert: (args: any) => Promise<any>;
};

function getPositionTemplateDelegate(): PositionTemplateDelegate | null {
  const delegate = (prisma as any).positionPermissionTemplate as PositionTemplateDelegate | undefined;
  return delegate ?? null;
}

router.use(authenticate);

/** Quem abre cada página do sistema (somente administrador). */
router.get('/page-access', requireAdministrator, async (_req, res, next) => {
  try {
    return res.json({ success: true, data: await montarRelatorioAcessos() });
  } catch (e) {
    return next(e);
  }
});

/** «Remover» da tela Acessos por página. Com `simular`, só mostra o efeito. */
router.post('/page-access/remove', requireAdministrator, async (req, res, next) => {
  try {
    const { userId, href, simular } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof userId !== 'string' || typeof href !== 'string') {
      throw createError('Informe a pessoa e a página', 400);
    }
    const data = await removerAcesso(userId, href, simular === true);
    if (!data) throw createError('Não há permissão marcada para remover aqui. Atualize a tela.', 400);
    return res.json({ success: true, data });
  } catch (e) {
    return next(e);
  }
});

router.get('/contracts', requirePermissionManagerOrAdministrator, async (_req, res, next) => {
  try {
    const contracts = await prisma.contract.findMany({
      select: {
        id: true,
        name: true,
        number: true,
        costCenter: { select: { name: true, code: true } },
      },
      orderBy: { name: 'asc' },
    });
    return res.json({ success: true, data: contracts });
  } catch (e) {
    return next(e);
  }
});

router.get('/cost-centers', requirePermissionManagerOrAdministrator, async (_req, res, next) => {
  try {
    const costCenters = await prisma.costCenter.findMany({
      where: { isActive: true },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    });
    return res.json({ success: true, data: costCenters });
  } catch (e) {
    return next(e);
  }
});

router.get('/modules', async (_req, res, next) => {
  try {
    await removeOrphanUserPermissions();
    return res.json({
      success: true,
      data: {
        modules: MODULES,
      },
    });
  } catch (e) {
    return next(e);
  }
});

router.get('/me', async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) {
      throw createError('Usuário não autenticado', 401);
    }

    if (req.user.isAdmin) {
      const hideContractOrcamento = await userHidesContractOrcamento(req.user.id);
      return res.json({
        success: true,
        data: {
          isAdmin: true,
          permissions: [],
          allowedContractIds: [],
          dpApprovalContractIds: [],
          dpApprovalContractSectors: {},
          restrictedDpApprovalCostCenterIds: [],
          restrictedDpApprovalCostCenterSectors: {},
          fdApprovalContractIds: [],
          fuelApprovalContractIds: [],
          empreiteiroApprovalContractIds: [],
          dpRequestViewCostCenterIds: [],
          espelhoNfApprovalCostCenterIds: [],
          orcamentoUnlockCostCenterIds: [],
          gestorCostCenterIds: [],
          isUnbUser: false,
          unbCostCenterIds: [],
          stockAllowedCostCenterIds: null,
          hideContractOrcamento,
          contractModuleFlags: {},
          fluigApproverFullAccess: true,
          fluigApproverNameKeys: [],
          canManageFluigApproverViewers: true,
        },
      });
    }

    const meUserId = req.user.id;

    const permissions = await prisma.userPermission.findMany({
      where: { userId: meUserId, allowed: true },
      select: {
        module: true,
        action: true,
      },
    });

    const contractPermRows = await loadUserContractPermissionRows(meUserId);

    const canReadDpSectors = prismaModelHasField('UserDpApprovalContract', 'allowedSectors');
    const dpApprovalRows = await safePermissionRows<{ contractId: string; allowedSectors?: unknown }>(
      'me/userDpApprovalContract',
      () =>
        prisma.userDpApprovalContract.findMany({
          where: { userId: meUserId },
          select: {
            contractId: true,
            ...(canReadDpSectors ? { allowedSectors: true } : {}),
          },
        })
    );

    const restrictedDpApprovalRows = await safePermissionRows<{
      costCenterId: string;
      allowedSectors?: unknown;
    }>('me/userRestrictedDpApprovalCostCenter', async () => {
      const delegate = (prisma as any).userRestrictedDpApprovalCostCenter;
      if (!delegate?.findMany) return [];
      const canRead = prismaModelHasField('UserRestrictedDpApprovalCostCenter', 'allowedSectors');
      return delegate.findMany({
        where: { userId: meUserId },
        select: {
          costCenterId: true,
          ...(canRead ? { allowedSectors: true } : {}),
        },
      });
    });

    const fdApprovalContractIds = await safePermissionRows<{ contractId: string }>(
      'me/userFdApprovalContract',
      async () => {
        const delegate = (prisma as any).userFdApprovalContract;
        if (!delegate?.findMany) return [];
        return delegate.findMany({
          where: { userId: meUserId },
          select: { contractId: true },
        });
      }
    );

    const fuelApprovalContractIds = await safePermissionRows<{ contractId: string }>(
      'me/userFuelApprovalContract',
      async () => {
        const delegate = (prisma as any).userFuelApprovalContract;
        if (!delegate?.findMany) return [];
        return delegate.findMany({
          where: { userId: meUserId },
          select: { contractId: true },
        });
      }
    );
    const empreiteiroApprovalContractIds = await safePermissionRows<{ contractId: string }>(
      'me/userEmpreiteiroApprovalContract',
      async () => {
        const delegate = (prisma as any).userEmpreiteiroApprovalContract;
        if (!delegate?.findMany) return [];
        return delegate.findMany({
          where: { userId: meUserId },
          select: { contractId: true },
        });
      }
    );

    const dpRequestViewCostCenterIds = await safePermissionRows<{ costCenterId: string }>(
      'me/userDpRequestViewCostCenter',
      async () => {
        const delegate = (prisma as any).userDpRequestViewCostCenter;
        if (!delegate?.findMany) return [];
        return delegate.findMany({
          where: { userId: meUserId },
          select: { costCenterId: true },
        });
      }
    );

    const espelhoNfApprovalCostCenterIds = await safePermissionRows<{ costCenterId: string }>(
      'me/userEspelhoNfApprovalCostCenter',
      async () => {
        const delegate = (prisma as any).userEspelhoNfApprovalCostCenter;
        if (!delegate?.findMany) return [];
        return delegate.findMany({
          where: { userId: meUserId },
          select: { costCenterId: true },
        });
      }
    );

    const orcamentoUnlockCostCenterIds = await safePermissionRows<{ costCenterId: string }>(
      'me/userOrcamentoUnlockCostCenter',
      async () => {
        const delegate = (prisma as any).userOrcamentoUnlockCostCenter;
        if (!delegate?.findMany) return [];
        return delegate.findMany({
          where: { userId: meUserId },
          select: { costCenterId: true },
        });
      }
    );

    const gestorCostCenterIds = await getContractGestorCostCenterIds(meUserId);
    const unbCostCenterScope = await getUserUnbCostCenterScope(meUserId, false);
    const isUnbUser = unbCostCenterScope !== null;
    const unbCostCenterIds = unbCostCenterScope ?? [];
    const stockAllowedCostCenterIds = await getUserStockCostCenterScope(meUserId, false);
    const hideContractOrcamento = await userHidesContractOrcamento(meUserId);
    const fluigApproverAccess = await getFluigApproverAccessForUser(meUserId, false);
    const canManageFluigApproverViewers = await userCanManageFluigApproverViewers(meUserId, false);

    const contractModuleFlags = contractFlagsFromRows(contractPermRows);
    const allowedContractIds = contractPermRows
      .filter((r) => r.accessLiberado)
      .map((r) => r.contractId);

    return res.json({
      success: true,
      data: {
        isAdmin: false,
        permissions,
        allowedContractIds,
        dpApprovalContractIds: dpApprovalRows.map((r) => r.contractId),
        dpApprovalContractSectors: toDpApprovalSectorsMap(dpApprovalRows),
        restrictedDpApprovalCostCenterIds: restrictedDpApprovalRows.map((r) => r.costCenterId),
        restrictedDpApprovalCostCenterSectors: toRestrictedSectorsMap(restrictedDpApprovalRows),
        fdApprovalContractIds: fdApprovalContractIds.map((r) => r.contractId),
        fuelApprovalContractIds: fuelApprovalContractIds.map((r) => r.contractId),
        empreiteiroApprovalContractIds: empreiteiroApprovalContractIds.map((r) => r.contractId),
        dpRequestViewCostCenterIds: dpRequestViewCostCenterIds.map((r) => r.costCenterId),
        espelhoNfApprovalCostCenterIds: espelhoNfApprovalCostCenterIds.map((r) => r.costCenterId),
        orcamentoUnlockCostCenterIds: orcamentoUnlockCostCenterIds.map((r) => r.costCenterId),
        gestorCostCenterIds,
        isUnbUser,
        unbCostCenterIds,
        stockAllowedCostCenterIds,
        hideContractOrcamento,
        contractModuleFlags,
        fluigApproverFullAccess: fluigApproverAccess.fullAccess,
        fluigApproverNameKeys: fluigApproverAccess.nameKeys,
        canManageFluigApproverViewers,
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/users', requirePermissionManagerOrAdministrator, async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        email: true,
        cpf: true,
        profilePhotoUrl: true,
        employee: {
          select: {
            position: true,
            department: true,
          },
        },
        empreiteiro: { select: { id: true } },
      },
    });

    return res.json({
      success: true,
      data: users,
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/contract-users', requirePermissionManagerOrAdministrator, async (req, res, next) => {
  try {
    const contractId = String(req.query?.contractId || '').trim();
    if (!contractId) {
      throw createError('Parâmetro contractId é obrigatório', 400);
    }

    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      select: { id: true },
    });
    if (!contract) {
      throw createError('Contrato não encontrado', 404);
    }

    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        employee: { is: { position: { not: 'Administrador' } } },
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        cpf: true,
        email: true,
        employee: {
          select: {
            position: true,
            department: true,
          },
        },
      },
    });

    if (users.length === 0) {
      return res.json({ success: true, data: [] });
    }

    const userIds = users.map((u) => u.id);
    const contractsModuleRows = await prisma.userPermission.findMany({
      where: {
        userId: { in: userIds },
        module: CONTRACTS_MODULE_KEY,
        allowed: true,
      },
      select: { userId: true, action: true },
    });
    const contractAccessRows = await prisma.userContractPermission.findMany({
      where: {
        userId: { in: userIds },
        contractId,
        // Só quem tem o contrato Liberado (a linha pode existir só com Comprador, por exemplo).
        accessLiberado: true,
      },
      select: { userId: true },
    });

    const hasContractsModuleByUser = new Set<string>(
      contractsModuleRows.filter((r) => r.action === PERMISSION_ACCESS_ACTION).map((r) => r.userId)
    );
    const hasContractAccessByUser = new Set<string>(contractAccessRows.map((r) => r.userId));

    return res.json({
      success: true,
      data: users.map((u) => ({
        ...u,
        hasContractsModule: hasContractsModuleByUser.has(u.id),
        hasContractAccess: hasContractAccessByUser.has(u.id),
      })),
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/users/:userId', requirePermissionManagerOrAdministrator, async (req, res, next) => {
  try {
    const { userId } = req.params;
    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        profilePhotoUrl: true,
        employee: {
          select: {
            position: true,
          },
        },
      },
    });

    if (!targetUser) {
      throw createError('Usuário não encontrado', 404);
    }

    const isAdmin = (targetUser.employee?.position || '').toLowerCase() === 'administrador';

    const permissions = isAdmin
      ? []
      : await prisma.userPermission.findMany({
          where: { userId, allowed: true },
          select: { module: true, action: true },
        });

    const contractPermRows = isAdmin ? [] : await loadUserContractPermissionRows(userId);

    const canReadDpSectorsUser = prismaModelHasField('UserDpApprovalContract', 'allowedSectors');
    const dpApprovalRows = isAdmin
      ? []
      : await safePermissionRows<{ contractId: string; allowedSectors?: unknown }>(
          'userDpApprovalContract',
          () =>
            prisma.userDpApprovalContract.findMany({
              where: { userId },
              select: {
                contractId: true,
                ...(canReadDpSectorsUser ? { allowedSectors: true } : {}),
              },
            })
        );

    const canReadRestrictedSectors = prismaModelHasField(
      'UserRestrictedDpApprovalCostCenter',
      'allowedSectors'
    );
    const restrictedDpApprovalRows = isAdmin
      ? []
      : await safePermissionRows<{ costCenterId: string; allowedSectors?: unknown }>(
          'userRestrictedDpApprovalCostCenter',
          async () => {
            const delegate = (prisma as any).userRestrictedDpApprovalCostCenter;
            if (!delegate?.findMany) return [];
            return delegate.findMany({
              where: { userId },
              select: {
                costCenterId: true,
                ...(canReadRestrictedSectors ? { allowedSectors: true } : {}),
              },
            });
          }
        );

    const fdApprovalContractIds = isAdmin
      ? []
      : await safePermissionRows<{ contractId: string }>('userFdApprovalContract', async () => {
          const delegate = (prisma as any).userFdApprovalContract;
          if (!delegate?.findMany) return [];
          return delegate.findMany({
            where: { userId },
            select: { contractId: true },
          });
        });

    const fuelApprovalContractIds = isAdmin
      ? []
      : await safePermissionRows<{ contractId: string }>('userFuelApprovalContract', async () => {
          const delegate = (prisma as any).userFuelApprovalContract;
          if (!delegate?.findMany) return [];
          return delegate.findMany({
            where: { userId },
            select: { contractId: true },
          });
        });
    const empreiteiroApprovalContractIds = isAdmin
      ? []
      : await safePermissionRows<{ contractId: string }>('userEmpreiteiroApprovalContract', async () => {
          const delegate = (prisma as any).userEmpreiteiroApprovalContract;
          if (!delegate?.findMany) return [];
          return delegate.findMany({
            where: { userId },
            select: { contractId: true },
          });
        });

    const dpRequestViewCostCenterIds = isAdmin
      ? []
      : await safePermissionRows<{ costCenterId: string }>('userDpRequestViewCostCenter', async () => {
          const delegate = (prisma as any).userDpRequestViewCostCenter;
          if (!delegate?.findMany) return [];
          return delegate.findMany({
            where: { userId },
            select: { costCenterId: true },
          });
        });

    const espelhoNfApprovalCostCenterIds = isAdmin
      ? []
      : await safePermissionRows<{ costCenterId: string }>('userEspelhoNfApprovalCostCenter', async () => {
          const delegate = (prisma as any).userEspelhoNfApprovalCostCenter;
          if (!delegate?.findMany) return [];
          return delegate.findMany({
            where: { userId },
            select: { costCenterId: true },
          });
        });

    const orcamentoUnlockCostCenterIds = isAdmin
      ? []
      : await safePermissionRows<{ costCenterId: string }>('userOrcamentoUnlockCostCenter', async () => {
          const delegate = (prisma as any).userOrcamentoUnlockCostCenter;
          if (!delegate?.findMany) return [];
          return delegate.findMany({
            where: { userId },
            select: { costCenterId: true },
          });
        });

    const contractModuleFlags = contractFlagsFromRows(contractPermRows);
    const allowedContractIds = contractPermRows
      .filter((r) => r.accessLiberado)
      .map((r) => r.contractId);

    return res.json({
      success: true,
      data: {
        user: targetUser,
        isAdmin,
        permissions,
        allowedContractIds,
        dpApprovalContractIds: dpApprovalRows.map((r) => r.contractId),
        dpApprovalContractSectors: toDpApprovalSectorsMap(dpApprovalRows),
        restrictedDpApprovalCostCenterIds: restrictedDpApprovalRows.map((r) => r.costCenterId),
        restrictedDpApprovalCostCenterSectors: toRestrictedSectorsMap(restrictedDpApprovalRows),
        fdApprovalContractIds: fdApprovalContractIds.map((r) => r.contractId),
        fuelApprovalContractIds: fuelApprovalContractIds.map((r) => r.contractId),
        empreiteiroApprovalContractIds: empreiteiroApprovalContractIds.map((r) => r.contractId),
        dpRequestViewCostCenterIds: dpRequestViewCostCenterIds.map((r) => r.costCenterId),
        espelhoNfApprovalCostCenterIds: espelhoNfApprovalCostCenterIds.map((r) => r.costCenterId),
        orcamentoUnlockCostCenterIds: orcamentoUnlockCostCenterIds.map((r) => r.costCenterId),
        contractModuleFlags,
      },
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * Grava as permissões de um usuário (mesmo formato da tela). Usado pela tela e pelos perfis de acesso.
 */
export async function applyUserPermissionsPayload(userId: string, body: any, actorId: string): Promise<void> {
  {
    const receivedPermissions = Array.isArray(body?.permissions) ? body.permissions : [];
    const rawContractIds = body?.allowedContractIds;
    const shouldSyncContracts = Array.isArray(rawContractIds);
    const rawDpApproval = body?.dpApprovalContractIds;
    const shouldSyncDpApproval = Array.isArray(rawDpApproval);
    const rawDpApprovalSectors = parseDpApprovalSectorsMap(body?.dpApprovalContractSectors);
    const rawRestrictedCc = body?.restrictedDpApprovalCostCenterIds;
    const shouldSyncRestrictedCc = Array.isArray(rawRestrictedCc);
    const rawRestrictedCcSectors = parseDpApprovalSectorsMap(
      body?.restrictedDpApprovalCostCenterSectors
    );
    const rawFdContracts = body?.fdApprovalContractIds;
    const shouldSyncFdContracts = Array.isArray(rawFdContracts);
    const rawFuelContracts = body?.fuelApprovalContractIds;
    const shouldSyncFuelContracts = Array.isArray(rawFuelContracts);
    const rawEmpreiteiroContracts = body?.empreiteiroApprovalContractIds;
    const shouldSyncEmpreiteiroContracts = Array.isArray(rawEmpreiteiroContracts);
    const rawViewCc = body?.dpRequestViewCostCenterIds;
    const shouldSyncViewCc = Array.isArray(rawViewCc);
    const rawEspelhoCc = body?.espelhoNfApprovalCostCenterIds;
    const shouldSyncEspelhoCc = Array.isArray(rawEspelhoCc);
    const rawUnlockCc = body?.orcamentoUnlockCostCenterIds;
    const shouldSyncUnlockCc = Array.isArray(rawUnlockCc);
    type ContractFlags = {
      orcamento?: boolean;
      relatorios?: boolean;
      ordemServico?: boolean;
      producaoSemanal?: boolean;
      reunioes?: boolean;
      pleitos?: boolean;
      faturamento?: boolean;
      resumo?: boolean;
      fluig?: boolean;
      obras?: boolean;
      empreiteiros?: boolean;
      comprador?: boolean;
    };
    const rawModuleFlags: Record<string, ContractFlags> =
      body?.contractModuleFlags && typeof body.contractModuleFlags === 'object'
        ? (body.contractModuleFlags as Record<string, ContractFlags>)
        : {};

    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        employee: {
          select: {
            position: true,
          },
        },
      },
    });

    if (!targetUser) {
      throw createError('Usuário não encontrado', 404);
    }

    const isAdmin = (targetUser.employee?.position || '').toLowerCase() === 'administrador';
    if (isAdmin) {
      throw createError('Administrador possui acesso total automático e não pode ser editado', 400);
    }

    const rawPayload = filterValidPermissionPayload(
      receivedPermissions
        .map((p: any) => {
          if (typeof p === 'string') return { module: p };
          if (typeof p?.module === 'string') return { module: p.module, action: p.action };
          return null;
        })
        .filter(Boolean) as Array<{ module: string; action?: string }>
    );
    const normalized = Array.from(
      new Map(rawPayload.map((p) => [`${p.module}:${p.action}`, p])).values()
    );

    const existingCount = await prisma.userPermission.count({ where: { userId } });
    const confirmClear = body?.confirmClear === true;
    if (existingCount > 0 && normalized.length === 0 && !confirmClear) {
      throw createError(
        'Recusado: isso apagaria todas as permissões deste usuário. Confirme se for intencional.',
        400
      );
    }

    let contractIdsToSave: string[] = [];
    let liberadoContractIds = new Set<string>();
    if (shouldSyncContracts) {
      liberadoContractIds = new Set(
        rawContractIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
      );
      const flaggedIds = Object.entries(rawModuleFlags)
        .filter(([, flags]) =>
          Boolean(
            flags?.orcamento ||
              flags?.relatorios ||
              flags?.ordemServico ||
              flags?.producaoSemanal ||
              flags?.reunioes ||
              flags?.pleitos ||
              flags?.faturamento ||
              flags?.resumo ||
              flags?.comprador
          )
        )
        .map(([id]) => id);
      contractIdsToSave = [...new Set([...liberadoContractIds, ...flaggedIds])];
      // Liberado define escopo operacional (Caixinha, FD, Orçamentos…).
      // Abrir a ficha sensível exige também o módulo Contratos em Acesso — sem forçar aqui.
      if (contractIdsToSave.length > 0) {
        const existing = await prisma.contract.findMany({
          where: { id: { in: contractIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        contractIdsToSave = contractIdsToSave.filter((id) => ok.has(id));
        liberadoContractIds = new Set([...liberadoContractIds].filter((id) => ok.has(id)));
      }
    }

    let dpApprovalIdsToSave: string[] = [];
    if (shouldSyncDpApproval) {
      dpApprovalIdsToSave = rawDpApproval.filter((id: unknown) => typeof id === 'string' && id.length > 0);
      if (dpApprovalIdsToSave.length > 0) {
        const existing = await prisma.contract.findMany({
          where: { id: { in: dpApprovalIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        dpApprovalIdsToSave = dpApprovalIdsToSave.filter((id) => ok.has(id));
      }
      let allowedContractSet: Set<string>;
      if (shouldSyncContracts) {
        allowedContractSet = new Set(contractIdsToSave);
      } else {
        const cur = await prisma.userContractPermission.findMany({
          where: { userId },
          select: { contractId: true },
        });
        allowedContractSet = new Set(cur.map((r) => r.contractId));
      }
      dpApprovalIdsToSave = dpApprovalIdsToSave.filter((id) => allowedContractSet.has(id));
    }

    const dpApprovalSectorsToSave = shouldSyncDpApproval
      ? await filterSectorsToDfAdmLocalContracts(dpApprovalIdsToSave, rawDpApprovalSectors)
      : {};
    const canWriteDpSectors = prismaModelHasField('UserDpApprovalContract', 'allowedSectors');

    let restrictedCcIdsToSave: string[] = [];
    if (shouldSyncRestrictedCc) {
      const hasRestrictedPerm = normalized.some((p) => p.module === DP_RESTRICTED_APPROVE_MODULE_KEY);
      restrictedCcIdsToSave = hasRestrictedPerm ? asStringIdArray(rawRestrictedCc) : [];
      if (restrictedCcIdsToSave.length > 0) {
        const existing = await prisma.costCenter.findMany({
          where: { id: { in: restrictedCcIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        restrictedCcIdsToSave = restrictedCcIdsToSave.filter((id) => ok.has(id));
      }
    }

    const restrictedCcSectorsToSave = shouldSyncRestrictedCc
      ? await filterSectorsToDfAdmLocalCostCenters(restrictedCcIdsToSave, rawRestrictedCcSectors)
      : {};
    const canWriteRestrictedSectors = prismaModelHasField(
      'UserRestrictedDpApprovalCostCenter',
      'allowedSectors'
    );

    let fdContractIdsToSave: string[] = [];
    if (shouldSyncFdContracts) {
      const hasFdPerm = normalized.some((p) => p.module === FD_APPROVE_MODULE_KEY);
      fdContractIdsToSave = hasFdPerm ? asStringIdArray(rawFdContracts) : [];
      if (fdContractIdsToSave.length > 0) {
        const existing = await prisma.contract.findMany({
          where: { id: { in: fdContractIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        fdContractIdsToSave = fdContractIdsToSave.filter((id) => ok.has(id));
      }
    }

    let fuelContractIdsToSave: string[] = [];
    if (shouldSyncFuelContracts) {
      const hasFuelPerm = normalized.some((p) => p.module === FUEL_APPROVE_MODULE_KEY);
      fuelContractIdsToSave = hasFuelPerm ? asStringIdArray(rawFuelContracts) : [];
      if (fuelContractIdsToSave.length > 0) {
        const existing = await prisma.contract.findMany({
          where: { id: { in: fuelContractIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        fuelContractIdsToSave = fuelContractIdsToSave.filter((id) => ok.has(id));
      }
    }
    let empreiteiroContractIdsToSave: string[] = [];
    if (shouldSyncEmpreiteiroContracts) {
      const hasEmpreiteiroPerm = normalized.some((p) => p.module === EMPREITEIRO_APPROVE_MODULE_KEY);
      empreiteiroContractIdsToSave = hasEmpreiteiroPerm ? asStringIdArray(rawEmpreiteiroContracts) : [];
      if (empreiteiroContractIdsToSave.length > 0) {
        const existing = await prisma.contract.findMany({
          where: { id: { in: empreiteiroContractIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        empreiteiroContractIdsToSave = empreiteiroContractIdsToSave.filter((id) => ok.has(id));
      }
    }

    let viewCcIdsToSave: string[] = [];
    if (shouldSyncViewCc) {
      const hasViewPerm = normalized.some((p) => p.module === DP_REQUEST_VIEW_CC_MODULE_KEY);
      viewCcIdsToSave = hasViewPerm ? asStringIdArray(rawViewCc) : [];
      if (viewCcIdsToSave.length > 0) {
        const existing = await prisma.costCenter.findMany({
          where: { id: { in: viewCcIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        viewCcIdsToSave = viewCcIdsToSave.filter((id) => ok.has(id));
      }
    }

    let espelhoCcIdsToSave: string[] = [];
    if (shouldSyncEspelhoCc) {
      const hasEspelhoPerm = normalized.some((p) => p.module === ESPELHO_NF_APPROVE_MODULE_KEY);
      espelhoCcIdsToSave = hasEspelhoPerm ? asStringIdArray(rawEspelhoCc) : [];
      if (espelhoCcIdsToSave.length > 0) {
        const existing = await prisma.costCenter.findMany({
          where: { id: { in: espelhoCcIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        espelhoCcIdsToSave = espelhoCcIdsToSave.filter((id) => ok.has(id));
      }
    }

    let unlockCcIdsToSave: string[] = [];
    if (shouldSyncUnlockCc) {
      const hasUnlockPerm = normalized.some((p) => p.module === ORCAMENTO_UNLOCK_MODULE_KEY);
      unlockCcIdsToSave = hasUnlockPerm ? asStringIdArray(rawUnlockCc) : [];
      if (unlockCcIdsToSave.length > 0) {
        const existing = await prisma.costCenter.findMany({
          where: { id: { in: unlockCcIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        unlockCcIdsToSave = unlockCcIdsToSave.filter((id) => ok.has(id));
      }
    }

    const canWriteReunioes = prismaModelHasField('UserContractPermission', 'accessReunioes');
    const canWritePleitosFat = prismaModelHasField('UserContractPermission', 'accessPleitos');
    const canWriteLiberado = prismaModelHasField('UserContractPermission', 'accessLiberado');
    const canSyncRestrictedCcTable =
      shouldSyncRestrictedCc &&
      hasPrismaDelegate('userRestrictedDpApprovalCostCenter') &&
      (await publicTableExists('user_restricted_dp_approval_cost_centers'));
    const canSyncFdContractsTable =
      shouldSyncFdContracts &&
      hasPrismaDelegate('userFdApprovalContract') &&
      (await publicTableExists('user_fd_approval_contracts'));
    const canSyncFuelContractsTable =
      shouldSyncFuelContracts &&
      hasPrismaDelegate('userFuelApprovalContract') &&
      (await publicTableExists('user_fuel_approval_contracts'));
    const canSyncEmpreiteiroContractsTable =
      shouldSyncEmpreiteiroContracts &&
      hasPrismaDelegate('userEmpreiteiroApprovalContract') &&
      (await publicTableExists('user_empreiteiro_approval_contracts'));
    const canSyncViewCcTable =
      shouldSyncViewCc &&
      hasPrismaDelegate('userDpRequestViewCostCenter') &&
      (await publicTableExists('user_dp_request_view_cost_centers'));
    const canSyncEspelhoCcTable =
      shouldSyncEspelhoCc &&
      hasPrismaDelegate('userEspelhoNfApprovalCostCenter') &&
      (await publicTableExists('user_espelho_nf_approval_cost_centers'));
    const canSyncUnlockCcTable =
      shouldSyncUnlockCc &&
      hasPrismaDelegate('userOrcamentoUnlockCostCenter') &&
      (await publicTableExists('user_orcamento_unlock_cost_centers'));

    await prisma.$transaction(async (tx) => {
      // Serializa saves concorrentes do mesmo usuário (auto-save com debounce no front).
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;

      await tx.userPermission.deleteMany({
        where: { userId },
      });

      if (normalized.length > 0) {
        await tx.userPermission.createMany({
          data: normalized.map((p) => ({
            userId,
            module: p.module,
            action: p.action,
            allowed: true,
            updatedBy: actorId,
          })),
        });
      }

      if (shouldSyncContracts) {
        await tx.userContractPermission.deleteMany({ where: { userId } });
        if (contractIdsToSave.length > 0) {
          await tx.userContractPermission.createMany({
            data: contractIdsToSave.map((contractId) => {
              const flags = rawModuleFlags[contractId] ?? {};
              const liberado = liberadoContractIds.has(contractId);
              return {
                userId,
                contractId,
                updatedBy: actorId,
                ...(canWriteLiberado ? { accessLiberado: liberado } : {}),
                accessOrcamento: flags.orcamento === true,
                accessRelatorios: flags.relatorios === true,
                accessOrdemServico: flags.ordemServico === true,
                accessProducaoSemanal: flags.producaoSemanal === true,
                ...(canWriteReunioes ? { accessReunioes: flags.reunioes === true } : {}),
                ...(canWritePleitosFat
                  ? {
                      accessPleitos: flags.pleitos === true,
                      accessFaturamento: flags.faturamento === true,
                      accessResumo: flags.resumo === true,
                    }
                  : {}),
                ...(prismaModelHasField('UserContractPermission', 'accessFluig')
                  ? { accessFluig: flags.fluig === true }
                  : {}),
                ...(prismaModelHasField('UserContractPermission', 'accessObras')
                  ? { accessObras: flags.obras === true }
                  : {}),
                ...(prismaModelHasField('UserContractPermission', 'accessEmpreiteiros')
                  ? { accessEmpreiteiros: flags.empreiteiros === true }
                  : {}),
                ...(prismaModelHasField('UserContractPermission', 'accessComprador')
                  ? { accessComprador: flags.comprador === true }
                  : {}),
              };
            }),
          });
        }
      }

      if (shouldSyncDpApproval) {
        await tx.userDpApprovalContract.deleteMany({ where: { userId } });
        if (dpApprovalIdsToSave.length > 0) {
          await tx.userDpApprovalContract.createMany({
            data: dpApprovalIdsToSave.map((contractId) => ({
              userId,
              contractId,
              updatedBy: actorId,
              ...(canWriteDpSectors
                ? { allowedSectors: (dpApprovalSectorsToSave[contractId] ?? []) as Prisma.InputJsonValue }
                : {}),
            })),
          });
        }
      }

      if (canSyncRestrictedCcTable) {
        await tx.userRestrictedDpApprovalCostCenter.deleteMany({ where: { userId } });
        if (restrictedCcIdsToSave.length > 0) {
          await tx.userRestrictedDpApprovalCostCenter.createMany({
            data: restrictedCcIdsToSave.map((costCenterId) => ({
              userId,
              costCenterId,
              updatedBy: actorId,
              ...(canWriteRestrictedSectors
                ? {
                    allowedSectors: (restrictedCcSectorsToSave[costCenterId] ??
                      []) as Prisma.InputJsonValue,
                  }
                : {}),
            })),
          });
        }
      }

      if (canSyncFdContractsTable) {
        await tx.userFdApprovalContract.deleteMany({ where: { userId } });
        if (fdContractIdsToSave.length > 0) {
          await tx.userFdApprovalContract.createMany({
            data: fdContractIdsToSave.map((contractId) => ({
              userId,
              contractId,
              updatedBy: actorId,
            })),
          });
        }
      }

      if (canSyncFuelContractsTable) {
        await tx.userFuelApprovalContract.deleteMany({ where: { userId } });
        if (fuelContractIdsToSave.length > 0) {
          await tx.userFuelApprovalContract.createMany({
            data: fuelContractIdsToSave.map((contractId) => ({
              userId,
              contractId,
              updatedBy: actorId,
            })),
          });
        }
      }
      if (canSyncEmpreiteiroContractsTable) {
        await tx.userEmpreiteiroApprovalContract.deleteMany({ where: { userId } });
        if (empreiteiroContractIdsToSave.length > 0) {
          await tx.userEmpreiteiroApprovalContract.createMany({
            data: empreiteiroContractIdsToSave.map((contractId) => ({
              userId,
              contractId,
              updatedBy: actorId,
            })),
          });
        }
      }

      if (canSyncViewCcTable) {
        await tx.userDpRequestViewCostCenter.deleteMany({ where: { userId } });
        if (viewCcIdsToSave.length > 0) {
          await tx.userDpRequestViewCostCenter.createMany({
            data: viewCcIdsToSave.map((costCenterId) => ({
              userId,
              costCenterId,
              updatedBy: actorId,
            })),
          });
        }
      }

      if (canSyncEspelhoCcTable) {
        await tx.userEspelhoNfApprovalCostCenter.deleteMany({ where: { userId } });
        if (espelhoCcIdsToSave.length > 0) {
          await tx.userEspelhoNfApprovalCostCenter.createMany({
            data: espelhoCcIdsToSave.map((costCenterId) => ({
              userId,
              costCenterId,
              updatedBy: actorId,
            })),
          });
        }
      }

      if (canSyncUnlockCcTable) {
        await tx.userOrcamentoUnlockCostCenter.deleteMany({ where: { userId } });
        if (unlockCcIdsToSave.length > 0) {
          await tx.userOrcamentoUnlockCostCenter.createMany({
            data: unlockCcIdsToSave.map((costCenterId) => ({
              userId,
              costCenterId,
              updatedBy: actorId,
            })),
          });
        }
      }
    });

  }
}

router.put('/users/:userId', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const { userId } = req.params;
    await applyUserPermissionsPayload(userId, req.body, req.user!.id);
    // Ajuste individual em quem está num perfil: marca como personalizado (o perfil não sobrescreve depois).
    await prisma.accessProfileMember.updateMany({ where: { userId, customized: false }, data: { customized: true } });
    return res.json({
      success: true,
      message: 'Permissões atualizadas com sucesso',
    });
  } catch (error) {
    return next(error);
  }
});

function slugifyPositionLabel(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

/** Cargos distintos cadastrados (exceto Administrador), para templates por cargo. */
router.get('/positions', requireAdministrator, async (_req, res, next) => {
  try {
    const rows = await prisma.employee.findMany({
      select: { position: true },
      where: { position: { not: 'Administrador' } },
    });
    const uniq = [...new Set(rows.map((r) => r.position).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'pt-BR')
    );
    return res.json({ success: true, data: uniq });
  } catch (e) {
    return next(e);
  }
});

/** Lista de cargos com contagem de permissões no template (para tabela na UI). */
router.get('/position-summaries', requireAdministrator, async (_req, res, next) => {
  try {
    const rows = await prisma.employee.findMany({
      select: { position: true },
      where: { position: { not: 'Administrador' } },
    });
    const positions = [...new Set(rows.map((r) => r.position).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'pt-BR')
    );
    const positionTemplates = getPositionTemplateDelegate();
    if (!positionTemplates) {
      return res.json({ success: true, data: positions.map((position) => ({
        position,
        slug: slugifyPositionLabel(position) || 'cargo',
        permissionCount: 0,
        contractsAllowed: 0,
      })) });
    }
    const templates = await positionTemplates.findMany({
      select: { position: true, permissions: true, allowedContractIds: true },
    });
    const byPos = new Map(templates.map((t) => [t.position, t]));
    const data = positions.map((position) => {
      const t = byPos.get(position);
      const perms = t?.permissions;
      const permissionCount = Array.isArray(perms) ? perms.length : 0;
      const idsRaw = t?.allowedContractIds;
      const contractsAllowed = Array.isArray(idsRaw) ? idsRaw.filter((x): x is string => typeof x === 'string').length : 0;
      return {
        position,
        slug: slugifyPositionLabel(position) || 'cargo',
        permissionCount,
        contractsAllowed,
      };
    });
    return res.json({ success: true, data });
  } catch (e) {
    return next(e);
  }
});

router.get('/position-template', requireAdministrator, async (req, res, next) => {
  try {
    const position = String(req.query.position ?? '').trim();
    if (!position) {
      throw createError('Parâmetro position é obrigatório', 400);
    }
    const positionTemplates = getPositionTemplateDelegate();
    if (!positionTemplates) {
      return res.json({
        success: true,
        data: {
          position,
          permissions: [],
          allowedContractIds: [],
          dpApprovalContractIds: [],
          dpApprovalContractSectors: {},
          restrictedDpApprovalCostCenterIds: [],
          restrictedDpApprovalCostCenterSectors: {},
          fdApprovalContractIds: [],
          fuelApprovalContractIds: [],
          empreiteiroApprovalContractIds: [],
          dpRequestViewCostCenterIds: [],
          espelhoNfApprovalCostCenterIds: [],
          contractModuleFlags: {},
        },
      });
    }
    const row = await positionTemplates.findUnique({
      where: { position },
    });
    if (!row) {
      return res.json({
        success: true,
        data: {
          position,
          permissions: [],
          allowedContractIds: [],
          dpApprovalContractIds: [],
          dpApprovalContractSectors: {},
          restrictedDpApprovalCostCenterIds: [],
          restrictedDpApprovalCostCenterSectors: {},
          fdApprovalContractIds: [],
          fuelApprovalContractIds: [],
          empreiteiroApprovalContractIds: [],
          dpRequestViewCostCenterIds: [],
          espelhoNfApprovalCostCenterIds: [],
          contractModuleFlags: {},
        },
      });
    }
    const perms = row.permissions;
    const permissions = Array.isArray(perms) ? perms : [];
    const idsRaw = row.allowedContractIds;
    const allowedContractIds = Array.isArray(idsRaw)
      ? idsRaw.filter((x): x is string => typeof x === 'string')
      : [];
    const idsRawDp = (row as { dpApprovalContractIds?: unknown }).dpApprovalContractIds;
    const dpApprovalContractIds = Array.isArray(idsRawDp)
      ? idsRawDp.filter((x): x is string => typeof x === 'string')
      : [];
    const dpApprovalContractSectors = parseSectorsJson(
      (row as { dpApprovalContractSectors?: unknown }).dpApprovalContractSectors
    );
    const idsRawRestricted = (row as { restrictedDpApprovalCostCenterIds?: unknown })
      .restrictedDpApprovalCostCenterIds;
    const restrictedDpApprovalCostCenterIds = Array.isArray(idsRawRestricted)
      ? idsRawRestricted.filter((x): x is string => typeof x === 'string')
      : [];
    const restrictedDpApprovalCostCenterSectors = parseSectorsJson(
      (row as { restrictedDpApprovalCostCenterSectors?: unknown }).restrictedDpApprovalCostCenterSectors
    );
    const idsRawFdContracts = (row as { fdApprovalContractIds?: unknown }).fdApprovalContractIds;
    const fdApprovalContractIds = Array.isArray(idsRawFdContracts)
      ? idsRawFdContracts.filter((x): x is string => typeof x === 'string')
      : [];
    const idsRawFuelContracts = (row as { fuelApprovalContractIds?: unknown }).fuelApprovalContractIds;
    const fuelApprovalContractIds = Array.isArray(idsRawFuelContracts)
      ? idsRawFuelContracts.filter((x): x is string => typeof x === 'string')
      : [];
    const idsRawEmpreiteiroContracts = (row as { empreiteiroApprovalContractIds?: unknown }).empreiteiroApprovalContractIds;
    const empreiteiroApprovalContractIds = Array.isArray(idsRawEmpreiteiroContracts)
      ? idsRawEmpreiteiroContracts.filter((x): x is string => typeof x === 'string')
      : [];
    const idsRawView = (row as { dpRequestViewCostCenterIds?: unknown }).dpRequestViewCostCenterIds;
    const dpRequestViewCostCenterIds = Array.isArray(idsRawView)
      ? idsRawView.filter((x): x is string => typeof x === 'string')
      : [];
    const idsRawEspelho = (row as { espelhoNfApprovalCostCenterIds?: unknown }).espelhoNfApprovalCostCenterIds;
    const espelhoNfApprovalCostCenterIds = Array.isArray(idsRawEspelho)
      ? idsRawEspelho.filter((x): x is string => typeof x === 'string')
      : [];
    const rawFlags = (row as { contractModuleFlags?: unknown }).contractModuleFlags;
    const contractModuleFlags =
      rawFlags && typeof rawFlags === 'object' && !Array.isArray(rawFlags)
        ? (rawFlags as Record<string, unknown>)
        : {};
    return res.json({
      success: true,
      data: {
        position,
        permissions,
        allowedContractIds,
        dpApprovalContractIds,
        dpApprovalContractSectors,
        restrictedDpApprovalCostCenterIds,
        restrictedDpApprovalCostCenterSectors,
        fdApprovalContractIds,
        fuelApprovalContractIds,
        empreiteiroApprovalContractIds,
        dpRequestViewCostCenterIds,
        espelhoNfApprovalCostCenterIds,
        contractModuleFlags,
      },
    });
  } catch (e) {
    return next(e);
  }
});

router.put('/position-template', requireAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const positionTemplates = getPositionTemplateDelegate();
    if (!positionTemplates) {
      throw createError(
        'Modelo de template por cargo indisponível. Rode as migrações e gere o Prisma Client.',
        500
      );
    }
    const position = String(req.body?.position ?? '').trim();
    if (!position) {
      throw createError('Cargo (position) é obrigatório', 400);
    }
    if (position.toLowerCase() === 'administrador') {
      throw createError('Não é possível definir template para o cargo Administrador', 400);
    }
    const receivedPermissions = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const rawContractIds = req.body?.allowedContractIds;
    const shouldSyncContracts = Array.isArray(rawContractIds);
    const rawDpApproval = req.body?.dpApprovalContractIds;
    const shouldSyncDpApproval = Array.isArray(rawDpApproval);
    const rawDpApprovalSectorsPos = parseDpApprovalSectorsMap(req.body?.dpApprovalContractSectors);
    const rawRestrictedCc = req.body?.restrictedDpApprovalCostCenterIds;
    const shouldSyncRestrictedCc = Array.isArray(rawRestrictedCc);
    const rawRestrictedCcSectorsPos = parseDpApprovalSectorsMap(
      req.body?.restrictedDpApprovalCostCenterSectors
    );
    const rawFdContracts = req.body?.fdApprovalContractIds;
    const shouldSyncFdContracts = Array.isArray(rawFdContracts);
    const rawFuelContracts = req.body?.fuelApprovalContractIds;
    const shouldSyncFuelContracts = Array.isArray(rawFuelContracts);
    const rawEmpreiteiroContracts = req.body?.empreiteiroApprovalContractIds;
    const shouldSyncEmpreiteiroContracts = Array.isArray(rawEmpreiteiroContracts);
    const rawViewCc = req.body?.dpRequestViewCostCenterIds;
    const shouldSyncViewCc = Array.isArray(rawViewCc);
    const rawEspelhoCc = req.body?.espelhoNfApprovalCostCenterIds;
    const shouldSyncEspelhoCc = Array.isArray(rawEspelhoCc);
    type PosContractFlags = {
      orcamento?: boolean;
      relatorios?: boolean;
      ordemServico?: boolean;
      producaoSemanal?: boolean;
      reunioes?: boolean;
      pleitos?: boolean;
      faturamento?: boolean;
      resumo?: boolean;
      fluig?: boolean;
      obras?: boolean;
      empreiteiros?: boolean;
    };
    const rawModuleFlagsPos: Record<string, PosContractFlags> =
      req.body?.contractModuleFlags && typeof req.body.contractModuleFlags === 'object'
        ? (req.body.contractModuleFlags as Record<string, PosContractFlags>)
        : {};

    const rawPayload = filterValidPermissionPayload(
      receivedPermissions
        .map((p: any) => {
          if (typeof p === 'string') return { module: p };
          if (typeof p?.module === 'string') return { module: p.module, action: p.action };
          return null;
        })
        .filter(Boolean) as Array<{ module: string; action?: string }>
    );
    const normalized = Array.from(
      new Map(rawPayload.map((p) => [`${p.module}:${p.action}`, p])).values()
    );

    let contractIdsToSave: string[] = [];
    if (shouldSyncContracts) {
      contractIdsToSave = rawContractIds.filter((id: unknown) => typeof id === 'string' && id.length > 0);
      if (contractIdsToSave.length > 0) {
        const existing = await prisma.contract.findMany({
          where: { id: { in: contractIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        contractIdsToSave = contractIdsToSave.filter((id) => ok.has(id));
      }
    }

    let dpApprovalIdsToSave: string[] = [];
    if (shouldSyncDpApproval) {
      dpApprovalIdsToSave = rawDpApproval.filter((id: unknown) => typeof id === 'string' && id.length > 0);
      if (dpApprovalIdsToSave.length > 0) {
        const existing = await prisma.contract.findMany({
          where: { id: { in: dpApprovalIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        dpApprovalIdsToSave = dpApprovalIdsToSave.filter((id) => ok.has(id));
      }
      let allowedTemplateContracts: Set<string>;
      if (shouldSyncContracts) {
        allowedTemplateContracts = new Set(contractIdsToSave);
      } else {
        const row = await positionTemplates.findUnique({
          where: { position },
          select: { allowedContractIds: true },
        });
        const raw = row?.allowedContractIds;
        allowedTemplateContracts = new Set(
          Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
        );
      }
      dpApprovalIdsToSave = dpApprovalIdsToSave.filter((id) => allowedTemplateContracts.has(id));
    }

    const dpApprovalSectorsToSavePos = shouldSyncDpApproval
      ? await filterSectorsToDfAdmLocalContracts(dpApprovalIdsToSave, rawDpApprovalSectorsPos)
      : {};
    const canWriteTemplateSectors = prismaModelHasField('PositionPermissionTemplate', 'dpApprovalContractSectors');
    const canWriteTemplateRestrictedSectors = prismaModelHasField(
      'PositionPermissionTemplate',
      'restrictedDpApprovalCostCenterSectors'
    );

    let restrictedCcIdsToSave: string[] = [];
    if (shouldSyncRestrictedCc) {
      const hasRestrictedPerm = normalized.some((p) => p.module === DP_RESTRICTED_APPROVE_MODULE_KEY);
      restrictedCcIdsToSave = hasRestrictedPerm ? asStringIdArray(rawRestrictedCc) : [];
      if (restrictedCcIdsToSave.length > 0) {
        const existing = await prisma.costCenter.findMany({
          where: { id: { in: restrictedCcIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        restrictedCcIdsToSave = restrictedCcIdsToSave.filter((id) => ok.has(id));
      }
    }

    const restrictedCcSectorsToSavePos = shouldSyncRestrictedCc
      ? await filterSectorsToDfAdmLocalCostCenters(restrictedCcIdsToSave, rawRestrictedCcSectorsPos)
      : {};

    let fdContractIdsToSave: string[] = [];
    if (shouldSyncFdContracts) {
      const hasFdPerm = normalized.some((p) => p.module === FD_APPROVE_MODULE_KEY);
      fdContractIdsToSave = hasFdPerm ? asStringIdArray(rawFdContracts) : [];
      if (fdContractIdsToSave.length > 0) {
        const existing = await prisma.contract.findMany({
          where: { id: { in: fdContractIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        fdContractIdsToSave = fdContractIdsToSave.filter((id) => ok.has(id));
      }
    }

    let fuelContractIdsToSave: string[] = [];
    if (shouldSyncFuelContracts) {
      const hasFuelPerm = normalized.some((p) => p.module === FUEL_APPROVE_MODULE_KEY);
      fuelContractIdsToSave = hasFuelPerm ? asStringIdArray(rawFuelContracts) : [];
      if (fuelContractIdsToSave.length > 0) {
        const existing = await prisma.contract.findMany({
          where: { id: { in: fuelContractIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        fuelContractIdsToSave = fuelContractIdsToSave.filter((id) => ok.has(id));
      }
    }
    let empreiteiroContractIdsToSave: string[] = [];
    if (shouldSyncEmpreiteiroContracts) {
      const hasEmpreiteiroPerm = normalized.some((p) => p.module === EMPREITEIRO_APPROVE_MODULE_KEY);
      empreiteiroContractIdsToSave = hasEmpreiteiroPerm ? asStringIdArray(rawEmpreiteiroContracts) : [];
      if (empreiteiroContractIdsToSave.length > 0) {
        const existing = await prisma.contract.findMany({
          where: { id: { in: empreiteiroContractIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        empreiteiroContractIdsToSave = empreiteiroContractIdsToSave.filter((id) => ok.has(id));
      }
    }

    let viewCcIdsToSave: string[] = [];
    if (shouldSyncViewCc) {
      const hasViewPerm = normalized.some((p) => p.module === DP_REQUEST_VIEW_CC_MODULE_KEY);
      viewCcIdsToSave = hasViewPerm ? asStringIdArray(rawViewCc) : [];
      if (viewCcIdsToSave.length > 0) {
        const existing = await prisma.costCenter.findMany({
          where: { id: { in: viewCcIdsToSave } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        viewCcIdsToSave = viewCcIdsToSave.filter((id) => ok.has(id));
      }
    }

    let espelhoCcIdsToSavePos: string[] = [];
    if (shouldSyncEspelhoCc) {
      const hasEspelhoPerm = normalized.some((p) => p.module === ESPELHO_NF_APPROVE_MODULE_KEY);
      espelhoCcIdsToSavePos = hasEspelhoPerm ? asStringIdArray(rawEspelhoCc) : [];
      if (espelhoCcIdsToSavePos.length > 0) {
        const existing = await prisma.costCenter.findMany({
          where: { id: { in: espelhoCcIdsToSavePos } },
          select: { id: true },
        });
        const ok = new Set(existing.map((c) => c.id));
        espelhoCcIdsToSavePos = espelhoCcIdsToSavePos.filter((id) => ok.has(id));
      }
    }

    // Monta flags de módulo por contrato para salvar no JSON
    const builtModuleFlags: Record<string, {
      orcamento: boolean;
      relatorios: boolean;
      ordemServico: boolean;
      producaoSemanal: boolean;
      reunioes: boolean;
      pleitos: boolean;
      faturamento: boolean;
      resumo: boolean;
      fluig: boolean;
      obras: boolean;
      empreiteiros: boolean;
    }> = {};
    for (const contractId of contractIdsToSave) {
      const f = rawModuleFlagsPos[contractId] ?? {};
      builtModuleFlags[contractId] = {
        orcamento: f.orcamento !== false,
        relatorios: f.relatorios !== false,
        ordemServico: f.ordemServico !== false,
        producaoSemanal: f.producaoSemanal !== false,
        reunioes: f.reunioes === true,
        pleitos: f.pleitos !== false,
        faturamento: f.faturamento !== false,
        resumo: f.resumo !== false,
        fluig: f.fluig === true,
        obras: f.obras === true,
        empreiteiros: f.empreiteiros === true,
      };
    }

    const permissionsJson = normalized as unknown as Prisma.InputJsonValue;
    const contractIdsJson = (shouldSyncContracts ? contractIdsToSave : []) as unknown as Prisma.InputJsonValue;
    const dpApprovalJson = (shouldSyncDpApproval ? dpApprovalIdsToSave : []) as unknown as Prisma.InputJsonValue;
    const dpApprovalSectorsJson = (
      shouldSyncDpApproval ? dpApprovalSectorsToSavePos : {}
    ) as unknown as Prisma.InputJsonValue;
    const restrictedCcJson = (
      shouldSyncRestrictedCc ? restrictedCcIdsToSave : []
    ) as unknown as Prisma.InputJsonValue;
    const restrictedCcSectorsJson = (
      shouldSyncRestrictedCc ? restrictedCcSectorsToSavePos : {}
    ) as unknown as Prisma.InputJsonValue;
    const fdContractsJson = (shouldSyncFdContracts ? fdContractIdsToSave : []) as unknown as Prisma.InputJsonValue;
    const fuelContractsJson = (
      shouldSyncFuelContracts ? fuelContractIdsToSave : []
    ) as unknown as Prisma.InputJsonValue;
    const empreiteiroContractsJson = (
      shouldSyncEmpreiteiroContracts ? empreiteiroContractIdsToSave : []
    ) as unknown as Prisma.InputJsonValue;
    const viewCcJson = (shouldSyncViewCc ? viewCcIdsToSave : []) as unknown as Prisma.InputJsonValue;
    const espelhoCcJson = (
      shouldSyncEspelhoCc ? espelhoCcIdsToSavePos : []
    ) as unknown as Prisma.InputJsonValue;
    const moduleFlagsJson = builtModuleFlags as unknown as Prisma.InputJsonValue;

    await positionTemplates.upsert({
      where: { position },
      create: {
        position,
        permissions: permissionsJson,
        allowedContractIds: contractIdsJson,
        dpApprovalContractIds: dpApprovalJson,
        ...(canWriteTemplateSectors ? { dpApprovalContractSectors: dpApprovalSectorsJson } : {}),
        restrictedDpApprovalCostCenterIds: restrictedCcJson,
        ...(canWriteTemplateRestrictedSectors
          ? { restrictedDpApprovalCostCenterSectors: restrictedCcSectorsJson }
          : {}),
        fdApprovalContractIds: fdContractsJson,
        fuelApprovalContractIds: fuelContractsJson,
        empreiteiroApprovalContractIds: empreiteiroContractsJson,
        dpRequestViewCostCenterIds: viewCcJson,
        espelhoNfApprovalCostCenterIds: espelhoCcJson,
        contractModuleFlags: moduleFlagsJson,
      },
      update: {
        permissions: permissionsJson,
        allowedContractIds: contractIdsJson,
        ...(shouldSyncDpApproval ? { dpApprovalContractIds: dpApprovalJson } : {}),
        ...(shouldSyncDpApproval && canWriteTemplateSectors
          ? { dpApprovalContractSectors: dpApprovalSectorsJson }
          : {}),
        ...(shouldSyncRestrictedCc ? { restrictedDpApprovalCostCenterIds: restrictedCcJson } : {}),
        ...(shouldSyncRestrictedCc && canWriteTemplateRestrictedSectors
          ? { restrictedDpApprovalCostCenterSectors: restrictedCcSectorsJson }
          : {}),
        ...(shouldSyncFdContracts ? { fdApprovalContractIds: fdContractsJson } : {}),
        ...(shouldSyncFuelContracts ? { fuelApprovalContractIds: fuelContractsJson } : {}),
        ...(shouldSyncEmpreiteiroContracts ? { empreiteiroApprovalContractIds: empreiteiroContractsJson } : {}),
        ...(shouldSyncViewCc ? { dpRequestViewCostCenterIds: viewCcJson } : {}),
        ...(shouldSyncEspelhoCc ? { espelhoNfApprovalCostCenterIds: espelhoCcJson } : {}),
        ...(shouldSyncContracts ? { contractModuleFlags: moduleFlagsJson } : {}),
      },
    });

    return res.json({
      success: true,
      message: 'Template de cargo atualizado',
    });
  } catch (e) {
    return next(e);
  }
});

// ===== Alçadas de aprovação (POC 2.4, req 07) =====
// Limite de valor por usuário (?userId=) ou por cargo (?position=). Vazio = sem limite.

async function readApprovalLimits(where: { userId?: string; position?: string; profileId?: string }) {
  const rows = await prisma.gestaoOsApprovalLimit.findMany({ where });
  const out: Record<string, { configured: boolean; maxAmount: number | null }> = {
    BUDGET: { configured: false, maxAmount: null },
    MEASUREMENT: { configured: false, maxAmount: null }
  };
  for (const r of rows) out[r.scope] = { configured: true, maxAmount: r.maxAmount == null ? null : Number(r.maxAmount) };
  return out;
}

router.get('/approval-limits', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const userId = String(req.query.userId ?? '').trim();
    const position = String(req.query.position ?? '').trim();
    const profileId = String(req.query.profileId ?? '').trim();
    if (!userId && !position && !profileId) throw createError('Informe o usuário, o perfil ou o cargo', 400);
    const data = await readApprovalLimits(userId ? { userId } : profileId ? { profileId } : { position });
    let positionLimits = null;
    let profileLimits = null;
    if (userId) {
      const u = await prisma.user.findUnique({ where: { id: userId }, select: { employee: { select: { position: true } } } });
      const pos = u?.employee?.position?.trim();
      if (pos) positionLimits = { position: pos, limits: await readApprovalLimits({ position: pos }) };
      const m = await prisma.accessProfileMember.findUnique({
        where: { userId },
        select: { profileId: true, profile: { select: { name: true } } }
      });
      if (m) profileLimits = { profileName: m.profile.name, limits: await readApprovalLimits({ profileId: m.profileId }) };
    }
    res.json({ success: true, data: { limits: data, positionLimits, profileLimits } });
  } catch (error) {
    next(error);
  }
});

router.put('/approval-limits', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const userId = String(req.body?.userId ?? '').trim() || null;
    const position = String(req.body?.position ?? '').trim() || null;
    const profileId = String(req.body?.profileId ?? '').trim() || null;
    if ([userId, position, profileId].filter(Boolean).length !== 1) throw createError('Informe o usuário, o perfil ou o cargo', 400);
    if (position && !req.user?.isAdmin) throw createError('Só administradores alteram a alçada do cargo', 403);
    const scope = parseScope(req.body?.scope);
    const raw = req.body?.maxAmount;
    const clear = raw === undefined || raw === 'INHERIT';
    let maxAmount: number | null = null;
    if (!clear && raw !== null && raw !== '') {
      maxAmount = Math.round(Number(raw) * 100) / 100;
      if (!Number.isFinite(maxAmount) || maxAmount <= 0) throw createError('Valor da alçada inválido', 400);
    }
    const actor = req.user?.id
      ? await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, name: true } })
      : null;
    const where = userId ? { userId, scope } : profileId ? { profileId, scope } : { position: position!, scope };
    const existing = await prisma.gestaoOsApprovalLimit.findFirst({ where });
    if (clear) {
      if (existing) await prisma.gestaoOsApprovalLimit.delete({ where: { id: existing.id } });
    } else if (existing) {
      await prisma.gestaoOsApprovalLimit.update({
        where: { id: existing.id },
        data: { maxAmount, updatedById: actor?.id ?? null, updatedByName: actor?.name ?? null }
      });
    } else {
      await prisma.gestaoOsApprovalLimit.create({
        data: { ...where, maxAmount, updatedById: actor?.id ?? null, updatedByName: actor?.name ?? null }
      });
    }
    if (profileId) await prisma.accessProfile.update({ where: { id: profileId }, data: { updatedAt: new Date() } });
    if (userId) await prisma.accessProfileMember.updateMany({ where: { userId, customized: false }, data: { customized: true } });
    res.json({
      success: true,
      data: await readApprovalLimits(userId ? { userId } : profileId ? { profileId } : { position: position! })
    });
  } catch (error) {
    next(error);
  }
});

// ===== Perfis de acesso (POC 2.8, req 05) =====
// Perfil = conjunto de permissões com nome. Ligar um usuário substitui as permissões dele pelas do perfil.
// Ajuste individual depois marca o usuário como "personalizado"; reaplicar o perfil pula os personalizados.

const PROFILE_PAYLOAD_ARRAYS = [
  'allowedContractIds',
  'dpApprovalContractIds',
  'restrictedDpApprovalCostCenterIds',
  'fdApprovalContractIds',
  'fuelApprovalContractIds',
  'empreiteiroApprovalContractIds',
  'dpRequestViewCostCenterIds',
  'espelhoNfApprovalCostCenterIds',
  'orcamentoUnlockCostCenterIds'
] as const;

function normalizeProfilePayload(raw: unknown) {
  const p = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {
    permissions: Array.isArray(p.permissions)
      ? (p.permissions as unknown[])
          .map((x) =>
            typeof x === 'string'
              ? { module: x, action: PERMISSION_ACCESS_ACTION }
              : x && typeof (x as { module?: unknown }).module === 'string'
                ? { module: (x as { module: string }).module, action: (x as { action?: string }).action ?? PERMISSION_ACCESS_ACTION }
                : null
          )
          .filter(Boolean)
      : []
  };
  for (const key of PROFILE_PAYLOAD_ARRAYS) {
    out[key] = Array.isArray(p[key]) ? (p[key] as unknown[]).filter((x) => typeof x === 'string') : [];
  }
  out.dpApprovalContractSectors = parseSectorsJson(p.dpApprovalContractSectors);
  out.restrictedDpApprovalCostCenterSectors = parseSectorsJson(p.restrictedDpApprovalCostCenterSectors);
  out.contractModuleFlags =
    p.contractModuleFlags && typeof p.contractModuleFlags === 'object' && !Array.isArray(p.contractModuleFlags)
      ? p.contractModuleFlags
      : {};
  return out;
}

async function actorOf(req: AuthRequest) {
  return req.user?.id
    ? await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, name: true } })
    : null;
}

/** Aplica o perfil a um usuário: permissões do perfil (+ acessos padrão de todo funcionário) e tira a alçada individual. */
async function applyProfileToUser(profile: { id: string; payload: unknown }, userId: string, actorId: string) {
  const payload = normalizeProfilePayload(profile.payload) as { permissions: Array<{ module: string; action: string }> };
  const modules = new Map(payload.permissions.map((x) => [`${x.module}:${x.action}`, x]));
  for (const key of DEFAULT_EMPLOYEE_ACCESS_MODULE_KEYS) {
    modules.set(`${key}:${PERMISSION_ACCESS_ACTION}`, { module: key, action: PERMISSION_ACCESS_ACTION });
  }
  await applyUserPermissionsPayload(userId, { ...payload, permissions: [...modules.values()], confirmClear: true }, actorId);
  await prisma.gestaoOsApprovalLimit.deleteMany({ where: { userId } });
}

async function isAdministratorUser(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { employee: { select: { position: true } } } });
  return (u?.employee?.position || '').toLowerCase() === 'administrador';
}

router.get('/profiles', requirePermissionManagerOrAdministrator, async (_req, res, next) => {
  try {
    const rows = await prisma.accessProfile.findMany({
      orderBy: { name: 'asc' },
      include: { members: { select: { customized: true } } }
    });
    res.json({
      success: true,
      data: rows.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        isExample: p.isExample,
        memberCount: p.members.length,
        customizedCount: p.members.filter((m) => m.customized).length,
        moduleCount: (normalizeProfilePayload(p.payload).permissions as unknown[]).length,
        updatedAt: p.updatedAt.toISOString(),
        updatedByName: p.updatedByName,
        appliedAt: p.appliedAt?.toISOString() ?? null,
        pendingApply: p.members.length > 0 && (!p.appliedAt || p.updatedAt.getTime() - p.appliedAt.getTime() > 1000)
      }))
    });
  } catch (error) {
    next(error);
  }
});

router.post('/profiles', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    if (name.length < 3) throw createError('Informe o nome do perfil', 400);
    if (await prisma.accessProfile.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } })) {
      throw createError('Já existe um perfil com esse nome', 400);
    }
    const copyFrom = String(req.body?.copyFromProfileId ?? '').trim();
    const source = copyFrom ? await prisma.accessProfile.findUnique({ where: { id: copyFrom } }) : null;
    const actor = await actorOf(req);
    const created = await prisma.accessProfile.create({
      data: {
        name: name.slice(0, 80),
        description: String(req.body?.description ?? '').trim().slice(0, 300) || null,
        payload: (source?.payload ?? { permissions: [] }) as Prisma.InputJsonValue,
        createdById: actor?.id ?? null,
        updatedById: actor?.id ?? null,
        updatedByName: actor?.name ?? null
      }
    });
    res.json({ success: true, data: { id: created.id } });
  } catch (error) {
    next(error);
  }
});

router.patch('/profiles/:id', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    if (name.length < 3) throw createError('Informe o nome do perfil', 400);
    const dup = await prisma.accessProfile.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, id: { not: req.params.id } }
    });
    if (dup) throw createError('Já existe um perfil com esse nome', 400);
    await prisma.accessProfile.update({
      where: { id: req.params.id },
      data: { name: name.slice(0, 80), description: String(req.body?.description ?? '').trim().slice(0, 300) || null }
    });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.delete('/profiles/:id', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const count = await prisma.accessProfileMember.count({ where: { profileId: req.params.id } });
    if (count > 0) throw createError(`Tire os ${count} usuário(s) do perfil antes de excluí-lo`, 400);
    await prisma.gestaoOsApprovalLimit.deleteMany({ where: { profileId: req.params.id } });
    await prisma.accessProfile.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

/** Mesmo formato do modelo por cargo: a tela de permissões edita o perfil como edita um cargo. */
router.get('/profiles/:id/template', requirePermissionManagerOrAdministrator, async (req, res, next) => {
  try {
    const p = await prisma.accessProfile.findUnique({ where: { id: req.params.id } });
    if (!p) throw createError('Perfil não encontrado', 404);
    res.json({ success: true, data: { position: p.name, ...normalizeProfilePayload(p.payload) } });
  } catch (error) {
    next(error);
  }
});

router.put('/profiles/:id/template', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const p = await prisma.accessProfile.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!p) throw createError('Perfil não encontrado', 404);
    const permissions = filterValidPermissionPayload(
      (Array.isArray(req.body?.permissions) ? req.body.permissions : [])
        .map((x: any) => (typeof x === 'string' ? { module: x } : typeof x?.module === 'string' ? { module: x.module, action: x.action } : null))
        .filter(Boolean)
    );
    const actor = await actorOf(req);
    await prisma.accessProfile.update({
      where: { id: p.id },
      data: {
        payload: normalizeProfilePayload({ ...req.body, permissions }) as Prisma.InputJsonValue,
        updatedById: actor?.id ?? null,
        updatedByName: actor?.name ?? null
      }
    });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.get('/profiles/:id/members', requirePermissionManagerOrAdministrator, async (req, res, next) => {
  try {
    const members = await prisma.accessProfileMember.findMany({ where: { profileId: req.params.id }, orderBy: { linkedAt: 'asc' } });
    const users = await prisma.user.findMany({
      where: { id: { in: members.map((m) => m.userId) } },
      select: { id: true, name: true, email: true, isActive: true, employee: { select: { position: true, employeeId: true } } }
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    res.json({
      success: true,
      data: members.map((m) => {
        const u = byId.get(m.userId);
        return {
          userId: m.userId,
          name: u?.name ?? '—',
          email: u?.email ?? '',
          position: u?.employee?.position ?? null,
          registration: u?.employee?.employeeId ?? null,
          isActive: u?.isActive ?? false,
          customized: m.customized,
          linkedAt: m.linkedAt.toISOString(),
          linkedByName: m.linkedByName
        };
      })
    });
  } catch (error) {
    next(error);
  }
});

router.post('/profiles/:id/members', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const profile = await prisma.accessProfile.findUnique({ where: { id: req.params.id } });
    if (!profile) throw createError('Perfil não encontrado', 404);
    const userIds: string[] = Array.isArray(req.body?.userIds)
      ? [...new Set<string>(req.body.userIds.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0))]
      : [];
    if (!userIds.length) throw createError('Escolha ao menos um usuário', 400);
    if (userIds.length > 200) throw createError('Máximo de 200 usuários por vez', 400);
    const actor = await actorOf(req);
    const linked: string[] = [];
    const skipped: Array<{ userId: string; reason: string }> = [];
    for (const userId of userIds) {
      if (await isAdministratorUser(userId)) {
        skipped.push({ userId, reason: 'Administrador já tem acesso total' });
        continue;
      }
      await applyProfileToUser(profile, userId, req.user!.id);
      await prisma.accessProfileMember.upsert({
        where: { userId },
        create: { profileId: profile.id, userId, linkedById: actor?.id ?? null, linkedByName: actor?.name ?? null },
        update: { profileId: profile.id, customized: false, linkedAt: new Date(), linkedById: actor?.id ?? null, linkedByName: actor?.name ?? null }
      });
      linked.push(userId);
    }
    res.json({ success: true, data: { linked: linked.length, skipped } });
  } catch (error) {
    next(error);
  }
});

router.delete('/profiles/:id/members/:userId', requirePermissionManagerOrAdministrator, async (req, res, next) => {
  try {
    // As permissões ficam como estão; só deixa de seguir o perfil.
    await prisma.accessProfileMember.deleteMany({ where: { profileId: req.params.id, userId: req.params.userId } });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

/** Reaplica o perfil aos ligados (os personalizados só se includeCustomized). */
router.post('/profiles/:id/apply', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const profile = await prisma.accessProfile.findUnique({ where: { id: req.params.id } });
    if (!profile) throw createError('Perfil não encontrado', 404);
    const includeCustomized = req.body?.includeCustomized === true;
    const members = await prisma.accessProfileMember.findMany({
      where: { profileId: profile.id, ...(includeCustomized ? {} : { customized: false }) }
    });
    for (const m of members) {
      await applyProfileToUser(profile, m.userId, req.user!.id);
      if (m.customized) await prisma.accessProfileMember.update({ where: { id: m.id }, data: { customized: false } });
    }
    await prisma.accessProfile.update({ where: { id: profile.id }, data: { appliedAt: new Date() } });
    const skippedCustomized = includeCustomized
      ? 0
      : await prisma.accessProfileMember.count({ where: { profileId: profile.id, customized: true } });
    res.json({ success: true, data: { applied: members.length, skippedCustomized } });
  } catch (error) {
    next(error);
  }
});

/** Perfil do usuário (para a tela de permissões dele). */
router.get('/users/:userId/profile', requirePermissionManagerOrAdministrator, async (req, res, next) => {
  try {
    const m = await prisma.accessProfileMember.findUnique({
      where: { userId: req.params.userId },
      include: { profile: { select: { id: true, name: true } } }
    });
    res.json({
      success: true,
      data: m ? { profileId: m.profile.id, profileName: m.profile.name, customized: m.customized, linkedAt: m.linkedAt.toISOString() } : null
    });
  } catch (error) {
    next(error);
  }
});

export default router;
