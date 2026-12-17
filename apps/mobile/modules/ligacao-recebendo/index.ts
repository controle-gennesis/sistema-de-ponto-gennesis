import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

type AcaoPendente = { tipo: string; callId: string };

type Nativo = {
  tomarAcaoPendente(): AcaoPendente | null;
  cancelar(callId: string): void;
  podeTelaCheia(): boolean;
  abrirAjusteTelaCheia(): void;
  addListener(evento: 'aoAcaoDeChamada', ouvinte: (e: { tipo: 'atender' | 'abrir'; callId: string }) => void): { remove(): void };
};

/** Só existe no Android, e só em builds que já têm o módulo (no Expo Go e em builds antigas é nulo). */
const nativo = Platform.OS === 'android' ? requireOptionalNativeModule<Nativo>('LigacaoRecebendo') : null;

/** Devolve (e limpa) a ação que o usuário tocou na notificação com o app fechado: atender, abrir ou recusar. */
export function tomarAcaoPendente(): AcaoPendente | null {
  try {
    return nativo?.tomarAcaoPendente() ?? null;
  } catch {
    return null;
  }
}

/** Cancela a notificação da ligação recebida e para o toque. */
export function cancelarChamadaRecebida(callId: string) {
  try {
    nativo?.cancelar(callId);
  } catch {
    /* já cancelada */
  }
}

/** Android 14+: sem a permissão de tela cheia a ligação aparece só como notificação. */
export function podeTelaCheia(): boolean {
  try {
    return nativo?.podeTelaCheia() ?? true;
  } catch {
    return true;
  }
}

export function abrirAjusteTelaCheia() {
  try {
    nativo?.abrirAjusteTelaCheia();
  } catch {
    /* sem a tela de ajuste */
  }
}

/** Atender/abrir tocado na notificação com o app já aberto em segundo plano. */
export function aoAcaoDeChamada(ouvinte: (e: { tipo: 'atender' | 'abrir'; callId: string }) => void): () => void {
  try {
    const inscricao = nativo?.addListener('aoAcaoDeChamada', ouvinte);
    return () => inscricao?.remove();
  } catch {
    return () => undefined;
  }
}
