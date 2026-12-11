import { prisma } from './prisma';
import { OrcamentoService } from '../services/OrcamentoService';

const orcamentoService = new OrcamentoService();

/**
 * OS salva com orçamento vinculado (tela da OS): o orçamento passa a mostrar esta OS.
 * Roda em segundo plano e nunca lança — a OS já foi salva.
 */
export async function levarOsParaOrcamento(pleito: {
  id: string;
  linkedOrcamentoId: string | null;
  divSe: string | null;
  folderNumber: string | null;
  updatedContractId: string | null;
}): Promise<void> {
  try {
    const orcamentoId = pleito.linkedOrcamentoId?.trim();
    if (!orcamentoId || !pleito.divSe?.trim() || !pleito.updatedContractId) return;
    const contrato = await prisma.contract.findUnique({
      where: { id: pleito.updatedContractId },
      select: { costCenterId: true },
    });
    if (!contrato?.costCenterId) return;
    await orcamentoService.gravarOsVinculada(contrato.costCenterId, orcamentoId, {
      osCodigo: pleito.divSe,
      numeroPasta: pleito.folderNumber || '',
      pleitoId: pleito.id,
      contractId: pleito.updatedContractId,
    });
  } catch (err) {
    console.error('[OS → orçamento] Falha ao gravar a OS no orçamento vinculado:', err);
  }
}
