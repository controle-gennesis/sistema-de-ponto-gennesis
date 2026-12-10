/**
 * Foto de fundo do chat. Fica no IndexedDB porque o localStorage tem pouco espaço
 * (cerca de 5 MB, dividido com o resto do sistema).
 */
const BANCO = 'chat-fundo';
const LOJA = 'imagens';

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const pedido = indexedDB.open(BANCO, 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore(LOJA);
    pedido.onsuccess = () => resolve(pedido.result);
    pedido.onerror = () => reject(pedido.error);
  });
}

async function executar(modo: IDBTransactionMode, acao: (loja: IDBObjectStore) => IDBRequest): Promise<unknown> {
  const banco = await abrir();
  try {
    return await new Promise<unknown>((resolve, reject) => {
      const transacao = banco.transaction(LOJA, modo);
      const pedido = acao(transacao.objectStore(LOJA));
      transacao.oncomplete = () => resolve(pedido.result);
      transacao.onerror = () => reject(transacao.error);
      transacao.onabort = () => reject(transacao.error);
    });
  } finally {
    banco.close();
  }
}

/** Todas as fotos da pessoa (a geral e as de cada conversa), pela chave de cada uma. */
export async function lerImagensFundo(userId: string): Promise<Record<string, string>> {
  const chaves = (await executar('readonly', (loja) => loja.getAllKeys())) as IDBValidKey[];
  const imagens: Record<string, string> = {};
  for (const chave of chaves) {
    if (typeof chave !== 'string' || (chave !== userId && !chave.startsWith(`${userId}:`))) continue;
    const valor = await executar('readonly', (loja) => loja.get(chave));
    if (typeof valor === 'string') imagens[chave] = valor;
  }
  return imagens;
}

export async function gravarImagemFundo(userId: string, imagem: string | null): Promise<void> {
  await executar('readwrite', (loja) => (imagem ? loja.put(imagem, userId) : loja.delete(userId)));
}
