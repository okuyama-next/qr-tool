// アプリの部品をスマホに保存しておき、電波がなくても開けるようにする。
// 電波があるときは常に最新のファイルを取りに行き（ネットワーク優先）、
// 取れなかったときだけ保存しておいたものを使う。
// ブラウザが一時保存した古いファイル（最大10分）を使わず、毎回サーバーに新しい版があるか確かめる。
// こうしないと、新しい画面と古いデザインが混ざって表示されることがある。
const CACHE_NAME = 'qr-tool-v42';
const FILES = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './vendor/qrcode.js',
  './icons/logo-next.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache =>
    cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))
  ));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const sameOrigin = new URL(event.request.url).origin === self.location.origin;
  // 自分のファイルは、毎回サーバーに確かめてから使う（変わっていなければ中身は送られてこない）
  const req = sameOrigin ? fetch(event.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(event.request);
  event.respondWith(
    req
      .then(res => {
        if (res.ok && sameOrigin) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
