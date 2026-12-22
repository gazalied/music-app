import {readTags} from './tags.mjs';
const $=id=>document.getElementById(id), audio=$('audio'), selection={view:'albums',detail:null,query:'',sort:'title'}, sort=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
let linkedFolders=[],folderSyncBusy=false,lastSync=0;
let songs=[],queue=[],current=null,repeat=0,shuffle=false, db, epoch=0, playbackUrl=null,artUrls=[],history=[],stateTimer,restoring=false,importing=false;
const media='mediaSession' in navigator?navigator.mediaSession:null;
const supported=/\.(mp3|wav|wave|m4a|aac|flac|oga|ogg|opus|webm|mp4|aiff|wma)$/i;
const create=(tag,label,cls)=>{const e=document.createElement(tag);if(label!=null)e.textContent=label;if(cls)e.className=cls;return e};
function button(text,handler,cls){const b=create('button',text,cls);b.type='button';b.onclick=handler;return b}
function openDB(){return new Promise((resolve,reject)=>{const x=indexedDB.open('local-music-store',1);x.onupgradeneeded=()=>{x.result.createObjectStore('songs',{keyPath:'id'});x.result.createObjectStore('settings')};x.onsuccess=()=>resolve(x.result);x.onerror=()=>reject(x.error);});}
function op(store,method,args=[],write=false){return new Promise((resolve,reject)=>{const t=db.transaction(store,write?'readwrite':'readonly'),r=t.objectStore(store)[method](...args);t.oncomplete=()=>resolve(r.result);t.onabort=()=>reject(t.error||r.error);t.onerror=()=>reject(t.error||r.error);});}
const config=()=>({current,queue,repeat,shuffle,time:Number.isFinite(audio.currentTime)?audio.currentTime:0});
function save(){if(!db||restoring)return;clearTimeout(stateTimer);stateTimer=setTimeout(()=>op('settings','put',[config(),'player'],true).catch(()=>{}),125)}
function notice(s){$('notice').textContent=s}
function art(song,cls){const el=create('div',song?.cover?'':'♫',cls);if(song?.cover){const img=create('img');img.alt='';const url=URL.createObjectURL(song.cover);artUrls.push(url);img.src=url;img.loading='lazy';el.append(img);}return el;}
function clearArt(){for(const u of artUrls)URL.revokeObjectURL(u);artUrls=[]}
const byId=id=>songs.find(s=>s.id===id);
const label=s=>s?[s.artist,s.album].filter(Boolean).join(' · '):'Choose a song';
function albums(s){return JSON.stringify([s.album,s.artist]);}
function sortSongs(list){
 const k=selection.sort;return [...list].sort((a,b)=>k==='recent'?b.added-a.added:k==='artist'?sort.compare(a.artist,b.artist)||sort.compare(a.title,b.title):k==='album'?sort.compare(a.album,b.album)||a.track-b.track||sort.compare(a.title,b.title):sort.compare(a.title,b.title));
}
function patterns(list,kind){const m=new Map();for(const s of list){const key=kind==='albums'?albums(s):s.artist; if(!m.has(key))m.set(key,[]);m.get(key).push(s);}return [...m];}
function shuffleList(list){let q=[...list];for(let i=q.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[q[i],q[j]]=[q[j],q[i]];}return q}
function render(){
 clearArt();const box=$('content');box.replaceChildren();const q=selection.query.trim().toLowerCase(),matches=s=>!q||[s.title,s.artist,s.album,s.name].some(t=>String(t).toLowerCase().includes(q));
 for(const b of $('pivots').children)b.dataset.view===selection.view?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');
 if(!songs.length){const x=create('section',null,'empty');x.append(create('h2','Your music, here.'),create('p','Link your music folder once. Songs are discovered automatically, and your library stays on this device.'));box.append(x);renderPlayer();return;}
 let list=sortSongs(songs.filter(matches));
 if(selection.detail){
  const {kind,key,name}=selection.detail;list=songs.filter(s=>(kind==='albums'?albums(s):s.artist)===key&&matches(s)).sort((a,b)=>sort.compare(a.album,b.album)||a.track-b.track||sort.compare(a.title,b.title));
  const d=create('section',null,'detail');d.append(button('← '+kind,()=>{selection.detail=null;render();}),create('h1',name));box.append(d);
 }else if(selection.view==='albums'||selection.view==='artists'){
  if(!list.length){box.append(create('p','No matching music.','empty'));renderPlayer();return;}
  const grid=create('div',null,'grid');const roots=patterns(list,selection.view);
  if(selection.sort==='title')roots.sort((a,b)=>sort.compare(selection.view==='albums'?a[1][0].album:a[0],selection.view==='albums'?b[1][0].album:b[0]));
  for(const [key,group] of roots){const s=group.find(s=>s.cover)||group[0],kind=selection.view,name=kind==='albums'?s.album:s.artist,b=button(null,()=>{selection.detail={kind,key,name};render();},'tile');b.append(art(s,'album-art'),create('b',name),create('small',kind==='albums'?s.artist:group.length+' songs'));grid.append(b);}box.append(grid);renderPlayer();return;
 }else if(selection.view==='queue')list=queue.map(byId).filter(Boolean).filter(matches);
 if(list.length){const group=create('div');for(const s of list){const row=create('div',null,'row'+(s.id===current?' active':'')),b=button(null,()=>{
    if(selection.view!=='queue'){queue=list.map(e=>e.id);history=[];}void play(s.id);
  });const info=create('span');info.append(create('b',s.title),create('small',label(s)));b.append(art(s,'row-art'),info);row.append(b,button(selection.view==='queue'?'×':'＋',()=>{if(selection.view==='queue'){queue=queue.filter(id=>id!==s.id);}else if(!queue.includes(s.id)){queue.push(s.id);notice('Added to queue');}save();render();}));row.lastChild.setAttribute('aria-label',selection.view==='queue'?'Remove from queue':'Add to queue');group.append(row);}box.append(group);}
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
function expandPlayer(open){$('player').classList.toggle('expanded',open);$('expanded-heading').hidden=!open;$('playing').setAttribute('aria-expanded',String(open));$('playing').setAttribute('aria-label',open?'Now playing':'Open now playing');if(open)$('close-player').focus();else $('playing').focus();}
$('playing').onclick=()=>{if(current&&!$('player').classList.contains('expanded'))expandPlayer(true);};$('close-player').onclick=()=>expandPlayer(false);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('player').classList.contains('expanded'))expandPlayer(false)});
let nowArt=null;
function renderPlayer(){const s=byId(current);$('current').textContent=s?.title||'Nothing playing';$('artist').textContent=s?.artist||'Choose a song';$('playing').disabled=!s;setIcon('toggle',audio.paused?'play':'pause');$('toggle').setAttribute('aria-label',audio.paused?'Play':'Pause');$('shuffle').setAttribute('aria-pressed',String(shuffle));$('repeat').setAttribute('aria-pressed',String(!!repeat));setIcon('repeat',repeat===2?'repeatOne':'repeat');$('repeat').setAttribute('aria-label',['Repeat off','Repeat all','Repeat one'][repeat]);const spot=$('playing').firstChild;if(nowArt!==s?.id){nowArt=s?.id;spot.replaceChildren();if(s?.cover){const img=create('img');img.alt='';img.src=URL.createObjectURL(s.cover);img.onload=img.onerror=()=>URL.revokeObjectURL(img.src);spot.append(img);}else spot.textContent='♫';}}
function setSession(song){if(!media||typeof MediaMetadata==='undefined')return;media.metadata=new MediaMetadata({title:song.title,artist:song.artist,album:song.album});}
async function play(id,{resume=false,time=0}={}){
 const s=byId(id);if(!s)return;const seq=++epoch;let file;
 try{file=await fileForSong(s,!resume);}catch(e){
   if(seq!==epoch)return;if(resume&&!playbackUrl){current=id;render();}
   notice('Reconnect the linked music folder to play this track.');return;
 }
 if(seq!==epoch)return;current=id;
 if(playbackUrl)URL.revokeObjectURL(playbackUrl);playbackUrl=URL.createObjectURL(file);
 audio.src=playbackUrl;audio.load();setSession(s);render();
 if(time>0)audio.addEventListener('loadedmetadata',()=>{if(seq===epoch)audio.currentTime=Math.min(time,audio.duration||time)},{once:true});
 if(!resume)try{await audio.play();}catch{if(seq===epoch)notice('Could not play this file. Its codec may not be supported by this browser.');}save();
}
function next(auto=false){const list=queue.filter(id=>byId(id));if(!list.length)return;
 if(auto&&repeat===2&&current){void play(current);return;}
 let i=list.indexOf(current),pick;if(shuffle&&list.length>1)pick=shuffleList(list.filter(id=>id!==current))[0];else pick=list[i+1]||((repeat===1||!auto)?list[0]:null);
 if(pick){if(current)history.push(current);void play(pick);}else renderPlayer();
}
function previous(){if(audio.currentTime>3){audio.currentTime=0;return;}const p=shuffle&&history.length?history.pop():queue[queue.indexOf(current)-1]||queue.at(-1);if(p)void play(p);}
async function toggle(){if(!current){if(!queue.length)queue=sortSongs(songs).map(s=>s.id);if(queue[0])await play(queue[0]);return;}if(!playbackUrl){await play(current);return;}if(audio.paused)try{await audio.play();}catch{notice('Playback unavailable for this file.');}else audio.pause();}
function time(n){return Number.isFinite(n)?Math.floor(n/60)+':'+('0'+Math.floor(n%60)).slice(-2):'0:00';}
function clock(){const max=Number.isFinite(audio.duration)?audio.duration:0;$('seek').max=max||1;$('seek').value=audio.currentTime||0;$('seek').disabled=!max;$('elapsed').textContent=time(audio.currentTime);$('duration').textContent=time(max);if(media&&max>0)try{media.setPositionState({duration:max,position:Math.max(0,Math.min(audio.currentTime||0,max)),playbackRate:audio.playbackRate});}catch{}}
for(const e of ['play','pause'])audio.addEventListener(e,()=>{if(media)media.playbackState=audio.paused?'paused':'playing';renderPlayer();save();});
for(const e of ['timeupdate','durationchange','loadedmetadata','seeked'])audio.addEventListener(e,()=>{clock();if(e==='seeked'||Math.floor(audio.currentTime)%5===0)save();});
audio.addEventListener('ended',()=>next(true));
audio.addEventListener('error',()=>notice('This file uses an audio format your browser cannot play.'));
$('toggle').onclick=toggle;$('previous').onclick=previous;$('next').onclick=()=>next();$('shuffle').onclick=()=>{shuffle=!shuffle;renderPlayer();save();};$('repeat').onclick=()=>{repeat=(repeat+1)%3;renderPlayer();save();};$('seek').oninput=e=>{if(Number.isFinite(audio.duration))audio.currentTime=+e.target.value;};
for(const [name,fn] of [['play',toggle],['pause',()=>audio.pause()],['previoustrack',previous],['nexttrack',()=>next()],['seekto',e=>{if(e.seekTime!=null)audio.currentTime=e.seekTime}],['seekbackward',e=>audio.currentTime=Math.max(0,audio.currentTime-(e.seekOffset??10))],['seekforward',e=>audio.currentTime=Math.min(audio.duration||0,audio.currentTime+(e.seekOffset??10))]])try{media?.setActionHandler(name,fn);}catch{}
async function ingest(files){
 if(importing||folderSyncBusy){notice('Library scan in progress. Try again when it finishes.');return;}if(!db){notice('Local storage is unavailable.');return;}
 importing=true;let added=0,skipped=0,failed=0;const keys=new Set(songs.map(s=>s.finger||s.id));
 try{for(const file of files){if(!supported.test(file.name)&&!file.type.startsWith('audio/')){skipped++;continue;}const id=JSON.stringify([file.name,file.size,file.lastModified]);if(keys.has(id)){skipped++;continue;}
   notice('Reading '+file.name+'…');try{const tags=await readTags(file),s={...tags,id,name:file.name,audio:file,added:Date.now()};await op('songs','put',[s],true);songs.push(s);keys.add(id);added++;}catch{failed++;}}
 }finally{importing=false;}
 notice(added+' added · '+skipped+' skipped'+(failed?' · '+failed+' could not be stored':''));render();
}
$('import').onclick=()=>$('files').click();$('files').onchange=e=>{const f=Array.from(e.target.files);e.target.value='';void ingest(f);};
const canLink=typeof window.showDirectoryPicker==='function';
const canImportFolder='webkitdirectory' in $('folders');
const isAudio=file=>supported.test(file.name)||file.type.startsWith('audio/');
const signature=file=>JSON.stringify([file.name,file.size,file.lastModified]);
const folderSongId=(folder,path)=>JSON.stringify(['linked-folder',folder.id,...path]);
async function permissionFor(handle,ask=false){
  try{
    if(await handle.queryPermission({mode:'read'})==='granted')return true;
    return ask&&await handle.requestPermission({mode:'read'})==='granted';
  }catch{return false;}
}
async function fileForSong(song,ask=false){
  if(song.audio)return song.audio;
  const folder=linkedFolders.find(f=>f.id===song.folderId);
  if(!folder||!await permissionFor(folder.handle,ask))throw Error('Permission unavailable');
  let cursor=folder.handle;
  for(const name of song.path.slice(0,-1))cursor=await cursor.getDirectoryHandle(name);
  return (await cursor.getFileHandle(song.path.at(-1))).getFile();
}
async function* walkMusic(dir,prefix=[]){
  for await(const h of dir.values()){
    const path=[...prefix,h.name];
    if(h.kind==='directory')yield* walkMusic(h,path);
    else if(h.kind==='file'){
      // Metadata only; do not read or upload contents of unrelated files.
      const f=await h.getFile();
      if(isAudio(f))yield {file:f,path};
    }
  }
}
function folderUI(text,needsGrant=false){
  $('folderSync').hidden=!linkedFolders.length&&!text;
  $('folderStatus').textContent=text||'';
  $('folderRefresh').hidden=!linkedFolders.length;
  $('folderRefresh').textContent=needsGrant?'Reconnect':'Sync';
}
async function syncFolders({ask=false,force=false}={}){
  if(!db||!linkedFolders.length||folderSyncBusy||importing)return;
  if(!force&&Date.now()-lastSync<5000)return;
  folderSyncBusy=true;lastSync=Date.now();
  let added=0,updated=0,removed=0,locked=0,errors=0,asked=false;
  const byKey=new Map(songs.map(s=>[s.id,s]));
  const manuallyImported=new Set(songs.filter(s=>s.audio).map(s=>s.id));
  try{
    folderUI('Scanning linked folders…');
    for(const folder of linkedFolders){
      let allowed=await permissionFor(folder.handle,false);
      if(!allowed&&ask&&!asked){asked=true;allowed=await permissionFor(folder.handle,true);}
      if(!allowed){locked++;continue;}
      const existing=songs.filter(s=>s.folderId===folder.id),seen=new Set();
      try{
        for await(const {file,path} of walkMusic(folder.handle)){
          const id=folderSongId(folder,path),finger=signature(file);seen.add(id);
          if(manuallyImported.has(finger))continue;
          const old=byKey.get(id);
          if(old?.finger===finger)continue;
          const tags=await readTags(file).catch(()=>({title:file.name.replace(/\.[^.]+$/,''),artist:'Unknown artist',album:'Unknown album',track:0,cover:null}));
          const item={...tags,id,name:file.name,folderId:folder.id,path,finger,added:old?.added||Date.now()};
          await op('songs','put',[item],true);byKey.set(id,item);if(old)updated++;else added++;
          if((added+updated)%20===0)folderUI('Scanning '+folder.handle.name+' · '+(added+updated)+' tracks indexed');
        }
        // Only remove missing records after a complete successful traversal; never delete disk files.
        for(const old of existing)if(!seen.has(old.id)){await op('songs','delete',[old.id],true);byKey.delete(old.id);removed++;}
      }catch(e){errors++;}
    }
    songs=[...byKey.values()];queue=queue.filter(id=>byId(id));
    if(current&&!byId(current)){audio.pause();audio.removeAttribute('src');audio.load();if(playbackUrl)URL.revokeObjectURL(playbackUrl);playbackUrl=null;current=null;}
    if(added||updated||removed){save();render();}
    const count=songs.filter(s=>s.folderId).length;
    folderUI(linkedFolders.length+' linked folder'+(linkedFolders.length===1?'':'s')+' · '+count+' tracks'+(locked?' · '+locked+' need permission':'')+(errors?' · '+errors+' could not sync':''),!!locked);
    if(added||updated||removed)notice(added+' new · '+updated+' updated · '+removed+' removed from library');
    else if(locked)notice('Folder access needs to be renewed. Tap Reconnect.');
    else if(errors)notice('One or more folders could not be fully scanned. Missing tracks were not removed from those folders.');
  }finally{folderSyncBusy=false;}
}
async function linkFolder(){
  if(!db||folderSyncBusy||importing)return;
  if(!canLink){if(canImportFolder)$('folders').click();else $('files').click();return;}
  try{
    const handle=await window.showDirectoryPicker({mode:'read',id:'music-library',startIn:'downloads'});
    let same=null;
    for(const existing of linkedFolders)if(await handle.isSameEntry(existing.handle)){same=existing;break;}
    if(same)same.handle=handle;else linkedFolders.push({id:crypto.randomUUID(),handle});
    await op('settings','put',[linkedFolders,'linked-folders'],true);
    await syncFolders({force:true});
  }catch(e){
    if(e.name==='AbortError')notice('No folder linked. Choose a music subfolder if Android blocks Downloads.');
    else notice('Folder linking unavailable in this browser. Use Add files, or open in Chrome.');
  }
}
$('folder').hidden=!canLink&&!canImportFolder;
$('folder').textContent=canLink?'＋ Link music folder':'＋ Import folder';
$('folder').onclick=linkFolder;
$('folderRefresh').onclick=()=>void syncFolders({ask:true,force:true});
$('folders').onchange=e=>{const f=Array.from(e.target.files);e.target.value='';void ingest(f).then(()=>{folderUI('Folder imported once. This browser cannot retain a live folder link.');});};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void syncFolders({force:true});});
window.addEventListener('focus',()=>void syncFolders());
setInterval(()=>{if(document.visibilityState==='visible')void syncFolders();},60000);

$('pivots').onclick=e=>{const v=e.target.closest('[data-view]')?.dataset.view;if(v){selection.view=v;selection.detail=null;render();}};
$('search').oninput=e=>{selection.query=e.target.value;render();};$('sort').onchange=e=>{selection.sort=e.target.value;render();};
try{document.documentElement.dataset.theme=localStorage.getItem('music-theme')||'dark';}catch{}
$('theme').onclick=()=>{const k=document.documentElement.dataset.theme==='light'?'dark':'light';document.documentElement.dataset.theme=k;try{localStorage.setItem('music-theme',k);}catch{}};
try{db=await openDB();songs=await op('songs','getAll');linkedFolders=(await op('settings','get',['linked-folders']))||[];const saved=await op('settings','get',['player']);if(saved){restoring=true;queue=(saved.queue||[]).filter(id=>byId(id));repeat=saved.repeat||0;shuffle=!!saved.shuffle;if(byId(saved.current))await play(saved.current,{resume:true,time:saved.time});restoring=false;}}catch(e){notice('Local library unavailable: '+e.message);}
render();clock();if(linkedFolders.length)void syncFolders({force:true});if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
