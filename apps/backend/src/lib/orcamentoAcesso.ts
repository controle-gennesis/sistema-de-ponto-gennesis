import { ORCAMENTO_MODULE_KEY, pathToModuleKey } from '@sistema-ponto/permission-modules';
import { prisma } from './prisma';
import { userHidesContractOrcamento } from './unbCostCenterScope';

/**
 * Orçamentos ficam por centro de custo. Vê/edita quem é administrador ou tem «Liberado»
 * (aba Contratos das permissões) em algum contrato desse centro de custo — a mesma regra
 * da lista de Orçamentos no front (canAccessContractOrcamentoTab).
 */
export async function userCanAccessOrcamentoCostCenter(
  userId: string,
  isAdmin: boolean,
  costCenterId: string
): Promise<boolean> {
  if (isAdmin) return true;
  if (!costCenterId) return false;
  if (await userHidesContractOrcamento(userId)) return false;
  const liberado = await prisma.userContractPermission.findFirst({
    where: { userId, accessLiberado: true, contract: { costCenterId } },
    select: { id: true },
  });
  return !!liberado;
}

export type AcaoOrcamento = 'criar' | 'editar' | 'excluir';

/** Funcionários e Externos → Acesso → Orçamentos (Criar / Editar / Excluir). */
export async function userTemAcaoOrcamento(
  userId: string,
  isAdmin: boolean,
  acoes: AcaoOrcamento[]
): Promise<boolean> {
  if (isAdmin) return true;
  const permissao = await prisma.userPermission.findFirst({
    where: { userId, module: ORCAMENTO_MODULE_KEY, action: { in: acoes }, allowed: true },
    select: { id: true },
  });
  return !!permissao;
}

/** Quem acessa a página de Cronogramas continua alterando o cronograma (e só ele). */
export async function userAcessaCronogramas(userId: string): Promise<boolean> {
  const permissao = await prisma.userPermission.findFirst({
    where: { userId, module: pathToModuleKey('/ponto/cronogramas'), allowed: true },
    select: { id: true },
  });
  return !!permissao;
}
