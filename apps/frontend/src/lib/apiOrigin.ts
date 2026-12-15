import { API_BASE_URL } from '@/lib/apiBaseUrl';
import { getMediaToken, isProtectedUploadPath } from '@/lib/mediaToken';

/** Origem HTTP do backend sem sufixo `/api` (uploads e arquivos estáticos). */
export function getApiOrigin(): string {
  return API_BASE_URL.replace(/\/api\/?$/, '');
}

/** URL absoluta para caminhos retornados pela API (ex.: `/uploads/...`). */
export function absoluteUploadUrl(relative: string): string {
  if (!relative) return '';
  if (relative.startsWith('http') || relative.startsWith('data:') || relative.startsWith('blob:')) return relative;
  // Placeholders do app mobile (ex.: mobile:assinatura-tecnico) não são arquivos
  if (/^(mobile|app):/i.test(relative.trim())) return '';
  const origin = getApiOrigin();
  let path = `${relative.startsWith('/') ? '' : '/'}${relative}`;
  // Anexos de pastas protegidas só abrem com login: leva a chave temporária no endereço.
  if (isProtectedUploadPath(path) && !path.includes('mt=')) {
    const mt = getMediaToken();
    if (mt) path += `${path.includes('?') ? '&' : '?'}mt=${encodeURIComponent(mt)}`;
  }
  return `${origin}${path}`;
}
