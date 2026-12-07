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
  | { type: 'announcement'; text: string };

/** O que o site manda; o servidor completa e valida. */
export type NovoExtra =
  | { type: 'poll'; question: string; options: string[]; multiple: boolean }
  | { type: 'contact'; userId: string }
  | { type: 'event'; title: string; startsAt: string; local: string; description: string }
  | { type: 'location'; lat: number; lng: number; label: string }
  | { type: 'announcement'; text: string };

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
