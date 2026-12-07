import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { AudioPlayer } from 'expo-audio';

/**
 * Toca os áudios do chat dentro do app, um de cada vez. A parte nativa só existe em builds recentes;
 * sem ela (ou quando o aparelho não lê o formato) quem chama abre o arquivo como antes.
 */
const temAudio = Boolean(requireOptionalNativeModule('ExpoAudio'));

export type Tocando = { id: string | null; tocando: boolean; progresso: number };

const PARADO: Tocando = { id: null, tocando: false, progresso: 0 };
let estado = PARADO;
let player: AudioPlayer | null = null;
let espera: ReturnType<typeof setTimeout> | undefined;
const ouvintes = new Set<(e: Tocando) => void>();

function publicar(novo: Tocando) {
  estado = novo;
  ouvintes.forEach((f) => f(novo));
}

export function pararAudio() {
  clearTimeout(espera);
  player?.remove();
  player = null;
  publicar(PARADO);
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

export function mudarVelocidade(velocidade: number) {
  player?.setPlaybackRate(velocidade);
}

/** `false` = não dá para tocar aqui. `falhou` é chamado se o arquivo não carregar. */
export function tocarOuPausar(
  anexo: { id: string; fileName: string },
  url: string | undefined,
  velocidade: number,
  falhou: () => void,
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
    void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
    const novo = createAudioPlayer({ uri: url }, { updateInterval: 200 });
    player = novo;
    novo.shouldCorrectPitch = true;
    novo.addListener('playbackStatusUpdate', (s) => {
      if (player !== novo) return;
      if (s.isLoaded) clearTimeout(espera);
      if (s.didJustFinish) return pararAudio();
      publicar({ id: anexo.id, tocando: estado.tocando, progresso: s.duration ? s.currentTime / s.duration : 0 });
    });
    publicar({ id: anexo.id, tocando: true, progresso: 0 });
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
