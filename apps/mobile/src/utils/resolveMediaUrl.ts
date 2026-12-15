import { API_CONFIG } from '../config/api';
import api from '../services/api';

/**
 * Todo /uploads exige login (exceto as pastas públicas abaixo). O <Image> não manda o cabeçalho, então o
 * endereço leva uma chave temporária (?mt=), pedida ao servidor e guardada aqui.
 */
const PUBLIC_UPLOAD_FOLDERS = ['/uploads/ponto/', '/uploads/vehicle-reservations/'];

function isProtectedUploadPath(path: string): boolean {
  return path.startsWith('/uploads/') && !PUBLIC_UPLOAD_FOLDERS.some((p) => path.startsWith(p));
}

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

/** Acrescenta a chave a um endereço de anexo protegido da própria API; outros endereços ficam como estão. */
function withMediaToken(url: string): string {
  if (url.includes('mt=')) return url;
  const origin = API_CONFIG.BASE_URL.replace(/\/$/, '');
  let path = url;
  let prefix = '';
  if (/^https?:\/\//i.test(url)) {
    if (!url.startsWith(origin + '/')) return url;
    prefix = origin;
    path = url.slice(origin.length);
  }
  if (!isProtectedUploadPath(path.split(/[?#]/)[0])) return url;
  if (!mediaToken || mediaToken.expiresAt <= Date.now()) {
    void loadMediaToken();
    return url;
  }
  return `${prefix}${path}${path.includes('?') ? '&' : '?'}mt=${encodeURIComponent(mediaToken.token)}`;
}

/** URLs relativas `/uploads/...` → API; absolutas http(s) ficam como estão (com a chave, se forem da API). */
export function resolveMediaUrl(url: string | null | undefined): string | undefined {
  if (url == null || String(url).trim() === '') return undefined;
  const u = String(url).trim();
  if (/^https?:\/\//i.test(u)) return withMediaToken(u);
  if (u.startsWith('/')) {
    const origin = API_CONFIG.BASE_URL.replace(/\/$/, '');
    return withMediaToken(`${origin}${u}`);
  }
  return u;
}
