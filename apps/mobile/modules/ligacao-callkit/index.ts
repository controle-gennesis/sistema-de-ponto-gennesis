import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

type Nativo = {
  iniciar(nome: string, estado: string, video: boolean): void;
  parar(): void;
  addListener(evento: 'aoDesligar' | 'aoAtivarAudio' | 'aoDesativarAudio', ouvinte: () => void): { remove(): void };
};

/** Só existe no iOS, e só em builds que já têm o módulo (Expo Go e builds antigas: nulo). */
const nativo = Platform.OS === 'ios' ? requireOptionalNativeModule<Nativo>('LigacaoCallKit') : null;

/** Mostra/atualiza o indicador de ligação do sistema. `estado`: 'chamando' | 'conectando' | 'emCurso'. */
export function mostrarLigacaoCallKit(nome: string, estado: 'chamando' | 'conectando' | 'emCurso', video: boolean) {
  try {
    nativo?.iniciar(nome, estado, video);
  } catch {
    /* sem o indicador a ligação continua normalmente */
  }
}

export function esconderLigacaoCallKit() {
  try {
    nativo?.parar();
  } catch {
    /* já parada */
  }
}

/** Botão de desligar do sistema (pílula/Dynamic Island/tela de bloqueio). */
export function aoDesligarPeloCallKit(ouvinte: () => void): () => void {
  const inscricao = nativo?.addListener('aoDesligar', ouvinte);
  return () => inscricao?.remove();
}

/** Avisa o WebRTC quando o CallKit ativa/desativa a sessão de áudio. */
export function aoAudioDoCallKit(ativou: () => void, desativou: () => void): () => void {
  const a = nativo?.addListener('aoAtivarAudio', ativou);
  const d = nativo?.addListener('aoDesativarAudio', desativou);
  return () => {
    a?.remove();
    d?.remove();
  };
}
