import api from './api';

/**
 * Chave temporária (poucas horas) para abrir anexos protegidos da Central de Chamados em <img>,
 * <iframe> e nova aba, onde o navegador não manda o login. Fica em cache na aba;
 * quem monta o endereço do arquivo lê a chave de forma síncrona (`getMediaToken`).
 */
const KEY = 'gos_media_token';
const MARGIN_MS = 30 * 60 * 1000;

/** Pastas de /uploads que só abrem com login (espelha PROTECTED_UPLOAD_PREFIXES do servidor). */
const PROTECTED_UPLOAD_FOLDERS = [
  '/uploads/gestao-os/',
  '/uploads/financial-control/',
  '/uploads/caixinha-invoices/',
  '/uploads/dp-request-files/',
  '/uploads/aso/',
  '/uploads/empreiteiro-files/',
  '/uploads/purchase-orders/',
  '/uploads/stock-invoices/',
  '/uploads/stock-payment-slips/',
  '/uploads/stock-withdrawal-sheets/',
  '/uploads/material-delivery-receipts/',
  '/uploads/construction-materials/',
  '/uploads/orcamento/mapa-cotacao/',
  '/uploads/quote-maps/',
  '/uploads/material-request-items/',
];

export function isProtectedUploadPath(path: string): boolean {
  return PROTECTED_UPLOAD_FOLDERS.some((p) => path.startsWith(p));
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
