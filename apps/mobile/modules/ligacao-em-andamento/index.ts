import { PermissionsAndroid, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

type Nativo = {
  iniciar(nome: string, estado: string, desde: number, video: boolean): void;
  parar(): void;
  addListener(evento: 'aoDesligar', ouvinte: () => void): { remove(): void };
};

/** Só existe no Android, e só em builds que já têm o módulo (no Expo Go e em builds antigas é nulo). */
const nativo = Platform.OS === 'android' ? requireOptionalNativeModule<Nativo>('LigacaoEmAndamento') : null;

/**
 * Mostra (ou atualiza) a notificação fixa da ligação e mantém microfone e câmera funcionando com o
 * app em segundo plano. `desde` = quando a ligação foi atendida (0 enquanto chama).
 */
export function mostrarLigacaoEmAndamento(nome: string, estado: string, desde: number, video: boolean) {
  pedirPermissaoDeAvisos();
  try {
    nativo?.iniciar(nome, estado, desde, video);
  } catch {
    /* sem a notificação a ligação continua normalmente */
  }
}

/** Android 13+: sem a permissão de avisos a notificação da ligação não aparece. Pede uma vez por abertura do app. */
let pediuAvisos = false;
function pedirPermissaoDeAvisos() {
  if (pediuAvisos || Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
  pediuAvisos = true;
  PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as never).catch(() => undefined);
}

export function esconderLigacaoEmAndamento() {
  try {
    nativo?.parar();
  } catch {
    /* já parada */
  }
}

/** O botão "Desligar" da notificação (ou o app arrastado para fora dos recentes). */
export function aoDesligarPelaNotificacao(ouvinte: () => void): () => void {
  const inscricao = nativo?.addListener('aoDesligar', ouvinte);
  return () => inscricao?.remove();
}
