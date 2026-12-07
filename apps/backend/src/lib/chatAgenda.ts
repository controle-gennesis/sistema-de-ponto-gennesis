/** Envia as mensagens agendadas e os lembretes que chegaram na hora. */
import { prisma } from './prisma';
import { ChatService } from '../services/ChatService';
import { sendPushToUsers } from '../services/PushNotificationService';

const chatService = new ChatService();

async function enviarAgendadas() {
  const vencidas = await prisma.scheduledMessage.findMany({
    where: { sentAt: null, sendAt: { lte: new Date() } },
    orderBy: { sendAt: 'asc' },
    take: 50,
  });
  for (const agendada of vencidas) {
    // Marca antes de enviar: nunca sai duas vezes.
    const { count } = await prisma.scheduledMessage.updateMany({
      where: { id: agendada.id, sentAt: null },
      data: { sentAt: new Date() },
    });
    if (!count) continue;
    try {
      const { chatId, senderId, content, topicId } = agendada;
      await chatService.sendDirectMessage({ chatId, senderId, content, topicId });
    } catch (e) {
      const error = e instanceof Error ? e.message.slice(0, 200) : 'Não foi possível enviar';
      await prisma.scheduledMessage.update({ where: { id: agendada.id }, data: { error } });
    }
  }
}

async function enviarLembretes() {
  const vencidos = await prisma.messageReminder.findMany({
    where: { sentAt: null, remindAt: { lte: new Date() } },
    include: { message: { select: { chatId: true, content: true, deletedAt: true, sender: { select: { name: true } } } } },
    take: 50,
  });
  for (const lembrete of vencidos) {
    const { count } = await prisma.messageReminder.updateMany({
      where: { id: lembrete.id, sentAt: null },
      data: { sentAt: new Date() },
    });
    if (!count || lembrete.message.deletedAt) continue;
    const texto = lembrete.message.content === '(anexo)' ? 'Anexo' : lembrete.message.content;
    await sendPushToUsers([lembrete.userId], {
      title: '⏰ Lembrete',
      body: `${lembrete.message.sender?.name || 'Mensagem'}: ${texto.slice(0, 140)}`,
      data: { type: 'chat-reminder', chatId: lembrete.message.chatId, messageId: lembrete.messageId },
    });
  }
}

export function iniciarAgendaDoChat() {
  let rodando = false;
  setInterval(async () => {
    if (rodando) return;
    rodando = true;
    try {
      await enviarAgendadas();
      await enviarLembretes();
    } catch (e) {
      console.warn('[chat] agenda:', e instanceof Error ? e.message : e);
    } finally {
      rodando = false;
    }
  }, 20_000).unref();
}
