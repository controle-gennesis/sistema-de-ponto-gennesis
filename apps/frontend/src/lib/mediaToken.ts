import api from './api';
import { API_BASE_URL } from './apiBaseUrl';

/**
 * Chave temporária (poucas horas) para abrir anexos protegidos da Central de Chamados em <img>,
 * <iframe> e nova aba, onde o navegador não manda o login. Fica em cache na aba;
 * quem monta o endereço do arquivo lê a chave de forma síncrona (`getMediaToken`).
 */
const KEY = 'gos_media_token';
const MARGIN_MS = 30 * 60 * 1000;

/** Pastas de /uploads que seguem públicas (espelha PUBLIC_UPLOAD_PREFIXES do servidor). */
const PUBLIC_UPLOAD_FOLDERS = ['/uploads/ponto/', '/uploads/vehicle-reservations/'];

/** Todo /uploads exige login, exceto as pastas públicas. */
export function isProtectedUploadPath(path: string): boolean {
  return path.startsWith('/uploads/') && !PUBLIC_UPLOAD_FOLDERS.some((p) => path.startsWith(p));
}

function apiOriginOnly(): string {
  try {
    return new URL(API_BASE_URL).origin;
  } catch {
    return '';
  }
}

/**
 * Acrescenta a chave temporária a um endereço de anexo protegido. Aceita caminho relativo (/uploads/...)
 * ou endereço completo da própria API; endereços de outros sites nunca recebem a chave.
 */
export function addMediaToken(url: string): string {
  if (!url || url.includes('mt=')) return url;
  let path = url;
  let prefix = '';
  if (/^https?:\/\//i.test(url)) {
    try {
      const u = new URL(url);
      if (u.origin !== apiOriginOnly()) return url;
      prefix = u.origin;
      path = u.pathname + u.search + u.hash;
    } catch {
      return url;
    }
  }
  const pure = path.split(/[?#]/)[0];
  if (!isProtectedUploadPath(pure)) return url;
  const mt = getMediaToken();
  if (!mt) return url;
  const hash = path.includes('#') ? path.slice(path.indexOf('#')) : '';
  const noHash = hash ? path.slice(0, path.indexOf('#')) : path;
  return `${prefix}${noHash}${noHash.includes('?') ? '&' : '?'}mt=${encodeURIComponent(mt)}${hash}`;
}

type Cached = { token: string; expiresAt: number };

function readCache(): Cached | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Cached;
    return parsed?.token && typeof parsed.expiresAt === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

let inflight: Promise<void> | null = null;

export function clearMediaToken(): void {
  if (typeof window !== 'undefined') sessionStorage.removeItem(KEY);
}

/** Pede uma chave nova quando não há uma válida. Nunca lança erro. */
export function ensureMediaToken(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const cached = readCache();
  if (cached && cached.expiresAt - Date.now() > MARGIN_MS) return Promise.resolve();
  if (!(localStorage.getItem('token') || sessionStorage.getItem('token'))) return Promise.resolve();
  if (inflight) return inflight;
  inflight = api
    .post('/auth/media-token')
    .then((res) => {
      const data = res.data?.data as Cached | undefined;
      if (data?.token) sessionStorage.setItem(KEY, JSON.stringify(data));
    })
    .catch(() => undefined)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Chave válida em cache (ou null). Se faltar ou estiver perto de vencer, já pede outra. */
export function getMediaToken(): string | null {
  const cached = readCache();
  if (!cached || cached.expiresAt - Date.now() <= MARGIN_MS) void ensureMediaToken();
  return cached && cached.expiresAt > Date.now() ? cached.token : null;
}
