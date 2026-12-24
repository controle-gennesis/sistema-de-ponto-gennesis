import { ChatType } from '@prisma/client';
import { prisma } from './prisma';
import { sendPushToUsers } from '../services/PushNotificationService';
import { enviarVoipLigacao } from '../services/VoipPushService';
import { criarTokensDeResposta } from './chatReply';
import { signMediaToken, PUBLIC_UPLOAD_PREFIXES } from './mediaToken';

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

/**
 * A foto do grupo fica numa pasta que exige login (o app abre com a chave ?mt=). O iPhone baixa a imagem
 * do aviso sozinho, sem login, então o endereço dela leva uma chave temporária de um dos destinatários.
 */
async function fotoDoGrupoParaAviso(url: string | null | undefined, userId?: string): Promise<string | undefined> {
  const u = url?.trim();
  if (!u) return undefined;
  let caminho: string | null = null;
  if (u.startsWith('/uploads/')) {
    caminho = u;
  } else if (/^https:\/\/[^/]*amazonaws\.com\//i.test(u)) {
    // Arquivo no armazenamento externo: o servidor entrega pelo mesmo caminho /uploads/<chave>.
    try {
      caminho = `/uploads/${decodeURIComponent(new URL(u).pathname.replace(/^\//, ''))}`;
    } catch {
      return undefined;
    }
  }
  if (!caminho) return enderecoPublico(u);
  const publica = PUBLIC_UPLOAD_PREFIXES.some((p) => caminho!.startsWith(`/uploads${p}`));
  if (publica) return enderecoPublico(caminho);
  if (!userId) return undefined;
  try {
    const dono = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, tokenVersion: true } });
    if (!dono) return undefined;
    const { token } = signMediaToken(dono);
    const base = enderecoPublico(caminho);
    return base ? `${base}?mt=${encodeURIComponent(token)}` : undefined;
  } catch {
    return undefined;
  }
}

async function pessoa(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, profilePhotoUrl: true } });
  return { nome: u?.name?.trim() || 'Alguém', foto: enderecoPublico(u?.profilePhotoUrl) };
}

/** Nome e foto do grupo, quando a conversa é um grupo. */
async function dadosDoGrupo(chatId: unknown, paraUserId?: string) {
  if (typeof chatId !== 'string' || !chatId) return null;
  const chat = await prisma.chat.findUnique({
    where: { id: chatId },
    select: { chatType: true, groupName: true, groupAvatarUrl: true },
  });
  if (chat?.chatType !== ChatType.GROUP) return null;
  return { grupo: chat.groupName?.trim() || 'Grupo', fotoGrupo: await fotoDoGrupoParaAviso(chat.groupAvatarUrl, paraUserId) };
}

/** Ligação chegando. Tocar no aviso abre o Conecta, que recebe a chamada enquanto ela ainda toca. */
export async function avisarLigacao(userId: string, chamada: Record<string, unknown>) {
  try {
    const de = chamada.from as { id?: string; name?: string } | undefined;
    const quemLiga = de?.id ? await pessoa(de.id) : null;
    const video = Boolean(chamada.video);
    const grupo = Boolean(chamada.isGroupCall);
    const tipo = video ? 'Chamada de vídeo' : 'Ligação de voz';
    const autor = de?.name?.trim() || quemLiga?.nome || 'Alguém';
    // Em grupo, o aviso diz de qual grupo é: nome do grupo em cima e quem está ligando embaixo.
    const doGrupo = grupo ? await dadosDoGrupo(chamada.chatId, userId) : null;
    // iPhone: a ligação chega pela tela nativa (VoIP push); onde isso deu certo, o aviso comum não vai.
    const porVoip = await enviarVoipLigacao(userId, {
      callId: String(chamada.callId ?? ''),
      nome: doGrupo?.grupo ?? autor,
      video,
      grupo,
      chatId: String(chamada.chatId ?? ''),
    });
    await sendPushToUsers([userId], {
      ...(porVoip > 0 ? { skipPlatforms: ['ios'] } : {}),
      title: doGrupo?.grupo ?? autor,
      ...(doGrupo ? { subtitle: autor } : {}),
      body: `${video ? '📹' : '📞'} ${tipo}${grupo ? ' em grupo' : ''} · chamando você`,
      data: {
        type: 'call',
        chatId: chamada.chatId,
        callId: chamada.callId,
        de: de?.id,
        autor,
        avatar: quemLiga?.foto,
        ...(doGrupo ?? {}),
      },
      image: quemLiga?.foto,
      mutableContent: true,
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
    const doGrupo = await dadosDoGrupo(chatId, userIds[0]);
    await sendPushToUsers(userIds, {
      title: doGrupo?.grupo ?? quemLigou.nome,
      ...(doGrupo ? { subtitle: quemLigou.nome } : {}),
      body: video ? '📹 Chamada de vídeo perdida' : '📞 Ligação perdida',
      data: {
        type: 'call-missed',
        chatId,
        de: quemLigouId,
        autor: quemLigou.nome,
        avatar: quemLigou.foto,
        ...(doGrupo ?? {}),
      },
      image: quemLigou.foto,
      mutableContent: true,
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
    const fotoCadastrada = grupo
      ? (await prisma.chat.findUnique({ where: { id: chat.id }, select: { groupAvatarUrl: true } }))?.groupAvatarUrl
      : undefined;
    const fotoDoGrupo = grupo ? await fotoDoGrupoParaAviso(fotoCadastrada, destinatarios[0]) : undefined;
    // Diagnóstico da foto do grupo no aviso (não grava o endereço, que leva a chave temporária).
    if (grupo) {
      console.log(
        `[push] grupo ${chat.id}: foto cadastrada=${!!fotoCadastrada}, endereço montado=${!!fotoDoGrupo}, origem=${
          fotoCadastrada?.startsWith('/uploads/') ? 'local' : fotoCadastrada?.includes('amazonaws.com') ? 's3' : 'outra'
        }, API_PUBLIC_URL=${!!process.env.API_PUBLIC_URL?.trim()}`
      );
    }
    await sendPushToUsers(destinatarios, {
      // Grupo: nome do grupo em cima, quem mandou embaixo e a mensagem por último.
      title: grupo ? chat.groupName?.trim() || 'Grupo' : autor,
      ...(grupo ? { subtitle: autor } : {}),
      body: resumo(mensagem),
      // Além de abrir a conversa, o que a extensão do iPhone usa para mostrar a foto no lugar do ícone.
      data: {
        type: 'chat',
        chatId: chat.id,
        de: mensagem.senderId,
        autor,
        avatar: remetente.foto,
        ...(grupo ? { grupo: chat.groupName?.trim() || 'Grupo', fotoGrupo: fotoDoGrupo } : {}),
      },
      // Grupo: a imagem do aviso é a do grupo (a de quem mandou só entra se o grupo não tiver foto).
      image: grupo ? fotoDoGrupo ?? remetente.foto : remetente.foto,
      mutableContent: true,
      // Botão "Responder" no próprio aviso (registrado no app).
      categoryId: 'chatReply',
      // No navegador, cada pessoa leva a própria autorização para responder.
      replyTokens: await criarTokensDeResposta(destinatarios, chat.id),
    });
  } catch (err) {
    console.warn('[push] falha ao avisar mensagem:', err instanceof Error ? err.message : err);
  }
}
