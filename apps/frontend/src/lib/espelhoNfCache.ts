/** Cópia dos espelhos guardada no navegador. Os dados de verdade ficam no servidor. */
export const SAVED_MIRRORS_STORAGE_KEY = 'espelho-nf-saved-mirrors';

/**
 * Grava no navegador sem nunca derrubar a página. Com o armazenamento cheio, solta a cópia dos
 * espelhos (a maior, e que volta do servidor) e tenta de novo; se ainda não couber, segue sem gravar.
 */
export function guardarNoNavegador(chave: string, valor: unknown): void {
  const texto = JSON.stringify(valor);
  try {
    localStorage.setItem(chave, texto);
  } catch {
    try {
      localStorage.removeItem(SAVED_MIRRORS_STORAGE_KEY);
      localStorage.setItem(chave, texto);
    } catch {
      /* armazenamento cheio ou indisponível */
    }
  }
}
