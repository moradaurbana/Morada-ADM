self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function normalizeHashUrl(rawUrl) {
  const fallback = '/#/alertas';
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/#/')) return trimmed;
  if (trimmed.startsWith('#/')) return `/${trimmed}`;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return `/#${trimmed}`;
  }
  return fallback;
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Morada Urbana — Alerta de Vencimento',
    body: 'Existem vencimentos próximos que requerem atenção.',
    url: '/#/alertas',
    tag: 'morada-urbana-alerta',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      const txt = event.data.text();
      if (txt) payload.body = txt;
    }
  }

  const targetUrl = normalizeHashUrl(payload.url);

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/logo2.png',
      badge: '/logo2.png',
      tag: payload.tag || 'morada-urbana-alerta',
      data: { url: targetUrl },
      requireInteraction: false,
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = normalizeHashUrl(event.notification.data && event.notification.data.url);

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client && typeof client.navigate === 'function') {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
