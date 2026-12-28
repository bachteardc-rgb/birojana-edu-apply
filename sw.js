/* 비로자나 교육신청앱 서비스 워커 — v20261228e
   · 목적: PWA 홈 화면 설치 요건 충족(최소) — 자동 설치 배너·팝업 없음
   · 원칙: 네트워크 우선(network-first) — 온라인일 때는 항상 서버 응답을 그대로 쓴다
   · Supabase API·외부 CDN(폰트·라이브러리) 요청은 가로채지 않는다 (오래된 캐시 방해 금지)
*/
var CACHE = 'birojana-edu-v20261228e';

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; /* 다른 출처(Supabase·CDN 등)는 그대로 통과 */
  if (/^\/(rest|functions|api)\//.test(url.pathname)) return;

  /* 네트워크 우선: 성공하면 응답 그대로 + 캐시에 최신본만 덮어쓰기, 실패(오프라인) 시에만 캐시 사용 */
  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () { /* 무시 */ });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        return new Response('오프라인 상태입니다. 인터넷에 연결한 뒤 다시 열어 주세요.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      });
    })
  );
});
