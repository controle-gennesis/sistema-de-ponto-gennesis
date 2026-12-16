import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from './prisma';
import {
  canOpenGestaoOsFile,
  GESTAO_OS_FILE_PREFIX,
  normalizeGestaoOsFileUrl,
  RESTRICTED_FILE_MESSAGE
} from './gestaoOsFileAccess';

/**
 * Chave temporária para abrir anexos protegidos (imagem/PDF em <img>, <iframe>, nova aba),
 * onde o navegador não manda o cabeçalho de login. Vai no endereço (?mt=...), vale poucas horas
 * e é assinada com outro segredo: não serve como login nas demais rotas da API.
 */
const MEDIA_TOKEN_TTL_SECONDS = 4 * 60 * 60;

/**
 * Todo /uploads exige login, exceto estas pastas. São fotos de ponto e de reserva de veículo, que em produção
 * ficam no armazenamento externo (S3) e aqui só existem como alternativa local de desenvolvimento.
 */
export const PUBLIC_UPLOAD_PREFIXES = ['/ponto/', '/vehicle-reservations/'];

function isPublicUploadPath(path: string): boolean {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return false;
  }
  if (decoded.includes('..') || decoded.includes('\\')) return false;
  return PUBLIC_UPLOAD_PREFIXES.some((p) => decoded.startsWith(p));
}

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

/** Bloqueia o acesso sem login a /uploads (salvo as pastas públicas acima). */
export async function requireUploadAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.method === 'OPTIONS') return next();
  const path = req.path.startsWith('/') ? req.path : `/${req.path}`;
  if (isPublicUploadPath(path)) return next();
  try {
    const claims = readClaims(req);
    if (claims && (await isUserSessionValid(claims))) {
      // Arquivo restrito (nível de acesso por arquivo, req 32): só abre quem foi liberado.
      if (claims.id && `/uploads${path}`.startsWith(GESTAO_OS_FILE_PREFIX)) {
        const fileUrl = normalizeGestaoOsFileUrl(`/uploads${path}`);
        if (fileUrl && !(await canOpenGestaoOsFile(claims.id, fileUrl))) {
          res.status(403).json({ success: false, error: RESTRICTED_FILE_MESSAGE });
          return;
        }
      }
      return next();
    }
  } catch (err) {
    return next(err);
  }
  res.status(401).json({ success: false, error: 'Acesso negado. Entre no sistema para abrir este arquivo.' });
}
