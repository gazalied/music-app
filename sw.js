const key='local-music-v1-1-r10';
const files=['./','./index.html','./style.css?v=1.1-r10','./app.mjs?v=1.1-r10','./tags.mjs?v=1.1-r10','./tag-write.mjs?v=1.1-r10','./timed-lyrics.mjs?v=1.1-r10','./ttml-lyrics.mjs?v=1.1-r10','./lyric-timeline.mjs?v=1.1-r10','./lyric-prompt.mjs?v=1.1-r10','./manifest.webmanifest?v=1.1','./icon.svg?v=1.1','./icon-192.png?v=1.1','./icon-512.png?v=1.1','./fonts/selawk.ttf','./fonts/selawkl.ttf','./fonts/selawkb.ttf'];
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
