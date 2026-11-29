const CACHE = 'dfc-v3';
const ASSETS = ['flip-clock.html', 'flip-clock-manifest.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(
    ks.filter(k => k !== CACHE).map(k => caches.delete(k))
  )));
  self.clients.claim();
});

// 2026-11-29: 다른 주소(사용량·시세 등 실시간 데이터)는 서비스워커가 손대지 않는다.
// 예전엔 모든 요청을 저장했다가 네트워크가 실패하면 옛 응답을 돌려줘서,
// 사용량이 "10:31 값"처럼 오래된 값에 멈춘 채 연결 끊김도 표시되지 않았다.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(r => {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return r;
      })
      .catch(() => caches.match(e.request))
  );
});
