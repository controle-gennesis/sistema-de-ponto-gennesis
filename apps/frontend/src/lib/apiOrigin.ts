import { API_BASE_URL } from '@/lib/apiBaseUrl';
import { addMediaToken } from '@/lib/mediaToken';

/** Origem HTTP do backend sem sufixo `/api` (uploads e arquivos estáticos). */
export function getApiOrigin(): string {
  return API_BASE_URL.replace(/\/api\/?$/, '');
}

/** URL absoluta para caminhos retornados pela API (ex.: `/uploads/...`). */
export function absoluteUploadUrl(relative: string): string {
  if (!relative) return '';
  if (relative.startsWith('http')) return addMediaToken(relative);
  if (relative.startsWith('data:') || relative.startsWith('blob:')) return relative;
  // Placeholders do app mobile (ex.: mobile:assinatura-tecnico) não são arquivos
  if (/^(mobile|app):/i.test(relative.trim())) return '';
  const origin = getApiOrigin();
  return addMediaToken(`${origin}${relative.startsWith('/') ? '' : '/'}${relative}`);
}
