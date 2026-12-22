import {readTags} from './tags.mjs?v=0.7';
import {findCover,findLyrics,parseLRC} from './online.mjs?v=0.7';
const $=id=>document.getElementById(id), audio=$('audio'), selection={view:'albums',detail:null,query:'',sort:'title'}, sort=new Intl.Collator(undefined,{numeric:false,sensitivity:'base'});
let linkedFolders=[],folderSyncBusy=false,metadataBusy=false,lastSync=0;
let songs=[],queue=[],current=null,repeat=0,shuffle=false, db, epoch=0, playbackUrl=null,artUrls=[],history=[],stateTimer,restoring=false,importing=false;
const media='mediaSession' in navigator?navigator.mediaSession:null;
const supported=/\.(mp3|mp2|wav|wave|m4a|aac|flac|oga|ogg|opus|webm|mp4|aif|aiff|wma|mka|alac|amr|caf|au|3gp|mid|midi)$/i;
const create=(tag,label,cls)=>{const e=document.createElement(tag);if(label!=null)e.textContent=label;if(cls)e.className=cls;return e};
function button(text,handler,cls){const b=create('button',text,cls);b.type='button';b.onclick=handler;return b}
function openDB(){return new Promise((resolve,reject)=>{const x=indexedDB.open('local-music-store',2);x.onupgradeneeded=()=>{if(!x.result.objectStoreNames.contains('songs'))x.result.createObjectStore('songs',{keyPath:'id'});if(!x.result.objectStoreNames.contains('settings'))x.result.createObjectStore('settings');if(!x.result.objectStoreNames.contains('listening'))x.result.createObjectStore('listening',{keyPath:'id'})};x.onsuccess=()=>{x.result.onversionchange=()=>x.result.close();resolve(x.result)};x.onblocked=()=>notice('Close other Music tabs and reload to update the library.');x.onerror=()=>reject(x.error);});}
function op(store,method,args=[],write=false){return new Promise((resolve,reject)=>{const t=db.transaction(store,write?'readwrite':'readonly'),r=t.objectStore(store)[method](...args);t.oncomplete=()=>resolve(r.result);t.onabort=()=>reject(t.error||r.error);t.onerror=()=>reject(t.error||r.error);});}
const config=()=>({current,queue,repeat,shuffle,time:Number.isFinite(audio.currentTime)?audio.currentTime:0});
function save(){if(!db||restoring)return;clearTimeout(stateTimer);stateTimer=setTimeout(()=>op('settings','put',[config(),'player'],true).catch(()=>{}),125)}
function notice(s){$('notice').textContent=s}
function coverFor(song){return song?.cover||(song?.album!=='Unknown album'?songs.find(s=>s.artist===song?.artist&&s.album===song?.album&&s.cover)?.cover:null);}
function art(song,cls){const cover=coverFor(song),el=create('div',cover?'':'♫',cls);if(cover){const img=create('img');img.alt='';const url=URL.createObjectURL(cover);artUrls.push(url);img.src=url;img.loading='lazy';el.append(img);}return el;}
function clearArt(){for(const u of artUrls)URL.revokeObjectURL(u);artUrls=[]}
const byId=id=>songs.find(s=>s.id===id);
const label=s=>s?[s.artist,s.album].filter(Boolean).join(' · '):'Choose a song';
function albums(s){return JSON.stringify([s.album,s.artist]);}
function sortSongs(list){
 const k=selection.sort;return [...list].sort((a,b)=>k==='recent'?b.added-a.added:k==='artist'?sort.compare(a.artist,b.artist)||sort.compare(a.title,b.title):k==='album'?sort.compare(a.album,b.album)||a.track-b.track||sort.compare(a.title,b.title):sort.compare(a.title,b.title));
}
const tagKey=x=>String(x||'').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ').trim();
function libraryGroups(){
 const ids=new Set(songs.map(s=>s.id)),m=new Map();
 for(const s of songs){
  if(s.duplicateOf&&ids.has(s.duplicateOf))continue; // verified byte-identical copy remains in storage
  const known=!!s.title&&!!s.artist&&!!s.album&&s.artist!=='Unknown artist'&&s.album!=='Unknown album';
  const key=known?JSON.stringify(['recording',tagKey(s.title),tagKey(s.artist),tagKey(s.album)]):JSON.stringify(['file',s.id]);
  if(!m.has(key))m.set(key,[]);m.get(key).push(s);
 }
 const representatives=[],versions=new Map();
 for(const group of m.values()){
  // Prefer currently playing variant, then a playable offline copy, then richer metadata.
  const selected=group.find(s=>s.id===current)||group.find(s=>s.audio&&s.cover)||group.find(s=>s.audio)||group.find(s=>s.cover)||group[0];
  representatives.push(selected);versions.set(selected.id,group);
 }
 return {representatives,versions};
}
const versionsDialog=$('versionsDialog');
$('versionsClose').onclick=()=>versionsDialog.close();
function openVersions(song,group,list){
 const box=$('versionChoices');box.replaceChildren();$('versionsHeading').textContent=song.title;
 for(const variant of group){
  const b=button(null,()=>{
    if(selection.view!=='queue'){queue=list.map(x=>x.id===song.id?variant.id:x.id);history=[];}
    versionsDialog.close();void play(variant.id);
  },'version-option');
  b.append(create('b',variant.name),create('small',(variant.audio?'Imported copy':'Linked folder')+(variant.id===current?' · current':'')));
  box.append(b);
 }
 versionsDialog.showModal();
}
function patterns(list,kind){const m=new Map();for(const s of list){const key=kind==='albums'?albums(s):s.artist; if(!m.has(key))m.set(key,[]);m.get(key).push(s);}return [...m];}
function shuffleList(list){let q=[...list];for(let i=q.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[q[i],q[j]]=[q[j],q[i]];}return q}
let listLimit=80,listKey='',listObserver=null;
function pageMore(box,total){
 if(total<=listLimit)return;
 const load=()=>{listObserver?.disconnect();listObserver=null;const y=window.scrollY;listLimit+=80;render();window.scrollTo(0,y);};
 const more=button('Showing '+listLimit+' of '+total+' · load more',load,'list-more');box.append(more);
 if('IntersectionObserver'in window){listObserver=new IntersectionObserver(entries=>{if(entries[0]?.isIntersecting)load();},{rootMargin:'170px'});listObserver.observe(more);}
}
function render(){
 listObserver?.disconnect();listObserver=null;
 const key=JSON.stringify([selection.view,selection.detail?.key,selection.query,selection.sort]);if(key!==listKey){listKey=key;listLimit=80;}
 clearArt();const box=$('content');box.replaceChildren();const q=selection.query.trim().toLowerCase(),matches=s=>!q||[s.title,s.artist,s.album,s.name].some(t=>String(t).toLowerCase().includes(q));
 for(const b of $('pivots').children)b.dataset.view===selection.view?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');
 document.querySelector('.toolbar').hidden=selection.view==='stats';
 if(selection.view==='stats'){renderStats(box);renderPlayer();return;}
 if(!songs.length){const x=create('section',null,'empty');x.append(create('h2','Your music, here.'),create('p','Link your music folder once. Songs are discovered automatically, and your library stays on this device.'));box.append(x);renderPlayer();return;}
 const {representatives:visibleSongs,versions}=libraryGroups();
 let list=sortSongs(visibleSongs.filter(matches));
 if(selection.detail){
  const {kind,key,name}=selection.detail;list=visibleSongs.filter(s=>(kind==='albums'?albums(s):s.artist)===key&&matches(s)).sort((a,b)=>sort.compare(a.album,b.album)||a.track-b.track||sort.compare(a.title,b.title));
  const d=create('section',null,'detail');d.append(button('← '+kind,()=>{selection.detail=null;render();animateContent(-1,true);}),create('h1',name));box.append(d);
 }else if(selection.view==='albums'||selection.view==='artists'){
  if(!list.length){box.append(create('p','No matching music.','empty'));renderPlayer();return;}
  const grid=create('div',null,'grid');const roots=patterns(list,selection.view);
  if(selection.sort==='title')roots.sort((a,b)=>sort.compare(selection.view==='albums'?a[1][0].album:a[0],selection.view==='albums'?b[1][0].album:b[0]));
  for(const [key,group] of roots.slice(0,listLimit)){const s=group.find(s=>s.cover)||group[0],kind=selection.view,name=kind==='albums'?s.album:s.artist,b=button(null,()=>{selection.detail={kind,key,name};render();animateContent(1,true);},'tile');b.append(art(s,'album-art'),create('b',name),create('small',kind==='albums'?s.artist:group.length+' songs'));grid.append(b);}box.append(grid);pageMore(box,roots.length);renderPlayer();return;
 }else if(selection.view==='queue')list=queue.map(byId).filter(Boolean).filter(matches);
 if(list.length){const group=create('div');for(const s of list.slice(0,listLimit)){const row=create('div',null,'row'+(s.id===current||byId(current)?.duplicateOf===s.id?' active':'')),b=button(null,()=>{
    if(selection.view!=='queue'){queue=list.map(e=>e.id);history=[];}void play(s.id);
  });const info=create('span');info.append(create('b',s.title),create('small',label(s)));b.append(art(s,'row-art'),info);row.append(b);const variants=versions.get(s.id)||[];if(selection.view!=='queue'&&variants.length>1){const v=button(variants.length+' files',()=>openVersions(s,variants,list),'versions-btn');v.setAttribute('aria-label','Choose versions of '+s.title);row.append(v);}row.append(button(selection.view==='queue'?'×':'＋',()=>{if(selection.view==='queue'){queue=queue.filter(id=>id!==s.id);}else if(!queue.includes(s.id)){queue.push(s.id);notice('Added to queue');}save();render();}));row.lastChild.setAttribute('aria-label',selection.view==='queue'?'Remove from queue':'Add to queue');group.append(row);}box.append(group);pageMore(box,list.length);}
 else box.append(create('p',selection.view==='queue'?'Your queue is empty.':'No matching music.','empty'));
 renderPlayer();
}
const icons={
  play:'<path d="M8 4L20 12 8 20Z"/>',pause:'<path d="M7 4h4v16H7zM14 4h4v16h-4z"/>',
  previous:'<path d="M5 5v14M19 5L8 12l11 7z"/>',next:'<path d="M19 5v14M5 5l11 7-11 7z"/>',
  shuffle:'<path d="M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c2 0 4-3 6-6s4-6 6-6h3m-4-4 4 4-4 4"/>',
  repeat:'<path d="M19 10V7a3 3 0 0 0-3-3H6m3-3L6 4l3 3M5 14v3a3 3 0 0 0 3 3h10m-3-3 3 3-3 3"/>',
  repeatOne:'<path d="M19 10V7a3 3 0 0 0-3-3H6m3-3L6 4l3 3M5 14v3a3 3 0 0 0 3 3h10m-3-3 3 3-3 3M11 10l2-1v6"/>',
  close:'<path d="M5 5l14 14M19 5 5 19"/>'
};
function setIcon(id,key){const b=$(id);if(b.dataset.icon!==key){b.dataset.icon=key;b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24">'+icons[key]+'</svg>';}}
for(const id of ['previous','next','shuffle'])setIcon(id,id);setIcon('close-player','close');
function expandPlayer(open){$('player').classList.toggle('expanded',open);$('expanded-heading').hidden=!open;$('playerExtras').hidden=!open;animateElement($('player'),[{transform:'translateY('+(open?38:16)+'px)',opacity:.60},{transform:'translateY(0)',opacity:1}],225);$('playing').setAttribute('aria-expanded',String(open));$('playing').setAttribute('aria-label',open?'Now playing':'Open now playing');if(open)$('close-player').focus();else $('playing').focus();}
$('playing').onclick=()=>{if(current&&!$('player').classList.contains('expanded'))expandPlayer(true);};$('close-player').onclick=()=>expandPlayer(false);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('player').classList.contains('expanded'))expandPlayer(false)});
let nowArt=null,nowCover=null,sessionGeneration=0,sessionArtUrl=null,sessionTrack=null,sessionCover=null,palette=null;
function animateElement(el,frames,duration=240){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches||!el.animate)return;
  for(const a of el.getAnimations())a.cancel();
  el.animate(frames,{duration,easing:'cubic-bezier(.15,.75,.25,1)'});
}
function animateContent(direction,drill=false){
  const from=direction*36;
  animateElement($('content'),[{transform:drill?'perspective(900px) rotateY('+(-direction*7)+'deg) translateX('+from+'px)':'translateX('+from+'px)',opacity:.28},{transform:'none',opacity:1}],235);
}
function rgbHue(r,g,b){r/=255;g/=255;b/=255;const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2;if(!d)return null;
 const h=(max===r?(g-b)/d:max===g?(b-r)/d+2:(r-g)/d+4)*60;
 return {h:(h+360)%360,s:d/(1-Math.abs(2*l-1)),l};
}
function extractPalette(canvas){
 const c=document.createElement('canvas');c.width=c.height=32;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(canvas,0,0,32,32);
 const data=ctx.getImageData(0,0,32,32).data,bins=Array.from({length:24},()=>({weight:0,s:0,l:0,hx:0,hy:0}));
 for(let i=0;i<data.length;i+=4){if(data[i+3]<200)continue;const p=rgbHue(data[i],data[i+1],data[i+2]);if(!p||p.s<.18||p.l<.07||p.l>.94)continue;
  const w=p.s*(.35+Math.sin(p.l*Math.PI)),bin=bins[Math.floor(p.h/15)%24],a=p.h*Math.PI/180;bin.weight+=w;bin.s+=p.s*w;bin.l+=p.l*w;bin.hx+=Math.cos(a)*w;bin.hy+=Math.sin(a)*w;
 }
 const bin=bins.sort((a,b)=>b.weight-a.weight)[0];if(bin.weight<6)return {h:0,s:0,l:.5};
 return {h:(Math.atan2(bin.hy,bin.hx)*180/Math.PI+360)%360,s:Math.min(.9,Math.max(.46,bin.s/bin.weight)),l:bin.l/bin.weight};
}
function hslRGB(h,s,l){const a=s*Math.min(l,1-l);return [0,8,4].map(n=>{const k=(n+h/30)%12;return Math.round((l-a*Math.max(-1,Math.min(k-3,9-k,1)))*255)});}
function luminance(rgb){return rgb.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);}
function applyPalette(){
 const root=document.documentElement;if(!palette){root.style.removeProperty('--accent');return;}
 const light=root.dataset.theme==='light',base=light?[255,255,255]:[22,22,22],bg=luminance(base);
 let l=Math.max(.15,Math.min(.85,palette.l)),rgb=hslRGB(palette.h,palette.s,l);
 for(let i=0;i<35;i++){const a=luminance(rgb),ratio=(Math.max(a,bg)+.05)/(Math.min(a,bg)+.05);if(ratio>=4.6)break;l=Math.max(.08,Math.min(.94,l+(light?-.022:.022)));rgb=hslRGB(palette.h,palette.s,l);}
 root.style.setProperty('--accent','rgb('+rgb.join(',')+')');
}
async function prepareArtwork(blob,generation){
 try{
  let bitmap;try{bitmap=await createImageBitmap(blob);}catch{const local=URL.createObjectURL(blob);try{bitmap=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=local;});}finally{URL.revokeObjectURL(local);}}
  const canvas=document.createElement('canvas');canvas.width=canvas.height=512;const ctx=canvas.getContext('2d');
  ctx.fillStyle='#111';ctx.fillRect(0,0,512,512);const factor=Math.min(512/bitmap.width,512/bitmap.height);
  const w=bitmap.width*factor,h=bitmap.height*factor;ctx.drawImage(bitmap,(512-w)/2,(512-h)/2,w,h);bitmap.close?.();
  if(generation!==sessionGeneration)return null;
  palette=extractPalette(canvas);applyPalette();return canvas.toDataURL('image/jpeg',.9);
 }catch{return null;}
}

function renderPlayer(){const s=byId(current);$('current').textContent=s?.title||'Nothing playing';$('artist').textContent=s?.artist||'Choose a song';$('playing').disabled=!s;setIcon('toggle',audio.paused?'play':'pause');$('toggle').setAttribute('aria-label',audio.paused?'Play':'Pause');$('shuffle').setAttribute('aria-pressed',String(shuffle));$('repeat').setAttribute('aria-pressed',String(!!repeat));setIcon('repeat',repeat===2?'repeatOne':'repeat');$('repeat').setAttribute('aria-label',['Repeat off','Repeat all','Repeat one'][repeat]);const spot=$('playing').firstChild,cover=coverFor(s);if(nowArt!==s?.id||nowCover!==cover){nowArt=s?.id;nowCover=cover;if(s&&(sessionTrack!==s.id||sessionCover!==cover))setSession(s);spot.replaceChildren();if(cover){const img=create('img');img.alt='';img.src=URL.createObjectURL(cover);img.onload=()=>{URL.revokeObjectURL(img.src);animateElement(img,[{opacity:.25},{opacity:1}],210)};img.onerror=()=>{URL.revokeObjectURL(img.src);spot.textContent='♫'};spot.append(img);}else spot.textContent='♫';} $('coverLookup').hidden=!s||!!cover;}
function setSession(song){
 const generation=++sessionGeneration,cover=coverFor(song),prior=sessionArtUrl;sessionTrack=song.id;sessionCover=cover;
 palette=null;applyPalette();sessionArtUrl=cover?URL.createObjectURL(cover):null;
 const meta={title:song.title,artist:song.artist,album:song.album};
 if(media&&typeof MediaMetadata!=='undefined'){
   media.metadata=new MediaMetadata({...meta,artwork:sessionArtUrl?[{src:sessionArtUrl,type:cover.type}]:[]});
 }
 if(prior)URL.revokeObjectURL(prior);
 if(cover)void prepareArtwork(cover,generation).then(data=>{
   if(!data||generation!==sessionGeneration)return;
   if(media&&typeof MediaMetadata!=='undefined')media.metadata=new MediaMetadata({...meta,artwork:[{src:data,sizes:'512x512',type:'image/jpeg'}]});
 });
}
let coverBusy=false;
$('coverLookup').onclick=async()=>{
 const song=byId(current);if(!song||coverBusy||coverFor(song))return;
 coverBusy=true;$('coverLookup').disabled=true;$('coverLookup').textContent='Searching…';$('onlineStatus').textContent='Looking up only the artist and album…';
 try{
   const result=await findCover(song);
   if(!result){notice('No exact album cover match found.');$('onlineStatus').textContent='No exact album cover match found.';$('coverLookup').textContent='No exact match';return;}
   song.cover=result.blob;song.coverSource='MusicBrainz / Cover Art Archive';song.coverRelease=result.release;
   await op('songs','put',[song],true);
   render();if(current===song.id){setSession(song);$('onlineStatus').textContent='Cover found · MusicBrainz / Cover Art Archive';}notice('Cover found · MusicBrainz / Cover Art Archive');
 }catch(e){notice(e.message);$('onlineStatus').textContent=e.message;$('coverLookup').textContent='Try cover lookup again';}
 finally{coverBusy=false;$('coverLookup').disabled=false;}
};
let lyricLines=[],lyricActive=-1,lyricSong=null,lyricsPending=false,lyricsCache=new Map();
function renderLyrics(result){
 const box=$('lyricsContent');box.replaceChildren();lyricLines=[];lyricActive=-1;
 if(!result){box.textContent='No reliable lyrics match found.';return;}
 if(result.instrumental){box.textContent='Instrumental track.';return;}
 lyricLines=parseLRC(result.syncedLyrics);
 if(lyricLines.length){for(const row of lyricLines){const n=create('span',row.text||'♪','lyric-line');box.append(n);}}
 else box.textContent=result.plainLyrics||'Lyrics unavailable.';
}
function openLyrics(){
 const song=byId(current);if(!song)return;lyricSong=song.id;
 $('lyricsTrack').textContent=song.title+' · '+song.artist;
 $('lyricsContent').replaceChildren();lyricLines=[];lyricActive=-1;
 $('lyricsFetch').hidden=lyricsCache.has(song.id);
 $('lyricsSource').textContent=lyricsCache.has(song.id)?'Lyrics from LRCLIB.':'Online lookup sends only this track’s name, artist, album and duration.';
 if(lyricsCache.has(song.id))renderLyrics(lyricsCache.get(song.id));
 if(!$('lyricsDialog').open)$('lyricsDialog').showModal();
}
$('lyricsToggle').onclick=openLyrics;
$('lyricsClose').onclick=()=>$('lyricsDialog').close();
$('lyricsFetch').onclick=async()=>{
 const song=byId(lyricSong);if(!song||lyricsPending)return;
 lyricsPending=true;$('lyricsFetch').disabled=true;$('lyricsContent').textContent='Looking for lyrics…';
 try{
  const result=await findLyrics(song,current===song.id?audio.duration:NaN);
  lyricsCache.set(song.id,result);if(lyricSong===song.id){renderLyrics(result);$('lyricsSource').textContent='Lyrics from LRCLIB.';$('lyricsFetch').hidden=true;}
 }catch(e){$('lyricsContent').textContent=e.message;}
 finally{lyricsPending=false;$('lyricsFetch').disabled=false;}
};
function syncLyrics(){
 if(!$('lyricsDialog').open||lyricSong!==current||!lyricLines.length)return;
 let i=lyricLines.findIndex(l=>l.time>audio.currentTime)-1;if(i===-2)i=lyricLines.length-1;
 if(i===lyricActive)return;const rows=$('lyricsContent').children;
 if(lyricActive>=0)rows[lyricActive]?.classList.remove('active');
 lyricActive=i;if(i>=0){rows[i]?.classList.add('active');rows[i]?.scrollIntoView({block:'nearest',behavior:'smooth'});}
}

async function play(id,{resume=false,time=0}={}){
 const s=byId(id);if(!s)return;const seq=++epoch;let file;
 try{file=await fileForSong(s,!resume);}catch(e){
   if(seq!==epoch)return;if(resume&&!playbackUrl){current=id;render();}
   notice('Chrome needs renewed folder access for this uncached track.');$('folderSync').hidden=false;$('folderRefresh').hidden=false;$('folderRefresh').textContent='Reconnect';return;
 }
 if(seq!==epoch)return;rememberPlayedAudio(s,file);if(s.folderId&&s.finger&&signature(file)!==s.finger){void readTags(file).then(async tags=>{const item={...s,...tags,finger:signature(file),tagVersion:2,duplicateChecked:false,pendingMetadata:false};await op('songs','put',[item],true);songs=songs.map(x=>x.id===item.id?item:x);if(current===item.id){setSession(item);render();}}).catch(()=>{});}
 finishListening('track changed');playInstance=crypto.randomUUID();current=id;
 if(playbackUrl)URL.revokeObjectURL(playbackUrl);playbackUrl=URL.createObjectURL(file);
 audio.src=playbackUrl;audio.load();setSession(s);$('onlineStatus').textContent=s.coverSource||'';$('coverLookup').textContent='Find cover online';if($('lyricsDialog').open)openLyrics();render();
 if(time>0)audio.addEventListener('loadedmetadata',()=>{if(seq===epoch)audio.currentTime=Math.min(time,audio.duration||time)},{once:true});
 if(!resume)try{await audio.play();}catch{if(seq===epoch)notice('Could not play this file. Its codec may not be supported by this browser.');}save();
}
function next(auto=false){const list=queue.filter(id=>byId(id));if(!list.length)return;
 if(auto&&repeat===2&&current){void play(current);return;}
 let i=list.indexOf(current),pick;if(shuffle&&list.length>1)pick=shuffleList(list.filter(id=>id!==current))[0];else pick=list[i+1]||((repeat===1||!auto)?list[0]:null);
 if(pick){if(current)history.push(current);void play(pick);}else renderPlayer();
}
function previous(){if(audio.currentTime>3){audio.currentTime=0;return;}const p=shuffle&&history.length?history.pop():queue[queue.indexOf(current)-1]||queue.at(-1);if(p)void play(p);}
async function toggle(){if(!current){if(!queue.length)queue=sortSongs(libraryGroups().representatives).map(s=>s.id);if(queue[0])await play(queue[0]);return;}if(!playbackUrl){await play(current);return;}if(audio.paused)try{await audio.play();}catch{notice('Playback unavailable for this file.');}else audio.pause();}
function time(n){return Number.isFinite(n)?Math.floor(n/60)+':'+('0'+Math.floor(n%60)).slice(-2):'0:00';}
function clock(){syncLyrics();const max=Number.isFinite(audio.duration)?audio.duration:0;$('seek').max=max||1;$('seek').value=audio.currentTime||0;$('seek').disabled=!max;$('elapsed').textContent=time(audio.currentTime);$('duration').textContent=time(max);if(media&&max>0)try{media.setPositionState({duration:max,position:Math.max(0,Math.min(audio.currentTime||0,max)),playbackRate:audio.playbackRate});}catch{}}
for(const e of ['play','pause'])audio.addEventListener(e,()=>{if(media)media.playbackState=audio.paused?'paused':'playing';renderPlayer();save();});
for(const e of ['timeupdate','durationchange','loadedmetadata','seeked'])audio.addEventListener(e,()=>{clock();if(e==='seeked'||Math.floor(audio.currentTime)%5===0)save();});
audio.addEventListener('ended',()=>next(true));
audio.addEventListener('error',()=>notice('This file uses an audio format your browser cannot play.'));
$('toggle').onclick=toggle;$('previous').onclick=previous;$('next').onclick=()=>next();$('shuffle').onclick=()=>{shuffle=!shuffle;renderPlayer();save();};$('repeat').onclick=()=>{repeat=(repeat+1)%3;renderPlayer();save();};$('seek').oninput=e=>{if(Number.isFinite(audio.duration))audio.currentTime=+e.target.value;};
for(const [name,fn] of [['play',toggle],['pause',()=>audio.pause()],['previoustrack',previous],['nexttrack',()=>next()],['seekto',e=>{if(e.seekTime!=null)audio.currentTime=e.seekTime}],['seekbackward',e=>audio.currentTime=Math.max(0,audio.currentTime-(e.seekOffset??10))],['seekforward',e=>audio.currentTime=Math.min(audio.duration||0,audio.currentTime+(e.seekOffset??10))]])try{media?.setActionHandler(name,fn);}catch{}
async function ingest(files){
 if(importing||folderSyncBusy||metadataBusy){notice('Library scan in progress. Try again when it finishes.');return;}if(!db){notice('Local storage is unavailable.');return;}
 importing=true;let added=0,skipped=0,failed=0;const keys=new Set(songs.map(s=>s.finger||s.id));
 try{for(const file of files){if(!supported.test(file.name)&&!file.type.startsWith('audio/')){skipped++;continue;}const id=JSON.stringify([file.name,file.size,file.lastModified]);if(keys.has(id)){skipped++;continue;}
   notice('Reading '+file.name+'…');try{const tags=await readTags(file),s={...tags,tagVersion:2,id,name:file.name,audio:file,added:Date.now()};await op('songs','put',[s],true);songs.push(s);keys.add(id);added++;}catch{failed++;}}
 }finally{importing=false;}
 notice(added+' added · '+skipped+' skipped'+(failed?' · '+failed+' could not be stored':''));render();
}
$('import').onclick=()=>{if($('libraryDialog').open)$('libraryDialog').close();$('files').click();};$('files').onchange=e=>{const f=Array.from(e.target.files);e.target.value='';if($('libraryDialog').open)$('libraryDialog').close();void ingest(f);};
const libraryDialog=$('libraryDialog');
$('libraryAccess').onclick=()=>{$('libraryReconnect').hidden=!linkedFolders.length;libraryDialog.showModal();};$('libraryClose').onclick=()=>libraryDialog.close();
$('libraryReconnect').onclick=()=>{libraryDialog.close();void syncFolders({ask:true,force:true});};
const canLink=typeof window.showDirectoryPicker==='function';
const canImportFolder='webkitdirectory' in $('folders');$('import').hidden=canLink;
const isAudio=file=>supported.test(file.name)||file.type.startsWith('audio/');
const signature=file=>JSON.stringify([file.name,file.size,file.lastModified]);
const folderSongId=(folder,path)=>JSON.stringify(['linked-folder',folder.id,...path]);
async function permissionFor(handle,ask=false){
  try{
    if(await handle.queryPermission({mode:'read'})==='granted')return true;
    return ask&&await handle.requestPermission({mode:'read'})==='granted';
  }catch{return false;}
}
const RECENT_AUDIO_LIMIT=96*1024*1024;
const SINGLE_AUDIO_LIMIT=32*1024*1024;
let cacheWrite=Promise.resolve();
async function fileForSong(song,ask=false){
 if(song.audio)return song.audio;
 const folder=linkedFolders.find(f=>f.id===song.folderId);
 if(!folder){if(song.cachedAudio)return song.cachedAudio;throw Error('Permission unavailable');}
 let granted=await permissionFor(folder.handle,false);
 if(!granted&&song.cachedAudio)return song.cachedAudio;
 if(!granted&&ask)granted=await permissionFor(folder.handle,true);
 if(!granted)throw Error('Permission unavailable');
 try{
  let cursor=folder.handle;
  for(const name of song.path.slice(0,-1))cursor=await cursor.getDirectoryHandle(name);
  return (await cursor.getFileHandle(song.path.at(-1))).getFile();
 }catch(e){if(song.cachedAudio)return song.cachedAudio;throw e;}
}
function rememberPlayedAudio(song,file){
 if(!song.folderId||!file||file.size>SINGLE_AUDIO_LIMIT)return;
 // Cache only tracks actually opened, not a new copy of the entire music collection.
 cacheWrite=cacheWrite.catch(()=>{}).then(async()=>{
   const item=byId(song.id);if(!item)return;
   if(item.cachedAudio&&item.cachedAudio.size===file.size&&item.cachedAudio.lastModified===file.lastModified){item.cachedAt=Date.now();return;}
   let total=songs.reduce((n,s)=>n+(s.id!==item.id?s.cachedAudio?.size||0:0),0);
   const purge=songs.filter(s=>s.id!==item.id&&s.cachedAudio).sort((a,b)=>(a.cachedAt||0)-(b.cachedAt||0));
   const changed=[];
   for(const old of purge){if(total+file.size<=RECENT_AUDIO_LIMIT)break;total-=old.cachedAudio.size;delete old.cachedAudio;delete old.cachedAt;changed.push(old);}
   if(total+file.size>RECENT_AUDIO_LIMIT)return;
   item.cachedAudio=file;item.cachedAt=Date.now();changed.push(item);await writeBatch(changed);
 }).catch(()=>{/* limited storage is not a playback failure */});
}
const definitelyNotAudio=/\.(jpg|jpeg|png|gif|webp|heic|avif|pdf|doc|docx|ppt|pptx|xls|xlsx|zip|rar|7z|apk|txt|csv|json|html|svg|epub|mkv|avi|mov|iso)$/i;
async function* walkMusic(dir,prefix=[]){
  for await(const h of dir.values()){
    const path=[...prefix,h.name];
    if(h.kind==='directory')yield* walkMusic(h,path);
    else if(h.kind==='file'&&!definitelyNotAudio.test(h.name))yield {handle:h,path};
  }
}
async function writeBatch(items,removed=[]){
 if(!items.length&&!removed.length)return;
 await new Promise((resolve,reject)=>{
  const t=db.transaction('songs','readwrite'),store=t.objectStore('songs');
  for(const item of items)store.put(item);
  for(const id of removed)store.delete(id);
  t.oncomplete=resolve;t.onabort=()=>reject(t.error);t.onerror=()=>reject(t.error);
 });
}
function folderUI(text,needsGrant=false){
  $('folderSync').hidden=!linkedFolders.length&&!text;
  $('folderStatus').textContent=text||'';
  $('folderRefresh').hidden=!linkedFolders.length||!needsGrant||songs.length>0;
  $('libraryReconnect').hidden=!linkedFolders.length;
  $('folderRefresh').textContent=needsGrant?'Reconnect':'Sync';
}
function trackCount(){return songs.filter(s=>s.folderId&&!s.duplicateOf).length;}
function linkedSummary(locked=0,errors=0,suffix=''){
 return linkedFolders.length+' linked folder'+(linkedFolders.length===1?'':'s')+' · '+trackCount()+' tracks'+(locked?(songs.length?' · saved library':' · '+locked+' need permission'):'')+(errors?' · '+errors+' could not sync':'')+suffix;
}
function provisionalSong(folder,path){
 const name=path.at(-1);
 return {id:folderSongId(folder,path),name,title:name.replace(/\.[^.]+$/,''),artist:'Unknown artist',album:'Unknown album',track:0,cover:null,folderId:folder.id,path,tagVersion:0,pendingMetadata:true,added:Date.now()};
}
async function syncFolders({ask=false,force=false}={}){
 if(!db||!linkedFolders.length||folderSyncBusy||metadataBusy||importing)return;
 if(!force&&Date.now()-lastSync<30000)return;
 folderSyncBusy=true;if(!songs.length)selection.view='songs';
 let locked=0,errors=0,asked=false,discovered=0,added=0,removed=0,paintAt=0;
 const jobs=[],byKey=new Map(songs.map(s=>[s.id,s])),manualNames=new Set(songs.filter(s=>s.audio).map(s=>s.name));
 const paint=()=>{songs=[...byKey.values()];render();paintAt=Date.now();folderUI('Discovering files · '+trackCount()+' tracks ready',!!locked);};
 try{
  // Phase 1: enumerate ONLY names/handles. Known entries require zero calls to getFile().
  folderUI('Finding songs · '+trackCount()+' available');
  for(const folder of linkedFolders){
   let allowed=await permissionFor(folder.handle,false);
   if(!allowed&&ask&&!asked){asked=true;allowed=await permissionFor(folder.handle,true);}
   if(!allowed){locked++;continue;}
   const existing=[...byKey.values()].filter(s=>s.folderId===folder.id),seen=new Set();let pending=[];
   async function persist(){
    if(pending.length){await writeBatch(pending);pending=[];}
    if(Date.now()-paintAt>300)paint();
   }
   try{
    for await(const {handle,path} of walkMusic(folder.handle)){
     discovered++;
     const id=folderSongId(folder,path),old=byKey.get(id);
     if(old)seen.add(id);
     if(old?.tagVersion===2&&!old.pendingMetadata){
      // Cached paths are usable immediately. Edits to audio contents are checked when played.
      // Only reconcile a previously saved manual duplicate once, outside discovery.
      if(!old.duplicateChecked&&manualNames.has(old.name))jobs.push({folder,handle,path,id,verifyOnly:true});
      continue;
     }
     if(!old&&supported.test(handle.name)&&!manualNames.has(handle.name)){
      const item=provisionalSong(folder,path);byKey.set(id,item);pending.push(item);seen.add(id);added++;
      if(added===1)paint(); // First song appears without any tag/audio read.
     }
     jobs.push({folder,handle,path,id,verifyOnly:false});
     if(pending.length>=64||Date.now()-paintAt>700)await persist();
    }
    await persist();
    // Remove absent index entries only after complete name enumeration.
    const missing=existing.filter(old=>!seen.has(old.id)).map(old=>old.id);
    await writeBatch([],missing);for(const id of missing){byKey.delete(id);removed++;}
   }catch{errors++;if(pending.length)await writeBatch(pending).catch(()=>{});}
  }
  songs=[...byKey.values()];queue=queue.filter(id=>byId(id));
  if(current&&!byId(current)){finishListening('track removed');audio.pause();audio.removeAttribute('src');audio.load();if(playbackUrl)URL.revokeObjectURL(playbackUrl);playbackUrl=null;current=null;palette=null;applyPalette();}
  save();render();
  folderUI(linkedSummary(locked,errors,jobs.length?' · finishing metadata':locked?'':' · up to date'),!!locked);
  if(locked&&songs.length)notice('');else if(locked)notice('Folder access needs to be renewed. Tap Reconnect.');
  else if(errors)notice('Some folders could not be fully enumerated; their cached tracks are kept.');
  else notice('');
 }finally{folderSyncBusy=false;lastSync=Date.now();}
 // Phase 2: enrich tags/covers in bounded background batches; don't block playback or list rendering.
 if(jobs.length)void enrichJobs(jobs,locked,errors);
}
const duplicateHashCache=new Map();
async function exactDuplicate(file,manual){
 // Compare byte-for-byte hash only for plausible duplicates; never merge different files by title alone.
 if(file.size!==manual.audio.size||file.size>24*1024*1024)return false;
 try{
  const hex=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
  let h=duplicateHashCache.get(manual.id);if(!h){h=await hex(manual.audio);duplicateHashCache.set(manual.id,h);}
  return await hex(file)===h;
 }catch{return false;}
}
async function enrichJobs(jobs,locked,errors){
 if(metadataBusy)return;metadataBusy=true;
 let done=0,updated=0,failed=0,paintAt=0;
 const manualByName=new Map();
 for(const s of songs)if(s.audio){if(!manualByName.has(s.name))manualByName.set(s.name,[]);manualByName.get(s.name).push(s);}
 try{
  for(let i=0;i<jobs.length;i+=6){
   const batch=jobs.slice(i,i+6);
   const loaded=await Promise.all(batch.map(async({folder,handle,path,id,verifyOnly})=>{
    let old=byId(id);
    try{
     const file=await handle.getFile();if(!isAudio(file))return {remove:old?.pendingMetadata?id:null};
     const finger=signature(file);
     let duplicate=null;
     for(const copy of manualByName.get(file.name)||[])if(copy.audio.size===file.size&&await exactDuplicate(file,copy)){duplicate=copy;break;}
     if(duplicate){
      // Preserve the linked entry, but display only one copy. No original audio is deleted.
      return {item:{...(old||provisionalSong(folder,path)),title:duplicate.title,artist:duplicate.artist,album:duplicate.album,track:duplicate.track,cover:duplicate.cover,finger,tagVersion:2,pendingMetadata:false,duplicateChecked:true,duplicateOf:duplicate.id}};
     }
     if(verifyOnly&&old)return {item:{...old,duplicateChecked:true}};
     if(old?.finger===finger&&old.tagVersion===2&&!old.pendingMetadata)return {item:{...old,duplicateChecked:true}};
     const tags=await readTags(file).catch(()=>({title:file.name.replace(/\.[^.]+$/,''),artist:'Unknown artist',album:'Unknown album',track:0,cover:null}));
     const item={...tags,tagVersion:2,id,name:file.name,folderId:folder.id,path,finger,added:old?.added||Date.now(),pendingMetadata:false,duplicateChecked:true};
     if(old?.coverSource&&!item.cover){item.cover=old.cover;item.coverSource=old.coverSource;item.coverRelease=old.coverRelease;}
     if(old?.cachedAudio){item.cachedAudio=old.cachedAudio;item.cachedAt=old.cachedAt;}
     return {item};
    }catch{return {failed:true};}
   }));
   const accepted=loaded.filter(x=>x.item).map(x=>x.item),removed=loaded.filter(x=>x.remove).map(x=>x.remove);
   failed+=loaded.filter(x=>x.failed).length;done+=batch.length;updated+=accepted.length;
   await writeBatch(accepted,removed);
   const map=new Map(songs.map(s=>[s.id,s]));for(const item of accepted)map.set(item.id,item);for(const id of removed)map.delete(id);songs=[...map.values()];
   const playing=accepted.find(x=>x.id===current);if(playing){
    if(activeListen){activeListen.title=playing.title;activeListen.artist=playing.artist;activeListen.album=playing.album;}
    setSession(playing);renderPlayer();
   }
   if(Date.now()-paintAt>800||done===jobs.length){render();paintAt=Date.now();}
   folderUI(linkedSummary(locked,errors,' · metadata '+done+'/'+jobs.length),!!locked);
   // Let Android service UI/input between batches.
   await new Promise(r=>setTimeout(r,30));
  }
  render();folderUI(linkedSummary(locked,errors,failed?' · '+failed+' metadata unavailable':locked?'':' · up to date'),!!locked);
  if(updated&&!locked&&!errors)notice('Library ready · artwork indexed');
 }catch(e){notice('Some metadata could not be saved. Existing tracks are still available.');}
 finally{metadataBusy=false;lastSync=Date.now();}
}
async function linkFolder(){
  if(!db){notice('Local library is opening. Close any other Music tabs if startup is stuck.');return;}if(folderSyncBusy||metadataBusy||importing){notice('The library is already updating.');return;}
  libraryDialog.close();
  if(!canLink){if(canImportFolder)$('folders').click();else $('files').click();return;}
  try{
    const handle=await window.showDirectoryPicker({mode:'read',id:'music-library',startIn:'downloads'});
    let same=null;
    for(const existing of linkedFolders)if(await handle.isSameEntry(existing.handle)){same=existing;break;}
    if(same)same.handle=handle;else linkedFolders.push({id:crypto.randomUUID(),handle});
    await op('settings','put',[linkedFolders,'linked-folders'],true);
    await syncFolders({force:true});
  }catch(e){
    $('import').hidden=false;
    if(e.name==='AbortError')notice('No folder linked. Choose a music subfolder if Android blocks Downloads.');
    else notice('Folder linking unavailable in this browser. Use file access instead, or open in Chrome.');
  }
}
$('folder').hidden=!canLink&&!canImportFolder;
$('folder').textContent='Allow library access';
$('folder').onclick=linkFolder;
$('folderRefresh').onclick=()=>void syncFolders({ask:true,force:true});
$('folders').onchange=e=>{const f=Array.from(e.target.files);e.target.value='';void ingest(f).then(()=>{folderUI('Folder imported once. This browser cannot retain a live folder link.');});};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void syncFolders();});
window.addEventListener('focus',()=>void syncFolders());
setInterval(()=>{if(document.visibilityState==='visible')void syncFolders();},120000);

const pivots=['artists','albums','songs','queue','stats'];
function switchPivot(v){if(!pivots.includes(v))return;const direction=pivots.indexOf(v)-pivots.indexOf(selection.view);if(!direction&&!selection.detail)return;selection.view=v;selection.detail=null;if(v==='stats')storeListening('playing');render();$('pivots').querySelector('[data-view='+v+']')?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'smooth'});animateContent(direction>=0?1:-1);}
$('pivots').onclick=e=>{const v=e.target.closest('[data-view]')?.dataset.view;if(v)switchPivot(v);};
let touchStart=null;
$('content').addEventListener('touchstart',e=>{if(e.touches.length===1)touchStart=[e.touches[0].clientX,e.touches[0].clientY];},{passive:true});
$('content').addEventListener('touchend',e=>{if(!touchStart||!e.changedTouches.length)return;const x=e.changedTouches[0].clientX-touchStart[0],y=e.changedTouches[0].clientY-touchStart[1];touchStart=null;if(Math.abs(x)>65&&Math.abs(x)>Math.abs(y)*1.6){const next=pivots[pivots.indexOf(selection.view)+(x<0?1:-1)];if(next){e.preventDefault();switchPivot(next);}}},{passive:false});
$('content').addEventListener('touchcancel',()=>{touchStart=null;},{passive:true});
$('search').oninput=e=>{selection.query=e.target.value;render();};$('sort').onchange=e=>{selection.sort=e.target.value;render();};
try{document.documentElement.dataset.theme=localStorage.getItem('music-theme')||'dark';}catch{}
$('theme').onclick=()=>{const k=document.documentElement.dataset.theme==='light'?'dark':'light';document.documentElement.dataset.theme=k;try{localStorage.setItem('music-theme',k);}catch{}applyPalette();};

let listenRecords=new Map(),activeListen=null,playInstance=null,statsDays=30;
let listenCheckpoint=0;
function sampleListening(){
 if(!activeListen)return;
 const now=performance.now(),pos=Number(audio.currentTime)||0,wall=Math.max(0,(now-activeListen.tick)/1000),delta=pos-activeListen.position;
 if(!audio.seeking&&delta>0&&delta<=wall*Math.max(1,audio.playbackRate)+1.2)activeListen.seconds+=Math.min(delta,wall+.35);
 activeListen.tick=now;activeListen.position=pos;activeListen.endedAt=new Date().toISOString();
}
function storeListening(reason,final=false){
 if(!activeListen||!db)return;
 sampleListening();const a=activeListen;
 if(a.seconds<.5){if(final)activeListen=null;return;}
 const rec={id:a.id,playId:a.playId,trackId:a.trackId,title:a.title,artist:a.artist,album:a.album,startedAt:a.startedAt,endedAt:a.endedAt,
  listenedSeconds:Math.round(a.seconds*10)/10,trackDurationSeconds:a.duration||null,reason:reason||'playing'};
 listenRecords.set(rec.id,rec);listenCheckpoint=Date.now();void op('listening','put',[rec],true).catch(()=>notice('Unable to save listening history on this device.'));
 if(final)activeListen=null;
}
function finishListening(reason){storeListening(reason,true);}
function startListening(){
 const song=byId(current);if(!song||activeListen||!db)return;
 if(!playInstance)playInstance=crypto.randomUUID();
 const now=new Date().toISOString();
 activeListen={id:crypto.randomUUID(),playId:playInstance,trackId:song.id,title:song.title,artist:song.artist,album:song.album,startedAt:now,endedAt:now,
  seconds:0,tick:performance.now(),position:Number(audio.currentTime)||0,duration:Number.isFinite(audio.duration)?audio.duration:0};listenCheckpoint=Date.now();
}
audio.addEventListener('playing',startListening);
audio.addEventListener('timeupdate',()=>{if(!activeListen)return;sampleListening();if(Date.now()-listenCheckpoint>=8000)storeListening('playing');});
audio.addEventListener('pause',()=>finishListening('paused'));
audio.addEventListener('ended',()=>finishListening('completed'));
audio.addEventListener('seeking',()=>{if(activeListen){activeListen.tick=performance.now();activeListen.position=audio.currentTime;}});
audio.addEventListener('waiting',()=>{if(activeListen)sampleListening();});
window.addEventListener('pagehide',()=>storeListening('page closed'));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')storeListening('background');});
function statsFor(days){
 const since=days?Date.now()-days*86400000:0;
 const records=[...listenRecords.values()].filter(r=>Date.parse(r.startedAt)>=since);
 const tracks=new Map(),plays=new Map(),artists=new Map();
 for(const r of records){
   const k=JSON.stringify([r.title,r.artist,r.album]),seconds=Number(r.listenedSeconds)||0;
   const t=tracks.get(k)||{title:r.title,artist:r.artist,album:r.album,seconds:0,plays:0};t.seconds+=seconds;tracks.set(k,t);
   const id=r.playId||r.id,p=plays.get(id)||{key:k,seconds:0,duration:r.trackDurationSeconds};p.seconds+=seconds;plays.set(id,p);
   artists.set(r.artist,(artists.get(r.artist)||0)+seconds);
 }
 for(const p of plays.values())if(p.seconds>=Math.min(30,(p.duration||60)/2))tracks.get(p.key).plays++;
 const sorted=[...tracks.values()].sort((a,b)=>b.seconds-a.seconds);
 return {records,total:records.reduce((sum,r)=>sum+(Number(r.listenedSeconds)||0),0),tracks:sorted,plays:sorted.reduce((sum,t)=>sum+t.plays,0),artists:[...artists].sort((a,b)=>b[1]-a[1])};
}
function durationLabel(n){return n>=3600?Math.floor(n/3600)+'h '+Math.floor(n%3600/60)+'m':Math.floor(n/60)+'m '+Math.floor(n%60)+'s';}
function renderStats(box){
 const stats=statsFor(statsDays),head=create('div',null,'stats-head');head.append(create('h2','your listening'));
 const filters=create('div',null,'stats-filters');
 for(const [days,label] of [[7,'7 days'],[30,'30 days'],[0,'All time']]){
   const b=button(label,()=>{statsDays=days;render()});b.setAttribute('aria-pressed',String(days===statsDays));filters.append(b);
 }
 head.append(filters,button('↓ Export listening history',exportHistory,'stats-export'));box.append(head);
 const cards=create('div',null,'stats-cards');
 for(const [value,label] of [[durationLabel(stats.total),'listening time'],[String(stats.plays),'meaningful plays'],[String(stats.tracks.length),'unique tracks']]){
   const x=create('div');x.append(create('strong',value),create('small',label));cards.append(x);
 }
 box.append(cards,create('p','Play count: at least 30 seconds or half the track, whichever is shorter. Seeks do not count as listening.','stats-note'));
 const top=create('section',null,'stats-section');top.append(create('h3','most listened'));
 for(const [i,t] of stats.tracks.slice(0,20).entries()){const row=create('div',null,'stats-row');const copy=create('div');copy.append(create('b',t.title),create('small',t.artist+' · '+t.album));row.append(create('span',String(i+1)),copy,create('span',durationLabel(t.seconds)));top.append(row);}
 if(!stats.tracks.length)top.append(create('p','Start playing music to build your offline history.','empty'));
 box.append(top);
 const artists=create('section',null,'stats-section');artists.append(create('h3','top artists'));
 for(const [name,seconds] of stats.artists.slice(0,10)){const row=create('div',null,'stats-row artist');row.append(create('b',name),create('span',durationLabel(seconds)));artists.append(row);}
 if(stats.artists.length)box.append(artists);
}
function exportHistory(){
 storeListening('export');const stats=statsFor(0),date=new Date().toISOString().slice(0,10);
 const daily=new Map();for(const r of stats.records){const day=r.startedAt.slice(0,10);daily.set(day,(daily.get(day)||0)+r.listenedSeconds);}
 const lines=['# Music listening history', 'Exported: '+new Date().toISOString(),'Source: local Music PWA; no server tracking',
 'Total listened seconds: '+Math.round(stats.total),'Meaningful plays: '+stats.plays,'Unique tracks: '+stats.tracks.length,
 '', '# Daily listening seconds (UTC)', ...[...daily].sort().map(([day,seconds])=>JSON.stringify({day,seconds:Math.round(seconds)})), '', '# Top artists', ...stats.artists.map(([artist,seconds])=>JSON.stringify({artist,seconds:Math.round(seconds)})), '', '# Top tracks by listening seconds', ...stats.tracks.map(t=>JSON.stringify(t)),
 '', '# Individual playback segments (JSON Lines)', ...stats.records.sort((a,b)=>Date.parse(a.startedAt)-Date.parse(b.startedAt)).map(r=>JSON.stringify(r))];
 const blob=new Blob([lines.join('\n')],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),a=create('a');
 a.href=url;a.download='Music-listening-history-'+date+'.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

try{db=await openDB();songs=await op('songs','getAll');listenRecords=new Map((await op('listening','getAll')).map(r=>[r.id,r]));linkedFolders=(await op('settings','get',['linked-folders']))||[];const saved=await op('settings','get',['player']);if(saved){restoring=true;queue=(saved.queue||[]).filter(id=>byId(id));repeat=saved.repeat||0;shuffle=!!saved.shuffle;if(byId(saved.current))await play(saved.current,{resume:true,time:saved.time});restoring=false;}}catch(e){notice('Local library unavailable: '+e.message);}
render();clock();
async function upgradeLocalFlac(){
 const old=songs.filter(s=>s.audio&&/\.flac$/i.test(s.name)&&s.tagVersion!==2);
 for(let i=0;i<old.length;i+=6){
  const batch=await Promise.all(old.slice(i,i+6).map(async s=>{try{
    const file=s.audio.name?s.audio:new File([s.audio],s.name),tags=await readTags(file);
    return {...s,...tags,tagVersion:2,cover:tags.cover||s.cover};
  }catch{return null;}}));
  const good=batch.filter(Boolean);if(good.length){await writeBatch(good);const map=new Map(good.map(s=>[s.id,s]));songs=songs.map(s=>map.get(s.id)||s);render();if(map.has(current))setSession(byId(current));}
 }
}
if(linkedFolders.length)void syncFolders({force:true});else if(!localStorage.getItem('music-library-prompted')){localStorage.setItem('music-library-prompted','1');libraryDialog.showModal();}if(db&&!linkedFolders.length)void upgradeLocalFlac().catch(()=>{});if('serviceWorker'in navigator){const previousController=navigator.serviceWorker.controller;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!previousController)return;if(audio.paused&&!folderSyncBusy&&!metadataBusy)location.reload();else notice('New version ready. Reload when you finish listening.');},{once:true});navigator.serviceWorker.register('./sw.js?v=0.7',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{});}
