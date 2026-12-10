import { ChatType } from '@prisma/client';
import { prisma } from './prisma';
import { sendPushToUsers } from '../services/PushNotificationService';
import { criarTokensDeResposta } from './chatReply';

/**
 * Avisos do Chat no celular e no navegador. Nenhuma função daqui lança: o aviso não pode derrubar
 * o envio da mensagem nem a ligação.
 */

type MensagemNova = {
  chatId: string;
  senderId: string;
  content: string;
  sender?: { name?: string | null } | null;
  attachments?: { fileName: string; mimeType?: string | null }[];
};

function resumo(mensagem: MensagemNova): string {
  const texto = mensagem.content?.trim();
  if (texto && texto !== '📎' && texto !== '(anexo)') {
    return texto.length > 180 ? `${texto.slice(0, 177)}…` : texto;
  }
  const anexo = mensagem.attachments?.[0];
  if (!anexo) return 'Nova mensagem';
  if (anexo.mimeType?.startsWith('image/')) return '📷 Foto';
  if (anexo.mimeType?.startsWith('audio/')) return '🎤 Mensagem de voz';
  if (anexo.mimeType?.startsWith('video/')) return '🎥 Vídeo';
  return `📎 ${anexo.fileName}`;
}

/** O celular baixa a foto sozinho, então o endereço precisa ser completo. */
function enderecoPublico(url?: string | null): string | undefined {
  const u = url?.trim();
  if (!u) return undefined;
  if (u.startsWith('https://')) return u;
  if (!u.startsWith('/')) return undefined;
  const base =
    process.env.API_PUBLIC_URL?.trim() ||
    process.env.BACKEND_PUBLIC_URL?.trim() ||
    (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '');
  if (!base) return undefined;
  return encodeURI(`${base.endsWith('/') ? base.slice(0, -1) : base}${u}`);
}

async function pessoa(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, profilePhotoUrl: true } });
  return { nome: u?.name?.trim() || 'Alguém', foto: enderecoPublico(u?.profilePhotoUrl) };
}

/** Ligação chegando. Tocar no aviso abre o Conecta, que recebe a chamada enquanto ela ainda toca. */
export async function avisarLigacao(userId: string, chamada: Record<string, unknown>) {
  try {
    const de = chamada.from as { id?: string; name?: string } | undefined;
    const quemLiga = de?.id ? await pessoa(de.id) : null;
    const video = Boolean(chamada.video);
    const grupo = Boolean(chamada.isGroupCall);
    const tipo = video ? 'Chamada de vídeo' : 'Ligação de voz';
    await sendPushToUsers([userId], {
      title: de?.name?.trim() || quemLiga?.nome || 'Alguém',
      body: `${video ? '📹' : '📞'} ${tipo}${grupo ? ' em grupo' : ''} · chamando você`,
      data: { type: 'call', chatId: chamada.chatId, callId: chamada.callId },
      image: quemLiga?.foto,
      ttl: 45,
    });
  } catch (err) {
    console.warn('[push] falha ao avisar ligação:', err instanceof Error ? err.message : err);
  }
}

/** Para quem estava sendo chamado quando a ligação acabou sem ser atendida. */
export async function avisarLigacaoPerdida(userIds: string[], quemLigouId: string, chatId: string, video: boolean) {
  try {
    if (!userIds.length) return;
    const quemLigou = await pessoa(quemLigouId);
    await sendPushToUsers(userIds, {
      title: quemLigou.nome,
      body: video ? '📹 Chamada de vídeo perdida' : '📞 Ligação perdida',
      data: { type: 'call-missed', chatId },
      image: quemLigou.foto,
    });
  } catch (err) {
    console.warn('[push] falha ao avisar ligação perdida:', err instanceof Error ? err.message : err);
  }
}

/** Mensagem nova em conversa direta ou grupo: um aviso por mensagem, com a foto de quem mandou. */
export async function avisarMensagem(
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
    // Quem silenciou a conversa não recebe aviso.
    const silenciaram = new Set(
      (
        await prisma.chatMute.findMany({
          where: { chatId: chat.id, OR: [{ until: null }, { until: { gt: new Date() } }] },
          select: { userId: true },
        })
      ).map((m) => m.userId)
    );
    const destinatarios = participantes.filter(
      (id): id is string => !!id && id !== mensagem.senderId && !silenciaram.has(id)
    );
    if (!destinatarios.length) return;

    const remetente = await pessoa(mensagem.senderId);
    const autor = mensagem.sender?.name?.trim() || remetente.nome;
    await sendPushToUsers(destinatarios, {
      // Grupo: nome do grupo em cima, quem mandou embaixo e a mensagem por último.
      title: grupo ? chat.groupName?.trim() || 'Grupo' : autor,
      ...(grupo ? { subtitle: autor } : {}),
      body: resumo(mensagem),
      data: { type: 'chat', chatId: chat.id },
      image: remetente.foto,
      // Botão "Responder" no próprio aviso (registrado no app).
      categoryId: 'chatReply',
      // No navegador, cada pessoa leva a própria autorização para responder.
      replyTokens: await criarTokensDeResposta(destinatarios, chat.id),
    });
  } catch (err) {
    console.warn('[push] falha ao avisar mensagem:', err instanceof Error ? err.message : err);
  }
}
