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
    self.registration.showNotification(data.title || 'Gennesis Conecta', {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/icon-48.png',
      data: { url: data.url || '/ponto' },
    }),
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
