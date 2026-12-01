/**
 * ID mostrado nas listas de Orçamentos e de Cronogramas (o mesmo nas duas).
 * Numera as famílias (orçamento com suas revisões) de cada centro de custo pela ordem de criação:
 * o mais antigo é o 1. Editar ou revisar não muda o número.
 */
export function numerarOrcamentos(
  linhas: Array<{ costCenterId: string; familiaId: string; createdAt: string }>
): Map<string, number> {
  const criacao = new Map<string, { costCenterId: string; chave: string; time: number }>();
  for (const linha of linhas) {
    const chave = chaveNumeroOrcamento(linha.costCenterId, linha.familiaId);
    const lido = new Date(linha.createdAt).getTime();
    const time = Number.isNaN(lido) ? Number.MAX_SAFE_INTEGER : lido;
    const atual = criacao.get(chave);
    // A família nasce na revisão mais antiga.
    if (!atual || time < atual.time) criacao.set(chave, { costCenterId: linha.costCenterId, chave, time });
  }

  const numeros = new Map<string, number>();
  const porCentro = new Map<string, number>();
  Array.from(criacao.values())
    .sort((a, b) => a.time - b.time || a.chave.localeCompare(b.chave))
    .forEach((familia) => {
      const proximo = (porCentro.get(familia.costCenterId) ?? 0) + 1;
      porCentro.set(familia.costCenterId, proximo);
      numeros.set(familia.chave, proximo);
    });
  return numeros;
}

export function chaveNumeroOrcamento(costCenterId: string, familiaId: string): string {
  return `${costCenterId}::${familiaId}`;
}
