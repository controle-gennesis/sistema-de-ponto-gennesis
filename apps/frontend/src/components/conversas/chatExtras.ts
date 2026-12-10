/** Enquete, contato, evento e localização do chat (ver `chatExtra.ts` no backend). */
export type ChatExtra =
  | { type: 'poll'; question: string; multiple: boolean; options: { id: string; text: string }[] }
  | {
      type: 'contact';
      userId: string;
      name: string;
      email: string | null;
      position: string | null;
      department: string | null;
      photo: string | null;
    }
  | { type: 'event'; title: string; startsAt: string; local: string | null; description: string | null }
  | { type: 'location'; lat: number; lng: number; label: string | null }
  | { type: 'announcement'; text: string }
  | {
      type: 'orcamento';
      contractId: string;
      costCenterId: string;
      orcamentoId: string;
      nome: string;
      contrato: string;
      status: string | null;
      total: number | null;
    }
  | {
      type: 'ficha';
      id: string;
      numero: number | null;
      codigo: string;
      obra: string;
      status: string;
      purchaseStatus: string | null;
      custo: number;
    };

/** O que o site manda; o servidor completa e valida. */
export type NovoExtra =
  | { type: 'poll'; question: string; options: string[]; multiple: boolean }
  | { type: 'contact'; userId: string }
  | { type: 'event'; title: string; startsAt: string; local: string; description: string }
  | { type: 'location'; lat: number; lng: number; label: string }
  | { type: 'announcement'; text: string }
  | { type: 'orcamento'; contractId: string; orcamentoId: string }
  | { type: 'ficha'; id: string };

export type TipoExtra = NovoExtra['type'];

export type RespostaDaMensagem = {
  userId: string;
  value: string;
  user: { id: string; name: string; profilePhotoUrl?: string | null };
};

export const PRESENCAS = [
  ['vou', 'Vou'],
  ['talvez', 'Talvez'],
  ['nao', 'Não vou'],
] as const;

const STATUS_ORCAMENTO: Record<string, string> = {
  rascunho: 'Em elaboração',
  pronta: 'Pronto',
  aguardando_aprovacao: 'Aguardando aprovação',
  aprovado: 'Aprovado',
  em_correcao: 'Reprovado',
  reprovado: 'Reprovado',
  finalizado: 'Finalizado',
};

export const rotuloStatusOrcamento = (status: string | null) => (status ? (STATUS_ORCAMENTO[status] ?? 'Em elaboração') : 'Em elaboração');

/** Mesmas etapas da lista de fichas de demanda. */
export function rotuloStatusFicha(status: string, purchaseStatus: string | null): string {
  if (status === 'CANCELLED' || purchaseStatus === 'CANCELLED') return 'Cancelada';
  if (status === 'REJECTED') return 'Recusada';
  if (status === 'WAITING_MANAGER') return 'Aguardando aprovação';
  if (purchaseStatus === 'FINISHED') return 'Finalizada';
  if (purchaseStatus === 'QUOTATION' || purchaseStatus === 'PURCHASE_REQUEST' || purchaseStatus === 'SUPPLIES') return 'Em cotação';
  return 'Em fila';
}

export const dinheiro = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
