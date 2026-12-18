import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

type Nativo = {
  iniciar(nome: string, estado: string, video: boolean): void;
  parar(): void;
  registrarVoip(): string | null;
  tomarAcaoPendente(): { tipo: string; callId: string } | null;
  terminarRecebendo(callId: string): void;
  addListener(evento: 'aoDesligar' | 'aoAtivarAudio' | 'aoDesativarAudio', ouvinte: () => void): { remove(): void };
  addListener(evento: 'aoTokenVoip', ouvinte: (e: { token: string }) => void): { remove(): void };
  addListener(evento: 'aoAcaoDeChamada', ouvinte: (e: { tipo: string; callId: string }) => void): { remove(): void };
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

/** Garante o registro PushKit e devolve o token VoIP em cache (ou nulo se ainda não chegou / fora do iOS). */
export function registrarVoip(): string | null {
  try {
    return nativo?.registrarVoip() ?? null;
  } catch {
    return null;
  }
}

/** Token VoIP novo ou renovado. */
export function aoTokenVoip(cb: (token: string) => void): () => void {
  try {
    const inscricao = nativo?.addListener('aoTokenVoip', (e) => cb(e.token));
    return () => inscricao?.remove();
  } catch {
    return () => {};
  }
}

/** Usuário atendeu/recusou a ligação pela tela nativa do CallKit. */
export function aoAcaoDeChamada(cb: (a: { tipo: 'atender' | 'recusar'; callId: string }) => void): () => void {
  try {
    const inscricao = nativo?.addListener('aoAcaoDeChamada', (e) => {
      if (e.tipo === 'atender' || e.tipo === 'recusar') cb({ tipo: e.tipo, callId: e.callId });
    });
    return () => inscricao?.remove();
  } catch {
    return () => {};
  }
}

/** Ação feita no CallKit antes de o JS estar escutando (app aberto pela ligação). Devolve e limpa. */
export function tomarAcaoPendente(): { tipo: 'atender' | 'recusar'; callId: string } | null {
  try {
    const a = nativo?.tomarAcaoPendente();
    if (a && (a.tipo === 'atender' || a.tipo === 'recusar')) return { tipo: a.tipo, callId: a.callId };
    return null;
  } catch {
    return null;
  }
}

/** Encerra a tela de ligação recebida do CallKit (usuário respondeu pela tela do próprio app). */
export function terminarRecebendo(callId: string) {
  try {
    nativo?.terminarRecebendo(callId);
  } catch {
    /* já encerrada */
  }
}
