import { createHash, randomBytes } from 'crypto';
import type { Response, NextFunction } from 'express';
import type { Request } from 'express';
import { prisma } from './prisma';
import { createError } from '../middleware/errorHandler';
import { resolveGestaoOsAccessAllowPersonal, type GestaoOsAccessContext } from './gestaoOsAccess';
import { loadUserAgent } from './gestaoOsAgents';

/**
 * Tokens da API de dados para BI (POC E2, req 45). O token completo só aparece uma vez, na criação;
 * no banco fica apenas o hash. Vale como o usuário indicado (abrangência e permissões dele), só para leitura.
 */

export const BI_TOKEN_PREFIX = 'gbi_';
export const hashBiToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function generateBiToken() {
  const token = `${BI_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  return { token, hash: hashBiToken(token), prefix: token.slice(0, 12) };
}

export type BiRequest = Request & { biAccess?: GestaoOsAccessContext; biTokenId?: string };

/** Limite simples por token: 120 pedidos por minuto. */
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 120;
const hits = new Map<string, { start: number; n: number }>();
function tooMany(tokenId: string) {
  const now = Date.now();
  const cur = hits.get(tokenId);
  if (!cur || now - cur.start > WINDOW_MS) {
    hits.set(tokenId, { start: now, n: 1 });
    return false;
  }
  cur.n += 1;
  return cur.n > MAX_PER_WINDOW;
}

export async function authenticateBiToken(req: BiRequest, res: Response, next: NextFunction) {
  try {
    const header = req.header('Authorization') || '';
    const raw = (header.startsWith('Bearer ') ? header.slice(7) : req.header('X-API-Key') || '').trim();
    if (!raw || !raw.startsWith(BI_TOKEN_PREFIX)) throw createError('Token de acesso necessário', 401);
    const row = await prisma.gestaoOsBiToken.findUnique({ where: { tokenHash: hashBiToken(raw) } });
    if (!row || row.revokedAt) throw createError('Token inválido ou revogado', 401);
    if (row.expiresAt && row.expiresAt.getTime() < Date.now()) throw createError('Token expirado', 401);
    const user = await prisma.user.findUnique({
      where: { id: row.userId },
      select: { id: true, isActive: true, employee: { select: { position: true } } }
    });
    if (!user || !user.isActive) throw createError('O usuário deste token está inativo', 401);
    if (tooMany(row.id)) {
      res.setHeader('Retry-After', '60');
      throw createError('Limite de pedidos por minuto atingido. Tente novamente em instantes.', 429);
    }
    req.biAccess = await resolveGestaoOsAccessAllowPersonal({
      userId: user.id,
      isAdmin: (user.employee?.position || '').toLowerCase() === 'administrador'
    });
    req.biTokenId = row.id;
    // Registro de uso (não bloqueia a resposta).
    void prisma.gestaoOsBiToken
      .update({ where: { id: row.id }, data: { lastUsedAt: new Date(), requestCount: { increment: 1 } } })
      .catch(() => undefined);
    next();
  } catch (error) {
    next(error);
  }
}

/** O usuário do token não pode ser login de credenciada (a credenciada só enxerga o próprio portal). */
export async function assertTokenUserAllowed(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, isActive: true } });
  if (!user || !user.isActive) throw createError('Usuário não encontrado ou inativo', 400);
  const agent = await loadUserAgent(userId);
  if (agent?.agentType === 'CREDENCIADA') throw createError('Login de credenciada não pode ser usado em token de BI', 400);
}
