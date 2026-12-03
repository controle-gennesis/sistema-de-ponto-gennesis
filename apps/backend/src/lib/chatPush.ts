import { ChatType } from '@prisma/client';
import { prisma } from './prisma';
import { sendWebPushToUsers } from '../services/WebPushService';

type MensagemNova = {
  chatId: string;
  senderId: string;
  content: string;
  sender?: { name?: string | null } | null;
  attachments?: { fileName: string; mimeType?: string | null }[];
};

function resumo(mensagem: MensagemNova): string {
  const texto = mensagem.content?.trim();
  if (texto && texto !== '📎') return texto.length > 140 ? `${texto.slice(0, 137)}…` : texto;
  const anexo = mensagem.attachments?.[0];
  if (!anexo) return 'Nova mensagem';
  if (anexo.mimeType?.startsWith('image/')) return '📷 Foto';
  if (anexo.mimeType?.startsWith('audio/')) return '🎤 Mensagem de voz';
  return `📎 ${anexo.fileName}`;
}

/**
 * Aviso no navegador de ligação chegando. Atender só pela tela do Conecta que já estiver aberta.
 * Nunca lança.
 */
export async function avisarLigacaoNoNavegador(userId: string, chamada: Record<string, unknown>) {
  const nome = (chamada.from as { name?: string } | undefined)?.name?.trim() || 'Alguém';
  const video = Boolean(chamada.video);
  const grupo = Boolean(chamada.isGroupCall);
  const tipo = video ? 'chamada de vídeo' : 'ligação de voz';
  await sendWebPushToUsers([userId], {
    title: video ? `📹 ${nome} está chamando por vídeo` : `📞 ${nome} está ligando`,
    body: grupo ? `Chamada em grupo (${tipo})` : video ? 'Chamada de vídeo' : 'Ligação de voz',
    data: { type: 'call', chatId: chamada.chatId, callId: chamada.callId },
  });
}

/**
 * Aviso no navegador de mensagem nova no Chat (conversa direta ou grupo).
 * Só navegador: o celular não recebe. Nunca lança — o aviso não pode derrubar o envio.
 */
export async function avisarMensagemNoNavegador(
  chat: { id: string; chatType: ChatType; initiatorId: string; recipientId: string | null; groupName: string | null },
  mensagem: MensagemNova
) {
  try {
    // Sala de chamada: quem está nela já está com a tela aberta.
    if (chat.chatType !== ChatType.DIRECT && chat.chatType !== ChatType.GROUP) return;
    // Registros de ligação não são mensagens.
    if (mensagem.content?.startsWith('CALL_')) return;

    const grupo = chat.chatType === ChatType.GROUP;
    const participantes = grupo
      ? (await prisma.chatParticipant.findMany({ where: { chatId: chat.id }, select: { userId: true } })).map(
          (p) => p.userId
        )
      : [chat.initiatorId, chat.recipientId];
    const destinatarios = participantes.filter((id): id is string => !!id && id !== mensagem.senderId);

    const autor = mensagem.sender?.name?.trim() || 'Nova mensagem';
    await sendWebPushToUsers(destinatarios, {
      title: grupo ? `${autor} · ${chat.groupName?.trim() || 'Grupo'}` : autor,
      body: resumo(mensagem),
      data: { type: 'chat', chatId: chat.id },
    });
  } catch (err) {
    console.warn('[web-push] falha ao avisar mensagem:', err instanceof Error ? err.message : err);
  }
}
