'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Converte a gravação do navegador (webm/ogg/mp4) em MP3 mono, aceito pelo WhatsApp. */
async function blobToMp3(blob: Blob): Promise<Blob> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const AudioCtx: typeof AudioContext =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    const canal = audio.getChannelData(0);
    const pcm = new Int16Array(canal.length);
    for (let i = 0; i < canal.length; i++) {
      const v = Math.max(-1, Math.min(1, canal[i]));
      pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const encoder = new Mp3Encoder(1, audio.sampleRate, 64);
    const partes: Uint8Array[] = [];
    const bloco = 1152;
    for (let i = 0; i < pcm.length; i += bloco) {
      const out = encoder.encodeBuffer(pcm.subarray(i, i + bloco));
      if (out.length) partes.push(out);
    }
    const fim = encoder.flush();
    if (fim.length) partes.push(fim);
    return new Blob(partes as BlobPart[], { type: 'audio/mpeg' });
  } finally {
    void ctx.close();
  }
}

/** Grava áudio do microfone e devolve um MP3 pronto para enviar. */
export function useAudioRecorder() {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const cleanup = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    chunksRef.current = [];
    setRecording(false);
    setSeconds(0);
  }, []);

  const start = useCallback(async () => {
    if (recorderRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('Este navegador não permite gravar áudio.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = stream;
    const rec = new MediaRecorder(stream);
    chunksRef.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorderRef.current = rec;
    rec.start();
    setSeconds(0);
    setRecording(true);
    timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
  }, []);

  const cancel = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.onstop = null;
      rec.stop();
    }
    cleanup();
  }, [cleanup]);

  /** Para a gravação e devolve o MP3 (ou null se estiver vazia). */
  const finish = useCallback(async (): Promise<Blob | null> => {
    const rec = recorderRef.current;
    if (!rec) return null;
    const bruto = await new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' }));
      if (rec.state !== 'inactive') rec.stop();
      else resolve(new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' }));
    });
    cleanup();
    if (bruto.size === 0) return null;
    return blobToMp3(bruto);
  }, [cleanup]);

  useEffect(() => () => cancel(), [cancel]);

  return { recording, seconds, start, cancel, finish };
}
