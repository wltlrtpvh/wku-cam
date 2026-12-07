/* 원광대 캠퍼스 도우미: 인터넷이 약하거나 끊겨도 한 번 연 화면이 열리게 한다.
   - 페이지: 먼저 인터넷에서 받고(최신 내용), 3초 안에 안 오거나 끊기면 저장해 둔 것을 쓴다.
   - 건물·길 자료, 아이콘: 저장해 둔 것을 바로 쓰고 뒤에서 새로 받아 둔다.
   - 지도 프로그램·글꼴(버전이 고정된 파일): 저장해 둔 것을 쓴다.
   - 배경 지도 그림(OpenStreetMap)과 피드백 전송은 건드리지 않는다(지도 그림을 미리 모아 두는 것은 OSM 이용 규칙상 하지 않는다).
   파일 목록이나 방식을 바꾸면 VERSION을 올린다. */
const VERSION = 'v5';
const CACHE = 'wku-cam-' + VERSION;
const SHELL = self.registration.scope; // 이 일꾼을 등록한 페이지(본 주소면 ./, 시험판이면 그 페이지)
const PRECACHE = [
  SHELL,
  'campus-osm.geojson',
  'campus-walk.json?v=2',
  'campus-rooms.json?v=1', // 강의실 층별 안내도
  'favicon-4.png',
  'icon-4-192.png',
  'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css',
  'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js',
];
const FIXED_HOSTS = ['cdn.jsdelivr.net', 'unpkg.com']; // 주소에 버전이 들어 있어 내용이 바뀌지 않는 곳
const PAGE_WAIT_MS = 3000;

self.addEventListener('install', (e)=>{
  e.waitUntil((async ()=>{
    const cache = await caches.open(CACHE);
    // 하나가 실패해도 나머지는 저장한다(다음 방문 때 다시 받는다)
    await Promise.all(PRECACHE.map(async (url)=>{
      try{
        const req = new Request(new URL(url, self.registration.scope), {mode:'cors', credentials:'omit'});
        const res = await fetch(req);
        if(res.ok) await cache.put(stripSearch(req.url, url), res);
      }catch(err){}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e)=>{
  e.waitUntil((async ()=>{
    for(const key of await caches.keys()) if(key.startsWith('wku-cam-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e)=>{
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(req.mode === 'navigate'){ e.respondWith(page(e)); return; }
  if(url.origin === self.location.origin){ e.respondWith(fresh(e)); return; }
  if(FIXED_HOSTS.includes(url.hostname)){ e.respondWith(fixed(req)); return; }
  // 그 밖(배경 지도 그림, 피드백 등)은 브라우저에 맡긴다
});

/* 자료 파일은 ?v=2처럼 버전이 붙어 있으면 그대로, 페이지는 주소 뒤의 ?를 떼고 저장한다 */
function stripSearch(full, original){
  if(original && /\?v=/.test(original)) return full;
  const u = new URL(full); u.search = ''; u.hash = ''; return u.href;
}

async function page(e){
  const cache = await caches.open(CACHE);
  const key = stripSearch(e.request.url);
  const network = fetch(e.request).then(async (res)=>{
    if(res.ok) await cache.put(key, res.clone());
    return res;
  });
  e.waitUntil(network.catch(()=>{}));
  const timeout = new Promise((resolve)=> setTimeout(resolve, PAGE_WAIT_MS));
  try{
    const res = await Promise.race([network, timeout]);
    if(res) return res;
  }catch(err){}
  const saved = await cache.match(key) || await cache.match(SHELL);
  return saved || network; // 저장된 것이 없으면 인터넷을 끝까지 기다린다
}

async function fresh(e){
  const cache = await caches.open(CACHE);
  const key = stripSearch(e.request.url, e.request.url);
  const saved = await cache.match(key);
  const network = fetch(e.request).then(async (res)=>{
    if(res.ok) await cache.put(key, res.clone());
    return res;
  });
  if(saved){ e.waitUntil(network.catch(()=>{})); return saved; }
  return network;
}

async function fixed(req){
  const cache = await caches.open(CACHE);
  const saved = await cache.match(req.url);
  if(saved) return saved;
  const res = await fetch(req);
  if(res.ok && res.type !== 'opaque') await cache.put(req.url, res.clone());
  return res;
}
