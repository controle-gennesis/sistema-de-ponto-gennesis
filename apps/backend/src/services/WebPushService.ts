import { randomUUID } from 'crypto';
import webpush from 'web-push';
import { prisma } from '../lib/prisma';

/**
 * Avisos no navegador (Web Push): chegam mesmo com o Conecta fechado.
 * Precisa de VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY no ambiente; sem elas o recurso fica desligado.
 * Cada navegador autorizado fica na tabela `web_push_subscriptions`.
 */

/** Só aceitamos endereços dos serviços de push dos navegadores (o servidor faz POST neles). */
const HOSTS_DE_PUSH = [
  'fcm.googleapis.com',
  '.push.services.mozilla.com',
  '.notify.windows.com',
  'web.push.apple.com',
  '.push.apple.com',
];

export type WebPushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

let configurado: boolean | null = null;

function configurar(): boolean {
  if (configurado !== null) return configurado;
  const publica = process.env.VAPID_PUBLIC_KEY?.trim();
  const privada = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publica || !privada) {
    configurado = false;
    return false;
  }
  try {
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT?.trim() || 'https://www.gennesisconecta.com.br',
      publica,
      privada,
    );
    configurado = true;
  } catch (err) {
    console.warn('[web-push] chaves VAPID inválidas:', err instanceof Error ? err.message : err);
    configurado = false;
  }
  return configurado;
}

export function getWebPushPublicKey(): string | null {
  return configurar() ? process.env.VAPID_PUBLIC_KEY!.trim() : null;
}

export function isValidWebPushSubscription(value: unknown): value is WebPushSubscriptionInput {
  const sub = value as WebPushSubscriptionInput | null;
  if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 2000) return false;
  if (typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string') return false;
  if (sub.keys.p256dh.length > 200 || sub.keys.auth.length > 100) return false;
  try {
    const url = new URL(sub.endpoint);
    return (
      url.protocol === 'https:' &&
      HOSTS_DE_PUSH.some((h) => (h.startsWith('.') ? url.hostname.endsWith(h) : url.hostname === h))
    );
  } catch {
    return false;
  }
}

/** Registra o navegador (ou passa para o usuário atual, em computador compartilhado). */
export async function saveWebPushSubscription(userId: string, sub: WebPushSubscriptionInput) {
  await prisma.$executeRaw`
    INSERT INTO "web_push_subscriptions" ("id", "userId", "endpoint", "p256dh", "auth", "createdAt", "updatedAt")
    VALUES (${randomUUID()}, ${userId}, ${sub.endpoint}, ${sub.keys.p256dh}, ${sub.keys.auth}, NOW(), NOW())
    ON CONFLICT ("endpoint")
    DO UPDATE SET "userId" = EXCLUDED."userId", "p256dh" = EXCLUDED."p256dh", "auth" = EXCLUDED."auth", "updatedAt" = NOW()
  `;
}

export async function removeWebPushSubscription(userId: string, endpoint: string) {
  await prisma.$executeRaw`
    DELETE FROM "web_push_subscriptions" WHERE "endpoint" = ${endpoint} AND "userId" = ${userId}
  `;
}

/** Tela que o clique no aviso abre, conforme o tipo. */
function telaDoAviso(title: string, data?: Record<string, unknown>): string {
  const tipo = String(data?.type ?? data?.kind ?? '');
  switch (tipo) {
    case 'call':
    case 'call-missed':
    case 'chat':
    case 'chat-reminder':
      return `/ponto/conversas?conversa=${encodeURIComponent(String(data?.chatId ?? ''))}`;
    case 'approval-pending':
      return '/ponto/aprovacoes';
    case 'fuel':
      return '/ponto/solicitar-combustivel';
    case 'reservation':
      return '/ponto/reserva-veiculos';
    case 'dp-request-new':
      return '/ponto/gerenciar-solicitacoes-gerais';
    case 'dp':
    case 'dp-request-message':
      return '/ponto/solicitacoes-gerais';
    case 'dp-contabilidade':
      return title.startsWith('Novo pedido') ? '/ponto/dp-contabilidade' : '/ponto/solicitacoes-contabilidade';
    case 'workorder':
      return '/ponto/meus-chamados';
    case 'planner-task':
      return '/ponto/agenda?view=tasks';
    case 'kanban-assigned':
    case 'kanban-mention':
    case 'kanban-checklist':
    case 'kanban-comment':
      return '/ponto/kanban';
    default:
      return '/ponto';
  }
}

/** Envia para todos os navegadores autorizados dos usuários. Nunca lança. */
export async function sendWebPushToUsers(
  userIds: string[],
  payload: { title: string; body: string; data?: Record<string, unknown>; replyTokens?: Map<string, string> },
) {
  try {
    if (!userIds.length || !configurar()) return;
    const subs = await prisma.$queryRaw<Array<{ userId: string; endpoint: string; p256dh: string; auth: string }>>`
      SELECT "userId", "endpoint", "p256dh", "auth" FROM "web_push_subscriptions" WHERE "userId" = ANY(${userIds}::text[])
    `;
    if (!subs.length) return;

    const base = {
      title: payload.title,
      body: payload.body,
      url: telaDoAviso(payload.title, payload.data),
      // Uma notificação por conversa: a mensagem nova substitui a anterior.
      ...(payload.data?.type === 'chat' ? { tag: `chat-${payload.data.chatId}`, chat: true } : {}),
      ...(payload.data?.type === 'call' ? { tag: `call-${payload.data.callId}`, call: true } : {}),
    };
    /** A autorização de resposta é de cada pessoa. */
    const mensagemPara = (userId: string) =>
      JSON.stringify({ ...base, replyToken: payload.replyTokens?.get(userId) });
    // Ligação só interessa na hora: não entregar atrasada.
    const ligacao = payload.data?.type === 'call';
    const mortos: string[] = [];
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            mensagemPara(s.userId),
            ligacao ? { TTL: 45, urgency: 'high', timeout: 10_000 } : { TTL: 60 * 60 * 24, timeout: 10_000 },
          );
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          // 404/410: o navegador cancelou a autorização.
          if (status === 404 || status === 410) mortos.push(s.endpoint);
          else console.warn('[web-push] falha ao enviar:', status ?? (err instanceof Error ? err.message : err));
        }
      }),
    );
    if (mortos.length) {
      await prisma.$executeRaw`DELETE FROM "web_push_subscriptions" WHERE "endpoint" = ANY(${mortos}::text[])`;
    }
  } catch (err) {
    console.warn('[web-push] falha ao enviar:', err instanceof Error ? err.message : err);
  }
}
