/** Textos das etapas de orçamento e ficha de demanda, iguais aos do site. */
const STATUS_ORCAMENTO: Record<string, string> = {
  rascunho: 'Em elaboração',
  pronta: 'Pronto',
  aguardando_aprovacao: 'Aguardando aprovação',
  aprovado: 'Aprovado',
  em_correcao: 'Reprovado',
  reprovado: 'Reprovado',
  finalizado: 'Finalizado',
};

export const rotuloStatusOrcamento = (status: string | null) =>
  status ? (STATUS_ORCAMENTO[status] ?? 'Em elaboração') : 'Em elaboração';

export function rotuloStatusFicha(status: string, purchaseStatus: string | null): string {
  if (status === 'CANCELLED' || purchaseStatus === 'CANCELLED') return 'Cancelada';
  if (status === 'REJECTED') return 'Recusada';
  if (status === 'WAITING_MANAGER') return 'Aguardando aprovação';
  if (purchaseStatus === 'FINISHED') return 'Finalizada';
  if (purchaseStatus === 'QUOTATION' || purchaseStatus === 'PURCHASE_REQUEST' || purchaseStatus === 'SUPPLIES') return 'Em cotação';
  return 'Em fila';
}

export const dinheiro = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
