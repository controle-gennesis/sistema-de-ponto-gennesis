import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { AudioPlayer } from 'expo-audio';

/**
 * Toca os áudios do chat dentro do app, um de cada vez. A parte nativa só existe em builds recentes;
 * sem ela (ou quando o aparelho não lê o formato) quem chama abre o arquivo como antes.
 */
const temAudio = Boolean(requireOptionalNativeModule('ExpoAudio'));

/** De quem é o áudio: aparece na barra de «tocando agora» e na tela de bloqueio. */
export type Origem = { nome?: string | null; foto?: string | null; chatId?: string | null };

export type Tocando = { id: string | null; tocando: boolean; progresso: number; origem?: Origem };

const PARADO: Tocando = { id: null, tocando: false, progresso: 0 };
let estado = PARADO;
let player: AudioPlayer | null = null;
let espera: ReturnType<typeof setTimeout> | undefined;
/** Logo depois de tocar/pausar, o player ainda informa o estado antigo: até aqui, vale o que a tela mostra. */
let confiarDepois = 0;
const ouvintes = new Set<(e: Tocando) => void>();

function publicar(novo: Tocando) {
  estado = novo;
  ouvintes.forEach((f) => f(novo));
}

export function pararAudio() {
  clearTimeout(espera);
  const antigo = player;
  player = null;
  // Avisa a tela antes de mexer na parte nativa: se ela falhar, o X ainda fecha a barra.
  publicar(PARADO);
  if (!antigo) return;
  for (const passo of [
    () => antigo.pause(),
    () => antigo.setActiveForLockScreen(false),
    () => antigo.remove(),
  ]) {
    try {
      passo();
    } catch (e) {
      console.warn('[audio] falhou ao parar', e);
    }
  }
}

export function useTocando() {
  const [valor, setValor] = useState(estado);
  useEffect(() => {
    ouvintes.add(setValor);
    return () => {
      ouvintes.delete(setValor);
    };
  }, []);
  return valor;
}

/** Pausa ou continua o áudio que já está carregado (barra de «tocando agora»). */
export function alternarAudio() {
  if (!player || !estado.id) return;
  const tocando = !estado.tocando;
  confiarDepois = Date.now() + 700;
  // A tela muda na hora; se a parte nativa falhar, o erro aparece no terminal do Expo.
  publicar({ ...estado, tocando });
  try {
    if (tocando) player.play();
    else player.pause();
  } catch (e) {
    console.warn('[audio] falhou ao pausar/continuar', e);
    pararAudio();
  }
}

export function mudarVelocidade(velocidade: number) {
  player?.setPlaybackRate(velocidade);
}

/** `false` = não dá para tocar aqui. `falhou` é chamado se o arquivo não carregar. */
export function tocarOuPausar(
  anexo: { id: string; fileName: string },
  url: string | undefined,
  velocidade: number,
  falhou: () => void,
  origem?: Origem,
): boolean {
  // O iPhone não lê o WEBM gravado no site.
  if (!temAudio || !url || (Platform.OS === 'ios' && /\.webm$/i.test(anexo.fileName))) return false;
  if (estado.id === anexo.id && player) {
    if (estado.tocando) player.pause();
    else player.play();
    publicar({ ...estado, tocando: !estado.tocando });
    return true;
  }
  try {
    const { createAudioPlayer, setAudioModeAsync } = require('expo-audio') as typeof import('expo-audio');
    pararAudio();
    // Continua tocando com o app em segundo plano ou a tela bloqueada.
    void setAudioModeAsync({
      playsInSilentMode: true,
      allowsRecording: false,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    }).catch(() => {});
    const novo = createAudioPlayer({ uri: url }, { updateInterval: 200 });
    player = novo;
    novo.shouldCorrectPitch = true;
    // Controles na tela de bloqueio/notificação: é por eles que se pausa fora da conversa, e no
    // Android são eles que seguram o áudio em segundo plano por mais de ~3 minutos.
    try {
      novo.setActiveForLockScreen(true, { title: origem?.nome || 'Mensagem de voz', artist: 'Gennesis Conecta' });
    } catch {}
    novo.addListener('playbackStatusUpdate', (s) => {
      if (player !== novo) return;
      if (s.isLoaded) clearTimeout(espera);
      if (s.didJustFinish) return pararAudio();
      // Depois de carregar, segue o player: pode ter sido pausado pela tela de bloqueio.
      const tocando = s.isLoaded && Date.now() > confiarDepois ? s.playing : estado.tocando;
      publicar({ id: anexo.id, tocando, progresso: s.duration ? s.currentTime / s.duration : 0, origem });
    });
    confiarDepois = Date.now() + 700;
    publicar({ id: anexo.id, tocando: true, progresso: 0, origem });
    novo.setPlaybackRate(velocidade);
    novo.play();
    espera = setTimeout(() => {
      if (player !== novo || novo.isLoaded) return;
      pararAudio();
      falhou();
    }, 8_000);
    return true;
  } catch {
    pararAudio();
    return false;
  }
}
