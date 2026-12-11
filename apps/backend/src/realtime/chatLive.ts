import { WebSocket } from 'ws';
import { ChatType } from '@prisma/client';
import { prisma } from '../lib/prisma';

/**
 * Canal `/ws/calls?channel=chat&token=..`: "digitando…" / "gravando áudio…", avisos de que uma
 * conversa mudou (mensagem nova, lida, reação), para a tela aberta recarregar na hora, e quem
 * entrou ou saiu (online).
 */
const sockets = new Map<string, Set<WebSocket>>();
const membros = new Map<string, { ids: string[]; ate: number }>();

async function participantes(chatId: string): Promise<string[]> {
  const guardado = membros.get(chatId);
  if (guardado && guardado.ate > Date.now()) return guardado.ids;
  const chat = await prisma.chat.findUnique({
    where: { id: chatId },
    select: { chatType: true, initiatorId: true, recipientId: true, participants: { select: { userId: true } } },
  });
  const ids = !chat
    ? []
    : chat.chatType === ChatType.DIRECT
      ? [chat.initiatorId, chat.recipientId].filter((id): id is string => !!id)
      : chat.participants.map((p) => p.userId);
  membros.set(chatId, { ids, ate: Date.now() + 30_000 });
  return ids;
}

/** Quando cada pessoa fechou a última conexão: sai de online na hora, sem esperar a janela de 60 s. */
const saidas = new Map<string, number>();

/** Avisa todo mundo conectado que alguém entrou ou saiu (bolinha de online). */
function avisarPresenca(userId: string, online: boolean) {
  const raw = JSON.stringify({ type: 'chat:presence', userId, online });
  for (const [id] of sockets) if (id !== userId) enviar(id, raw);
}

/**
 * Online agora: com o chat aberto (conexão ao vivo) ou com batimento recente.
 * Quem fechou depois do último batimento já conta como fora.
 */
export function estaOnlineAoVivo(userId: string, lastSeenAt: Date | null): boolean {
  if (sockets.has(userId)) return true;
  if (!lastSeenAt || Date.now() - lastSeenAt.getTime() > 60_000) return false;
  const saiu = saidas.get(userId);
  return !(saiu && saiu >= lastSeenAt.getTime());
}

/** Quem está com o chat aberto agora. */
export function idsConectados(): string[] {
  return [...sockets.keys()];
}

function enviar(userId: string, raw: string) {
  for (const s of sockets.get(userId) ?? []) {
    if (s.readyState === WebSocket.OPEN) s.send(raw);
  }
}

export async function avisarConversaMudou(chatId: string) {
  try {
    const raw = JSON.stringify({ type: 'chat:changed', chatId });
    (await participantes(chatId)).forEach((id) => enviar(id, raw));
  } catch (e) {
    console.warn('[ws/chat]', e instanceof Error ? e.message : e);
  }
}

export function registerChatSocket(ws: WebSocket, userId: string): void {
  let set = sockets.get(userId);
  const chegou = !set;
  if (!set) {
    set = new Set();
    sockets.set(userId, set);
  }
  set.add(ws);
  if (chegou) {
    saidas.delete(userId);
    avisarPresenca(userId, true);
    void prisma.user.update({ where: { id: userId }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }

  ws.on('message', async (bruto) => {
    const texto = bruto.toString();
    if (texto === 'ping') {
      if (ws.readyState === WebSocket.OPEN) ws.send('pong');
      return;
    }
    try {
      const msg = JSON.parse(texto) as { type?: string; chatId?: string; kind?: string };
      if (msg.type !== 'chat:typing' || typeof msg.chatId !== 'string') return;
      const ids = await participantes(msg.chatId);
      if (!ids.includes(userId)) return;
      const kind = msg.kind === 'recording' || msg.kind === 'stop' ? msg.kind : 'typing';
      const aviso = JSON.stringify({ type: 'chat:typing', chatId: msg.chatId, userId, kind });
      ids.filter((id) => id !== userId).forEach((id) => enviar(id, aviso));
    } catch {
      /* mensagem inválida */
    }
  });
  ws.on('close', () => {
    const atual = sockets.get(userId);
    if (!atual) return;
    atual.delete(ws);
    if (atual.size > 0) return;
    sockets.delete(userId);
    // Um tempinho para reconectar (troca de rede, recarregar a página) antes de sair de online.
    setTimeout(() => {
      if (sockets.has(userId)) return;
      saidas.set(userId, Date.now());
      avisarPresenca(userId, false);
    }, 5_000);
  });
}
