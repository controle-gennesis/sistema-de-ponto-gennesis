import { API_CONFIG } from '../config/api';
import api from '../services/api';

/**
 * Anexos da Central de Chamados (`/uploads/gestao-os/`) só abrem com login. O <Image> não manda o
 * cabeçalho, então o endereço leva uma chave temporária (?mt=), pedida ao servidor e guardada aqui.
 */
/** Pastas de /uploads que só abrem com login (espelha o servidor). */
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

let mediaToken: { token: string; expiresAt: number } | null = null;
let inflight: Promise<void> | null = null;
const MARGIN_MS = 30 * 60 * 1000;

/** Pede uma chave nova se não houver uma válida. Nunca lança erro. */
export function loadMediaToken(): Promise<void> {
  if (mediaToken && mediaToken.expiresAt - Date.now() > MARGIN_MS) return Promise.resolve();
  if (inflight) return inflight;
  inflight = api
    .post('/api/auth/media-token')
    .then(async (res) => {
      if (!res.ok) return;
      const json = await res.json();
      const data = json?.data as { token?: string; expiresAt?: number } | undefined;
      if (data?.token && typeof data.expiresAt === 'number') {
        mediaToken = { token: data.token, expiresAt: data.expiresAt };
      }
    })
    .catch(() => undefined)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function clearMediaToken(): void {
  mediaToken = null;
}

function withMediaToken(path: string): string {
  if (!PROTECTED_UPLOAD_FOLDERS.some((p) => path.startsWith(p)) || path.includes('mt=')) return path;
  if (!mediaToken || mediaToken.expiresAt <= Date.now()) {
    void loadMediaToken();
    return path;
  }
  return `${path}${path.includes('?') ? '&' : '?'}mt=${encodeURIComponent(mediaToken.token)}`;
}

/** URLs relativas `/uploads/...` → API; absolutas http(s) ficam como estão. */
export function resolveMediaUrl(url: string | null | undefined): string | undefined {
  if (url == null || String(url).trim() === '') return undefined;
  const u = String(url).trim();
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('/')) {
    const origin = API_CONFIG.BASE_URL.replace(/\/$/, '');
    return `${origin}${withMediaToken(u)}`;
  }
  return u;
}
