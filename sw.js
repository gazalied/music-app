const key='local-music-v7';
const files=['./','./index.html','./style.css?v=0.7','./app.mjs?v=0.7','./tags.mjs?v=0.7','./online.mjs?v=0.7','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./fonts/selawk.ttf','./fonts/selawkl.ttf','./fonts/selawkb.ttf'];
self.addEventListener('install',event=>event.waitUntil(caches.open(key).then(cache=>cache.addAll(files.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('local-music-')&&k!==key).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
 event.respondWith(caches.open(key).then(async cache=>{
   if(request.mode==='navigate'){try{return await fetch(request,{cache:'no-store'});}catch{return await cache.match('./index.html');}}
   return await cache.match(request)||await fetch(request);
 }));
});
