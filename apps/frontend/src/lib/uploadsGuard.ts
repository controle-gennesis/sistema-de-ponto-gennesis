import { addMediaToken, ensureMediaToken } from './mediaToken';

/**
 * Rede de segurança dos anexos protegidos: qualquer imagem, PDF, vídeo, áudio ou link da própria API
 * (`.../uploads/...`) que uma tela monte por conta própria, sem passar pelos ajudantes centrais,
 * recebe aqui a chave temporária. Também cobre `window.open`.
 * Só mexe em endereços da própria API; endereços de outros sites nunca recebem a chave.
 */
const TARGETS: Record<string, string[]> = {
  IMG: ['src'],
  VIDEO: ['src', 'poster'],
  AUDIO: ['src'],
  SOURCE: ['src'],
  IFRAME: ['src'],
  EMBED: ['src'],
  OBJECT: ['data'],
  A: ['href'],
};
const ALL_ATTRS = ['src', 'href', 'data', 'poster'];
const SELECTOR = Object.keys(TARGETS).join(',').toLowerCase();

function needsFix(value: string | null): value is string {
  return !!value && value.startsWith('http') && value.includes('/uploads/') && !value.includes('mt=');
}

function fixElement(el: Element): void {
  const attrs = TARGETS[el.tagName];
  if (!attrs) return;
  for (const attr of attrs) {
    const value = el.getAttribute(attr);
    if (!needsFix(value)) continue;
    const next = addMediaToken(value);
    if (next !== value) el.setAttribute(attr, next);
  }
}

function fixTree(root: ParentNode | Element): void {
  if (root instanceof Element) fixElement(root);
  root.querySelectorAll?.(SELECTOR).forEach(fixElement);
}

let installed = false;

export function installUploadsGuard(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  installed = true;

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'attributes' && m.target instanceof Element) fixElement(m.target);
      else m.addedNodes.forEach((n) => n instanceof Element && fixTree(n));
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ALL_ATTRS,
  });

  const originalOpen = window.open.bind(window);
  window.open = ((url?: string | URL, ...rest: unknown[]) =>
    (originalOpen as (...a: unknown[]) => Window | null)(
      typeof url === 'string' ? addMediaToken(url) : url,
      ...rest,
    )) as typeof window.open;

  // Se a chave chegar depois de a tela já ter sido desenhada, revisa tudo que ficou sem ela.
  void ensureMediaToken().then(() => fixTree(document));
  fixTree(document);
}
