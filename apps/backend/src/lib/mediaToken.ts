import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from './prisma';

/**
 * Chave temporária para abrir anexos protegidos (imagem/PDF em <img>, <iframe>, nova aba),
 * onde o navegador não manda o cabeçalho de login. Vai no endereço (?mt=...), vale poucas horas
 * e é assinada com outro segredo: não serve como login nas demais rotas da API.
 */
const MEDIA_TOKEN_TTL_SECONDS = 4 * 60 * 60;

/** Pastas de /uploads que só abrem com login (as demais seguem como antes). */
export const PROTECTED_UPLOAD_PREFIXES = [
  '/gestao-os/',
  '/financial-control/',
  '/caixinha-invoices/',
  '/dp-request-files/',
  '/aso/',
  '/empreiteiro-files/',
  '/purchase-orders/',
  '/stock-invoices/',
  '/stock-payment-slips/',
  '/stock-withdrawal-sheets/',
  '/material-delivery-receipts/',
  '/construction-materials/',
  '/orcamento/mapa-cotacao/',
  '/quote-maps/',
  '/material-request-items/',
];

function mediaSecret(): string {
  const base = process.env.JWT_SECRET;
  if (!base) throw new Error('JWT_SECRET não configurado');
  return `${base}:media`;
}

export function signMediaToken(user: { id: string; tokenVersion: number }): { token: string; expiresAt: number } {
  const token = jwt.sign({ id: user.id, tv: user.tokenVersion, purpose: 'media' }, mediaSecret(), {
    expiresIn: MEDIA_TOKEN_TTL_SECONDS,
  });
  return { token, expiresAt: Date.now() + MEDIA_TOKEN_TTL_SECONDS * 1000 };
}

type Claims = { id?: string; tv?: number };

// Evita uma consulta ao banco por imagem quando uma tela carrega várias de uma vez.
const userCache = new Map<string, { ok: boolean; tv: number; until: number }>();
const USER_CACHE_MS = 30_000;

async function isUserSessionValid(claims: Claims): Promise<boolean> {
  if (!claims.id) return false;
  const now = Date.now();
  let entry = userCache.get(claims.id);
  if (!entry || entry.until < now) {
    const user = await prisma.user.findUnique({
      where: { id: claims.id },
      select: { isActive: true, tokenVersion: true },
    });
    entry = { ok: !!user?.isActive, tv: user?.tokenVersion ?? -1, until: now + USER_CACHE_MS };
    userCache.set(claims.id, entry);
    if (userCache.size > 2000) userCache.clear();
  }
  return entry.ok && (claims.tv ?? 0) === entry.tv;
}

function readClaims(req: Request): Claims | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  const mt = typeof req.query.mt === 'string' ? req.query.mt : '';
  if (mt) {
    try {
      return jwt.verify(mt, mediaSecret()) as Claims;
    } catch {
      return null;
    }
  }
  const bearer = req.header('Authorization')?.replace('Bearer ', '');
  if (bearer && bearer.split('.').length === 3) {
    try {
      return jwt.verify(bearer, secret) as Claims;
    } catch {
      return null;
    }
  }
  return null;
}

/** Bloqueia o acesso sem login às pastas protegidas de /uploads. */
export async function requireUploadAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.method === 'OPTIONS') return next();
  const path = req.path.startsWith('/') ? req.path : `/${req.path}`;
  if (!PROTECTED_UPLOAD_PREFIXES.some((p) => path.startsWith(p))) return next();
  try {
    const claims = readClaims(req);
    if (claims && (await isUserSessionValid(claims))) return next();
  } catch (err) {
    return next(err);
  }
  res.status(401).json({ success: false, error: 'Acesso negado. Entre no sistema para abrir este arquivo.' });
}
