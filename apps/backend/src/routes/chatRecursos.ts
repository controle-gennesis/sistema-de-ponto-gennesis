/**
 * Recursos do chat além das mensagens: reação, silenciar, preferências sincronizadas, busca geral,
 * lembrete, agendamento e prévia de link. Montado depois do `authenticate` de chats.ts.
 */
import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { ChatType, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import type { AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { previaDoLink } from '../lib/linkPreview';
import { avisarConversaMudou } from '../realtime/chatLive';
import { ChatService } from '../services/ChatService';

const router = Router();
const chatService = new ChatService();

const rota =
  (fn: (req: AuthRequest, res: Response, userId: string) => Promise<unknown>) =>
  async (req: any, res: Response, next: (e?: unknown) => void) => {
    try {
      const userId = (req as AuthRequest).user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      res.json({ success: true, data: (await fn(req, res, userId)) ?? null });
    } catch (error) {
      next(error);
    }
  };

/** Conversas (direta, grupo ou sala de chamada) de que a pessoa participa. */
const minhasConversas = (userId: string): Prisma.ChatWhereInput => ({
  OR: [
    { chatType: ChatType.DIRECT, OR: [{ initiatorId: userId }, { recipientId: userId }] },
    { chatType: { in: [ChatType.GROUP, ChatType.GROUP_CALL] }, participants: { some: { userId } } },
  ],
});

async function exigirConversa(userId: string, chatId: string) {
  const chat = await prisma.chat.findFirst({ where: { id: chatId, AND: [minhasConversas(userId)] }, select: { id: true } });
  if (!chat) throw createError('Você não tem acesso a esta conversa', 403);
}

async function exigirMensagem(userId: string, messageId: string) {
  const mensagem = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null, isSystem: false, chat: minhasConversas(userId) },
    select: { id: true, chatId: true },
  });
  if (!mensagem) throw createError('Mensagem não encontrada', 404);
  return mensagem;
}

const dataFutura = (valor: unknown) => {
  const data = new Date(String(valor ?? ''));
  if (Number.isNaN(data.getTime()) || data.getTime() < Date.now() + 30_000) {
    throw createError('Escolha um horário no futuro', 400);
  }
  if (data.getTime() > Date.now() + 366 * 86_400_000) throw createError('Escolha uma data em até um ano', 400);
  return data;
};

// Reação: uma por pessoa; sem emoji, tira.
router.put(
  '/direct/messages/:messageId/reaction',
  rota(async (req, _res, userId) => {
    const { id: messageId, chatId } = await exigirMensagem(userId, req.params.messageId);
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim().slice(0, 16) : '';
    if (emoji) {
      await prisma.messageReaction.upsert({
        where: { messageId_userId: { messageId, userId } },
        create: { messageId, userId, emoji },
        update: { emoji },
      });
    } else {
      await prisma.messageReaction.deleteMany({ where: { messageId, userId } });
    }
    // Entra na sincronização de quem só busca o que mudou.
    await prisma.message.update({ where: { id: messageId }, data: { updatedAt: new Date() } });
    void avisarConversaMudou(chatId);
  }),
);

// Silenciar: `minutes` vazio com `muted` verdadeiro = até reativar.
router.put(
  '/direct/:chatId/mute',
  rota(async (req, _res, userId) => {
    const { chatId } = req.params;
    await exigirConversa(userId, chatId);
    if (!req.body?.muted) {
      await prisma.chatMute.deleteMany({ where: { userId, chatId } });
      return { muted: false, until: null };
    }
    const minutos = Number(req.body.minutes);
    const until = Number.isFinite(minutos) && minutos > 0 ? new Date(Date.now() + minutos * 60_000) : null;
    await prisma.chatMute.upsert({
      where: { userId_chatId: { userId, chatId } },
      create: { userId, chatId, until },
      update: { until },
    });
    return { muted: true, until };
  }),
);

// Encaminhar: copia o texto, os anexos e o cartão (sem os votos) para outra conversa.
router.post(
  '/direct/messages/:messageId/forward',
  rota(async (req, _res, userId) => {
    const { id } = await exigirMensagem(userId, req.params.messageId);
    const origem = await prisma.message.findUniqueOrThrow({ where: { id }, include: { attachments: true } });
    const chatId = String(req.body?.chatId ?? '');
    await exigirConversa(userId, chatId);
    await chatService.sendDirectMessage({
      chatId,
      senderId: userId,
      content: origem.content,
      extra: (origem.extra ?? undefined) as any,
      attachments: origem.attachments.map((a) => ({
        fileName: a.fileName,
        fileUrl: a.fileUrl as string,
        fileKey: a.fileKey as string,
        fileSize: a.fileSize as number,
        mimeType: a.mimeType as string,
      })),
    });
    void avisarConversaMudou(chatId);
  }),
);

const CHAVES = ['favorites', 'lists', 'pinned', 'archived'];

router.get(
  '/direct/preferences',
  rota(async (_req, _res, userId) => {
    const linha = await prisma.chatUserPreference.findUnique({ where: { userId } });
    return { preferences: linha?.data ?? {} };
  }),
);

router.put(
  '/direct/preferences',
  rota(async (req, _res, userId) => {
    const { key, value } = req.body ?? {};
    if (!CHAVES.includes(key) || !Array.isArray(value) || JSON.stringify(value).length > 60_000) {
      throw createError('Preferência inválida', 400);
    }
    // Mescla no banco: dois aparelhos salvando chaves diferentes não se apagam.
    const parte = JSON.stringify({ [key]: value });
    await prisma.$executeRaw`
      INSERT INTO "chat_user_preferences" ("userId", "data", "updatedAt")
      VALUES (${userId}, ${parte}::jsonb, NOW())
      ON CONFLICT ("userId") DO UPDATE SET "data" = "chat_user_preferences"."data" || ${parte}::jsonb, "updatedAt" = NOW()
    `;
  }),
);

// Busca em todas as conversas: texto da mensagem ou nome do arquivo.
router.get(
  '/direct/search',
  rota(async (req, _res, userId) => {
    const q = String(req.query.q ?? '').trim().slice(0, 100);
    if (q.length < 2) return [];
    const [limpas, escondidas] = await Promise.all([
      prisma.chatUserPrivacy.findMany({ where: { userId, clearedAt: { not: null } }, select: { chatId: true, clearedAt: true } }),
      prisma.messageHiddenForUser.findMany({ where: { userId }, select: { messageId: true } }),
    ]);
    const contem = { contains: q, mode: 'insensitive' as const };
    const achadas = await prisma.message.findMany({
      where: {
        deletedAt: null,
        isSystem: false,
        chat: minhasConversas(userId),
        id: { notIn: escondidas.map((e) => e.messageId) },
        NOT: limpas.map((l) => ({ chatId: l.chatId, createdAt: { lte: l.clearedAt! } })),
        OR: [{ content: contem }, { attachments: { some: { fileName: contem } } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        id: true,
        chatId: true,
        content: true,
        createdAt: true,
        sender: { select: { id: true, name: true } },
        attachments: { select: { fileName: true }, take: 1 },
      },
    });
    return achadas;
  }),
);

router.post(
  '/direct/messages/:messageId/reminder',
  rota(async (req, _res, userId) => {
    const { id: messageId } = await exigirMensagem(userId, req.params.messageId);
    const remindAt = dataFutura(req.body?.remindAt);
    if ((await prisma.messageReminder.count({ where: { userId, sentAt: null } })) >= 100) {
      throw createError('Você já tem lembretes demais pendentes', 400);
    }
    // Um lembrete por mensagem: o novo horário substitui o anterior.
    await prisma.messageReminder.deleteMany({ where: { userId, messageId, sentAt: null } });
    return prisma.messageReminder.create({ data: { userId, messageId, remindAt } });
  }),
);

router.get(
  '/direct/:chatId/scheduled',
  rota(async (req, _res, userId) => {
    await exigirConversa(userId, req.params.chatId);
    return prisma.scheduledMessage.findMany({
      where: { chatId: req.params.chatId, senderId: userId, OR: [{ sentAt: null }, { error: { not: null } }] },
      orderBy: { sendAt: 'asc' },
    });
  }),
);

router.post(
  '/direct/:chatId/scheduled',
  rota(async (req, _res, userId) => {
    const { chatId } = req.params;
    await exigirConversa(userId, chatId);
    const content = String(req.body?.content ?? '').trim();
    if (!content || content.length > 4000) throw createError('Escreva a mensagem', 400);
    if ((await prisma.scheduledMessage.count({ where: { senderId: userId, sentAt: null } })) >= 50) {
      throw createError('Você já tem mensagens agendadas demais', 400);
    }
    const topicId = typeof req.body?.topicId === 'string' ? req.body.topicId : null;
    return prisma.scheduledMessage.create({
      data: { chatId, senderId: userId, content, topicId, sendAt: dataFutura(req.body?.sendAt) },
    });
  }),
);

router.delete(
  '/direct/scheduled/:id',
  rota(async (req, _res, userId) => {
    await prisma.scheduledMessage.deleteMany({ where: { id: req.params.id, senderId: userId } });
  }),
);

router.get(
  '/direct/link-preview',
  rateLimit({ windowMs: 60_000, max: 90, standardHeaders: true, legacyHeaders: false }),
  rota(async (req) => {
    const url = String(req.query.url ?? '').trim();
    if (!/^https?:\/\//i.test(url) || url.length > 2000) return null;
    return previaDoLink(url);
  }),
);

export default router;
