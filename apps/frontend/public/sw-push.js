/* Avisos do Conecta no navegador (Web Push). Não intercepta requisições nem guarda cache. */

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
      await self.registration.showNotification(data.title || 'Gennesis Conecta', {
        body: data.body || '',
        icon: '/icon-192.png',
        badge: '/icon-48.png',
        data: { url: data.url || '/ponto', call: Boolean(data.call) },
        ...(data.tag ? { tag: data.tag, renotify: true } : {}),
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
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
