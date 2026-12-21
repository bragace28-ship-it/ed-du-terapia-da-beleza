/* ED & DU — service worker mínimo e seguro (PWA, 15/12/2026).
   Regras duras:
   - NUNCA cacheia /api/ nem qualquer dado do Neon/cliente/financeiro.
   - NUNCA cacheia requisição que não seja GET da mesma origem.
   - Navegação: rede primeiro (app sempre fresco); sem rede, usa a última
     casca guardada e o app mostra o estado real (sem fingir dado).
   - Só ícones/manifest são cache-first (arquivo estático, sem dado).
   - Sem cache da casca e sem rede: página offline honesta. */
'use strict';

/* Versão do cache carimbada pelo build (scripts/build.mjs troca o
   marcador pelo hash do artefato): cada publicação aposenta o cache
   anterior no activate, sem servir casca velha como se fosse nova. */
var CACHE = 'eddu-pwa-__EDDU_CACHE_VERSION__';
var STATIC_ASSETS = [
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(STATIC_ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE; })
          .map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

function offlinePage() {
  var html = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>ED &amp; DU — sem conexão</title></head>' +
    '<body style="margin:0;font-family:Arial,Helvetica,sans-serif;background:#22103d;color:#fff;' +
    'display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:24px">' +
    '<div><h1 style="color:#d4af37">ED &amp; DU</h1>' +
    '<p>Você está sem conexão agora.</p>' +
    '<p style="opacity:.85">Os dados do salão ficam no Neon e só aparecem com internet — ' +
    'nada foi perdido. Reconecte e toque em tentar de novo.</p>' +
    '<button onclick="location.reload()" style="background:#d4af37;border:0;border-radius:12px;' +
    'padding:14px 22px;font-weight:800;font-size:16px">Tentar de novo</button></div></body></html>';
  return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  /* Dado vivo nunca entra em cache. */
  if (url.pathname.indexOf('/api/') === 0) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put('/index.html', copy); });
        }
        return response;
      }).catch(function () {
        return caches.match('/index.html').then(function (cached) {
          return cached || offlinePage();
        });
      })
    );
    return;
  }

  if (STATIC_ASSETS.indexOf(url.pathname) >= 0) {
    event.respondWith(
      caches.match(request).then(function (cached) {
        return cached || fetch(request).then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
          }
          return response;
        });
      })
    );
  }
  /* Qualquer outra coisa: rede normal, sem cache. */
});

/* Alertas do salão (21/12/2026): tocar na notificação abre o app na
   central de alertas. Push com app fechado exige servidor de envio
   (VAPID) fora do plano gratuito atual — o handler de push fica pronto
   e honesto: se um dia houver servidor, ele mostra; hoje quem avisa é
   o app aberto/instalado, e a tela diz esse limite. */
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clients) {
      for (var i = 0; i < clients.length; i++) {
        if ('focus' in clients[i]) return clients[i].focus();
      }
      return self.clients.openWindow('/');
    })
  );
});
self.addEventListener('push', function (event) {
  var payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (e) { payload = {}; }
  var title = payload.title || 'ED & DU — precisa de você';
  event.waitUntil(self.registration.showNotification(title, {
    body: payload.body || 'Abra o app para ver o que depende de você.',
    icon: '/icon-192.png', badge: '/icon-192.png', tag: 'eddu-alertas'
  }));
});
