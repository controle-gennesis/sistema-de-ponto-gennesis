'use client';

const STORAGE_MUTED_KEY = 'chat-sounds-muted';

let audioCtx: AudioContext | null = null;
let incomingRingTimer: ReturnType<typeof setInterval> | null = null;
/** Tom de "chamando": um áudio em repetição, que não depende de temporizador. */
let ringbackAudio: HTMLAudioElement | null = null;
let ringbackUrl: string | null = null;
let incomingOscillators: OscillatorNode[] = [];

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  return audioCtx;
}

export function areChatSoundsMuted(): boolean {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem(STORAGE_MUTED_KEY) === '1';
}

export function setChatSoundsMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  if (muted) {
    localStorage.setItem(STORAGE_MUTED_KEY, '1');
    stopIncomingCallRing();
    stopOutgoingCallRingback();
  } else {
    localStorage.removeItem(STORAGE_MUTED_KEY);
  }
}

/** Desbloqueia áudio após gesto do usuário (política de autoplay dos navegadores). */
export async function unlockChatAudio(): Promise<void> {
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      /* ignore */
    }
  }
}

function stopOscillators(nodes: OscillatorNode[]) {
  nodes.forEach((o) => {
    try {
      o.stop();
      o.disconnect();
    } catch {
      /* ignore */
    }
  });
  nodes.length = 0;
}

function playDualTone(
  durationSec: number,
  gain = 0.12,
  freqs: [number, number] = [440, 480]
) {
  const ctx = getCtx();
  if (!ctx || areChatSoundsMuted()) return;
  const master = ctx.createGain();
  master.gain.value = gain;
  master.connect(ctx.destination);

  const oscs: OscillatorNode[] = [];
  freqs.forEach((freq) => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    osc.connect(master);
    osc.start();
    osc.stop(ctx.currentTime + durationSec);
    oscs.push(osc);
  });
  return oscs;
}

/**
 * Monta um ciclo de discagem (dois toques e pausa) em WAV, para tocar em repetição.
 */
function criarCicloDeDiscagem(): string {
  const taxa = 16000;
  const amostras = Math.round(taxa * 2.2);
  const dados = new DataView(new ArrayBuffer(44 + amostras * 2));
  const texto = (pos: number, t: string) => {
    for (let i = 0; i < t.length; i++) dados.setUint8(pos + i, t.charCodeAt(i));
  };
  texto(0, 'RIFF');
  dados.setUint32(4, 36 + amostras * 2, true);
  texto(8, 'WAVEfmt ');
  dados.setUint32(16, 16, true);
  dados.setUint16(20, 1, true); // PCM
  dados.setUint16(22, 1, true); // mono
  dados.setUint32(24, taxa, true);
  dados.setUint32(28, taxa * 2, true);
  dados.setUint16(32, 2, true);
  dados.setUint16(34, 16, true);
  texto(36, 'data');
  dados.setUint32(40, amostras * 2, true);

  const toques = [0, 0.75];
  const duracao = 0.55;
  const rampa = 0.012; // entrada e saída suaves, sem estalo
  for (let i = 0; i < amostras; i++) {
    const t = i / taxa;
    const inicio = toques.find((de) => t >= de && t < de + duracao);
    if (inicio === undefined) continue;
    const volume = Math.min(1, (t - inicio) / rampa, (inicio + duracao - t) / rampa);
    const onda = Math.sin(2 * Math.PI * 425 * t) + Math.sin(2 * Math.PI * 475 * t);
    dados.setInt16(44 + i * 2, Math.round(onda * 0.13 * volume * 32767), true);
  }
  return URL.createObjectURL(new Blob([dados.buffer], { type: 'audio/wav' }));
}

/** Toque de chamada recebida (repete até parar). */
export function startIncomingCallRing(): void {
  if (areChatSoundsMuted()) return;
  stopIncomingCallRing();
  void unlockChatAudio().then(() => {
    const ctx = getCtx();
    if (!ctx || areChatSoundsMuted()) return;

    const ringOnce = () => {
      stopOscillators(incomingOscillators);
      incomingOscillators = playDualTone(0.9, 0.14) ?? [];
    };

    ringOnce();
    incomingRingTimer = setInterval(ringOnce, 2800);
  });
}

export function stopIncomingCallRing(): void {
  if (incomingRingTimer) {
    clearInterval(incomingRingTimer);
    incomingRingTimer = null;
  }
  stopOscillators(incomingOscillators);
}

/** Tom de discagem enquanto aguarda atender (chamada saindo) — repete até parar. */
export function startOutgoingCallRingback(): void {
  if (typeof window === 'undefined' || areChatSoundsMuted()) return;
  stopOutgoingCallRingback();
  ringbackUrl ??= criarCicloDeDiscagem();
  const audio = new Audio(ringbackUrl);
  audio.loop = true;
  ringbackAudio = audio;
  const tocar = () => void audio.play().catch(() => {});
  // Abrir o microfone pode pausar o som (fones sem fio trocam de modo): volta a tocar sozinho.
  audio.addEventListener('pause', () => {
    window.setTimeout(() => {
      if (ringbackAudio === audio) tocar();
    }, 300);
  });
  tocar();
}

export function stopOutgoingCallRingback(): void {
  const audio = ringbackAudio;
  ringbackAudio = null;
  audio?.pause();
}

/** Notificação curta de nova mensagem. */
export function playNewMessageSound(): void {
  if (areChatSoundsMuted()) return;
  void unlockChatAudio().then(() => {
    const ctx = getCtx();
    if (!ctx || areChatSoundsMuted()) return;

    const notes = [
      { freq: 523.25, at: 0, dur: 0.09 },
      { freq: 659.25, at: 0.1, dur: 0.09 },
      { freq: 783.99, at: 0.2, dur: 0.14 },
    ];

    const master = ctx.createGain();
    master.gain.value = 0.1;
    master.connect(ctx.destination);

    notes.forEach(({ freq, at, dur }) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0, ctx.currentTime + at);
      g.gain.linearRampToValueAtTime(0.12, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + dur);
      osc.connect(g);
      g.connect(master);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + dur + 0.02);
    });
  });
}
