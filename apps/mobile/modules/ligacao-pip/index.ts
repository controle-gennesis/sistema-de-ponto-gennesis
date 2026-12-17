import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

type Nativo = {
  definirPipAtivo(ativo: boolean): void;
  estaEmPip(): boolean;
  addListener(evento: 'aoMudarPip', ouvinte: (e: { emPip: boolean }) => void): { remove(): void };
};

/** Só existe no Android, e só em builds que já têm o módulo (no Expo Go, no iOS e em builds antigas é nulo). */
const nativo = Platform.OS === 'android' ? requireOptionalNativeModule<Nativo>('LigacaoPip') : null;

/** Liga/desliga a janelinha flutuante ao apertar Início. Ligar só com chamada de vídeo em curso. */
export function definirPipAtivo(ativo: boolean) {
  try {
    nativo?.definirPipAtivo(ativo);
  } catch {
    /* sem PiP a chamada segue normalmente */
  }
}

export function estaEmPip(): boolean {
  try {
    return nativo?.estaEmPip() ?? false;
  } catch {
    return false;
  }
}

/** Avisa quando o app entra (true) e sai (false) da janelinha flutuante. */
export function aoMudarPip(ouvinte: (emPip: boolean) => void): () => void {
  const inscricao = nativo?.addListener('aoMudarPip', (e) => ouvinte(!!e.emPip));
  return () => inscricao?.remove();
}
