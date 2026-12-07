'use client';

import { useEffect, useState } from 'react';

/** Um só contexto de áudio para todos os medidores (o navegador limita quantos podem existir). */
let contexto: AudioContext | null = null;

function obterContexto(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as any).webkitAudioContext;
  if (!Ctor) return null;
  contexto ??= new Ctor() as AudioContext;
  if (contexto.state === 'suspended') void contexto.resume().catch(() => {});
  return contexto;
}

/** Volume (RMS) a partir do qual consideramos que a pessoa está falando. */
const LIMIAR = 0.02;
/** Segura o aceso entre uma palavra e outra, para não piscar demais. */
const SEGURA_MS = 450;

type Fluxo = MediaStream | null | undefined;

/**
 * Força da voz no fluxo (ou no mais alto dos fluxos): 0 = calado, até 5. Não mexe no som: só escuta.
 * Microfone desligado manda silêncio, então fica em 0.
 */
export function useNivelDeVoz(fluxos: Fluxo | Fluxo[]): number {
  const [nivel, setNivel] = useState(0);
  const lista = (Array.isArray(fluxos) ? fluxos : [fluxos]).filter(
    (f): f is MediaStream => !!f && f.getAudioTracks().length > 0
  );
  const faixas = lista.map((f) => f.getAudioTracks()[0].id).join('|');

  useEffect(() => {
    setNivel(0);
    if (!faixas) return;
    const ctx = obterContexto();
    if (!ctx) return;

    const fontes: MediaStreamAudioSourceNode[] = [];
    const medidores: AnalyserNode[] = [];
    for (const fluxo of lista) {
      try {
        const fonte = ctx.createMediaStreamSource(fluxo);
        const medidor = ctx.createAnalyser();
        medidor.fftSize = 512;
        fonte.connect(medidor);
        fontes.push(fonte);
        medidores.push(medidor);
      } catch {
        /* fluxo sem áudio */
      }
    }
    const amostras = new Uint8Array(512);
    let ultimaVoz = 0;
    let ultimoNivel = 1;

    const timer = window.setInterval(() => {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      const agora = Date.now();
      let maior = 0;
      for (const medidor of medidores) {
        medidor.getByteTimeDomainData(amostras);
        let soma = 0;
        for (let i = 0; i < amostras.length; i++) {
          const v = (amostras[i] - 128) / 128;
          soma += v * v;
        }
        maior = Math.max(maior, Math.sqrt(soma / amostras.length));
      }
      if (maior > LIMIAR) {
        ultimaVoz = agora;
        ultimoNivel = Math.min(5, 1 + Math.floor((maior - LIMIAR) / 0.025));
      }
      setNivel(agora - ultimaVoz < SEGURA_MS ? ultimoNivel : 0);
    }, 100);

    return () => {
      window.clearInterval(timer);
      fontes.forEach((f) => f.disconnect());
    };
    // `faixas` resume quais áudios estão sendo medidos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faixas]);

  return nivel;
}

/** `true` enquanto sai voz. */
export function useFalando(fluxos: Fluxo | Fluxo[]): boolean {
  return useNivelDeVoz(fluxos) > 0;
}
