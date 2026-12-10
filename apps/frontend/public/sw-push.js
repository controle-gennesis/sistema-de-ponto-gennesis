/* Avisos do Conecta no navegador (Web Push). Não intercepta requisições nem guarda cache. */

/** Endereço do servidor, informado no registro. Sem ele não há campo de resposta. */
const API = (new URL(self.location.href).searchParams.get('api') || '').replace(/\/$/, '');

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = {};
  }
  event.waitUntil(
    (async () => {
      // A pessoa já está vendo: mensagem com o Chat em uso, ou ligação com o Conecta em uso.
      if (data.chat || data.call) {
        const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const vendo = (c) => c.focused && (data.call || new URL(c.url).pathname.startsWith('/ponto/conversas'));
        if (abertas.some(vendo)) return;
      }
      const podeResponder = Boolean(API && data.replyToken);
      await self.registration.showNotification(data.title || 'Gennesis Conecta', {
        body: data.body || '',
        icon: '/icon-192.png',
        badge: '/icon-48.png',
        data: { url: data.url || '/ponto', call: Boolean(data.call), replyToken: data.replyToken || '' },
        ...(data.tag ? { tag: data.tag, renotify: true } : {}),
        // Navegador sem campo de texto mostra só um botão; o clique abre a conversa.
        ...(podeResponder
          ? { actions: [{ action: 'reply', type: 'text', title: 'Responder', placeholder: 'Escreva sua resposta' }] }
          : {}),
      });
    })(),
  );
});

/** Envia o que foi digitado no aviso. Se falhar, avisa para a pessoa não achar que foi. */
async function responder(texto, dados) {
  try {
    const res = await fetch(`${new URL(API, self.location.origin).href}/chats/reply-from-notification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: dados.replyToken, text: texto }),
    });
    if (res.ok) return;
  } catch (e) {
    // Sem conexão: cai no aviso abaixo.
  }
  await self.registration.showNotification('Sua resposta não foi enviada', {
    body: `Clique para abrir a conversa. Texto: ${texto}`,
    icon: '/icon-192.png',
    data: { url: dados.url },
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const texto = (event.reply || '').trim();
  if (event.action === 'reply' && texto) {
    event.waitUntil(responder(texto, event.notification.data || {}));
    return;
  }
  const url = new URL((event.notification.data && event.notification.data.url) || '/ponto', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const janela = abertas.find((c) => c.url.startsWith(self.location.origin));
      if (janela) {
        await janela.focus();
        // Ligação: só traz para a frente. Recarregar a página derrubaria a chamada.
        if (event.notification.data && event.notification.data.call) return;
        try {
          await janela.navigate(url);
          return;
        } catch (e) {
          // Navegador não deixou reaproveitar a aba: abre outra.
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
