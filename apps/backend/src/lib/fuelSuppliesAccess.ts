import { pathToModuleKey, PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import { prisma } from './prisma';
import { createError } from '../middleware/errorHandler';

export const FUEL_SUPPLIES_MODULE_KEY = pathToModuleKey('/ponto/solicitacoes-combustivel');

export async function userHasFuelSuppliesModuleAccess(userId: string): Promise<boolean> {
  const row = await prisma.userPermission.findFirst({
    where: {
      userId,
      module: FUEL_SUPPLIES_MODULE_KEY,
      action: PERMISSION_ACCESS_ACTION,
      allowed: true,
    },
    select: { id: true },
  });
  return !!row;
}

/** Controladoria → Registro de Abastecimento: só consulta (mesma tela da análise do Suprimentos). */
export const FUEL_ANALISES_CONTROLADORIA_MODULE_KEY = pathToModuleKey('/ponto/metricas/analise-abastecimento');

/**
 * Leitura dos abastecimentos (lista, saldos de cota e gráfico de urgências): quem tem a fila do
 * Suprimentos ou o Registro de Abastecimento da Controladoria. As ações continuam só do Suprimentos.
 */
export async function userHasFuelAnalysesReadAccess(userId: string, isAdmin: boolean): Promise<boolean> {
  if (isAdmin) return true;
  const row = await prisma.userPermission.findFirst({
    where: {
      userId,
      module: { in: [FUEL_SUPPLIES_MODULE_KEY, FUEL_ANALISES_CONTROLADORIA_MODULE_KEY] },
      action: PERMISSION_ACCESS_ACTION,
      allowed: true,
    },
    select: { id: true },
  });
  return !!row;
}

export async function assertUserHasFuelAnalysesReadAccess(userId: string, isAdmin: boolean): Promise<void> {
  if (!(await userHasFuelAnalysesReadAccess(userId, isAdmin))) {
    throw createError('Sem permissão para consultar os abastecimentos', 403);
  }
}

export async function userHasFuelSuppliesAccess(userId: string, isAdmin: boolean): Promise<boolean> {
  if (isAdmin) return true;
  return userHasFuelSuppliesModuleAccess(userId);
}

export async function assertUserHasFuelSuppliesAccess(
  userId: string,
  isAdmin: boolean,
): Promise<void> {
  const ok = await userHasFuelSuppliesAccess(userId, isAdmin);
  if (!ok) {
    throw createError('Sem permissão para gerenciar solicitações de combustível no Suprimentos', 403);
  }
}
