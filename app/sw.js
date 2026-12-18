const CACHE = 'srs-v5-20261217';
const ASSETS = ['./','./index.html','./style.css','./app.js','./model-data.js','./sample-data.js','./scale-engine.js','./cross-section.js','./intraday-base.js','./manifest.json','./icon.svg'];
self.addEventListener('install', e=>{ e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())); });
self.addEventListener('activate', e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener('fetch', e=>{
  if(e.request.method!=='GET' || new URL(e.request.url).origin!==location.origin) return;
  e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));
});
