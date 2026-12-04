import { useEffect, useRef, useState } from 'react';

const BARRAS = 64;

/** Volume ao vivo do microfone: pontinhos que viram barras, entrando pela direita. */
export function OndaGravacao({ stream }: { stream: MediaStream | null }) {
  const [niveis, setNiveis] = useState<number[]>(() => Array(BARRAS).fill(0));
  const contexto = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!stream || typeof AudioContext === 'undefined') return;
    const audio = new AudioContext();
    contexto.current = audio;
    void audio.resume();
    const analisador = audio.createAnalyser();
    analisador.fftSize = 1024;
    const origem = audio.createMediaStreamSource(stream);
    origem.connect(analisador);
    const amostras = new Uint8Array(analisador.fftSize);
    const relogio = setInterval(() => {
      analisador.getByteTimeDomainData(amostras);
      let soma = 0;
      for (let i = 0; i < amostras.length; i += 1) {
        const v = (amostras[i]! - 128) / 128;
        soma += v * v;
      }
      // Em decibéis, para a fala baixa também aparecer.
      const db = 20 * Math.log10(Math.sqrt(soma / amostras.length) || 0.0001);
      const nivel = Math.min(1, Math.max(0, (db + 50) / 40));
      setNiveis((atuais) => [...atuais.slice(1), nivel]);
    }, 90);
    return () => {
      clearInterval(relogio);
      origem.disconnect();
      void audio.close();
    };
  }, [stream]);

  return (
    <span className="flex h-7 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden" aria-hidden>
      {niveis.map((n, i) => (
        <span
          key={i}
          className="w-[3px] shrink-0 rounded-full bg-gray-400 dark:bg-gray-500"
          style={{ height: 3 + Math.round(n * 23) }}
        />
      ))}
    </span>
  );
}
