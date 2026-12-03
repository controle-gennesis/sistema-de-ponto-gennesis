import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from './prisma';

/**
 * Autorização curta que vai dentro do aviso do Chat: só permite responder AQUELA conversa,
 * em nome de quem recebeu o aviso.
 *
 * A chave é derivada do JWT_SECRET (e não é ele), para este token nunca valer como login.
 */
const VALIDADE = '6h';

function chave(): Buffer | null {
  const segredo = process.env.JWT_SECRET;
  return segredo ? crypto.createHmac('sha256', segredo).update('chat-reply').digest() : null;
}

/** Um token por destinatário. Se a pessoa sair da conta, os avisos antigos deixam de responder. */
export async function criarTokensDeResposta(userIds: string[], chatId: string): Promise<Map<string, string>> {
  const segredo = chave();
  const tokens = new Map<string, string>();
  if (!segredo || !userIds.length) return tokens;
  const usuarios = await prisma.user.findMany({
    where: { id: { in: userIds }, isActive: true },
    select: { id: true, tokenVersion: true },
  });
  for (const u of usuarios) {
    tokens.set(u.id, jwt.sign({ uid: u.id, chat: chatId, tv: u.tokenVersion }, segredo, { expiresIn: VALIDADE }));
  }
  return tokens;
}

/** Quem pode responder e em qual conversa; null = token inválido, vencido ou revogado. */
export async function lerTokenDeResposta(token: string): Promise<{ userId: string; chatId: string } | null> {
  const segredo = chave();
  if (!segredo) return null;
  try {
    const dados = jwt.verify(token, segredo, { algorithms: ['HS256'] }) as {
      uid?: string;
      chat?: string;
      tv?: number;
    };
    if (!dados.uid || !dados.chat) return null;
    const usuario = await prisma.user.findUnique({
      where: { id: dados.uid },
      select: { isActive: true, tokenVersion: true },
    });
    if (!usuario?.isActive || usuario.tokenVersion !== (dados.tv ?? 0)) return null;
    return { userId: dados.uid, chatId: dados.chat };
  } catch {
    return null;
  }
}
