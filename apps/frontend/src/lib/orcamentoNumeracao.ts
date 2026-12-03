import api from '@/lib/api';

/**
 * ID mostrado nas listas de Orçamentos e de Cronogramas (o mesmo nas duas).
 * Calculado no servidor: uma sequência única, por ordem de criação, para todos os contratos.
 */
export async function buscarNumeracaoOrcamentos(): Promise<Map<string, number>> {
  const res = await api.get('/orcamento/numeracao', { timeout: 60000 });
  return new Map(Object.entries((res.data?.numeros ?? {}) as Record<string, number>));
}

export function chaveNumeroOrcamento(costCenterId: string, familiaId: string): string {
  return `${costCenterId}::${familiaId}`;
}
