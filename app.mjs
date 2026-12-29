import {readTags,readLyrics,repairTitle,normalizeSyncedLyrics} from './tags.mjs?v=1.1-r10';
import {parseTimedLyrics} from './timed-lyrics.mjs?v=1.1-r10';
import {buildLyricTimeline,lyricStateAt,isGapCue} from './lyric-timeline.mjs?v=1.1-r10';
import {LYRIC_TRANSCRIPTION_PROMPT} from './lyric-prompt.mjs?v=1.1-r10';
import {writeEditedTags,supportedEditable} from './tag-write.mjs?v=1.1-r10';
const editableName=name=>supportedEditable(name);
const $=id=>document.getElementById(id), audio=$('audio'), selection={view:'songs',detail:null,query:'',sort:'album'}, sort=new Intl.Collator(undefined,{numeric:false,sensitivity:'base'});
let resetting=false;
let linkedFolders=[],folderSyncBusy=false,metadataBusy=false,lastSync=0;
let songs=[],queue=[],current=null,repeat=0,shuffle=false, db, epoch=0, playbackUrl=null,artUrls=[],history=[],stateTimer,restoring=false,importing=false;
const media='mediaSession' in navigator?navigator.mediaSession:null;
const supported=/\.(mp3|mp2|wav|wave|m4a|aac|flac|oga|ogg|opus|webm|mp4|aif|aiff|wma|mka|alac|amr|caf|au|3gp|mid|midi)$/i;
const create=(tag,label,cls)=>{const e=document.createElement(tag);if(label!=null)e.textContent=label;if(cls)e.className=cls;return e};
function equalizer(){const e=create('span',null,'equalizer');e.setAttribute('aria-hidden','true');for(let i=0;i<3;i++)e.append(create('i'));return e;}
function button(text,handler,cls){const b=create('button',text,cls);b.type='button';b.onclick=handler;return b}
function openDB(){return new Promise((resolve,reject)=>{const x=indexedDB.open('local-music-store',2);x.onupgradeneeded=()=>{if(!x.result.objectStoreNames.contains('songs'))x.result.createObjectStore('songs',{keyPath:'id'});if(!x.result.objectStoreNames.contains('settings'))x.result.createObjectStore('settings');if(!x.result.objectStoreNames.contains('listening'))x.result.createObjectStore('listening',{keyPath:'id'})};x.onsuccess=()=>{x.result.onversionchange=()=>x.result.close();resolve(x.result)};x.onblocked=()=>notice('Close other Music tabs and reload to update the library.');x.onerror=()=>reject(x.error);});}
function op(store,method,args=[],write=false){if(resetting||!db)return Promise.reject(new Error('Music storage closed'));return new Promise((resolve,reject)=>{const t=db.transaction(store,write?'readwrite':'readonly'),r=t.objectStore(store)[method](...args);t.oncomplete=()=>resolve(r.result);t.onabort=()=>reject(t.error||r.error);t.onerror=()=>reject(t.error||r.error);});}
let sourceQueue=[],manualNext=[],manualTail=[],continuationTail=[],queueExcluded=[],continuationMode='source',queueOrigin='Library';
const checkpointKey='music-playback-checkpoint-v1';
let wantsPlayback=false,interrupted=false,away=false,recoveryBusy=false,pendingSeek=null,lastCheckpoint=0,lastKnownPosition=0,resumeTimer=null;
function playbackPosition(){
 if(pendingSeek?.id===current)return pendingSeek.time;
 if(!playbackUrl)return lastKnownPosition||0;
 if(audio.error&&(!Number.isFinite(audio.currentTime)||audio.currentTime===0)&&lastKnownPosition>0)return lastKnownPosition;
 return Number.isFinite(audio.currentTime)?Math.max(0,audio.currentTime):lastKnownPosition||0;
}
function checkpoint(force=false){
 if(restoring||resetting)return;
 const now=Date.now();if(!force&&now-lastCheckpoint<2000)return;
 lastCheckpoint=now;lastKnownPosition=playbackPosition();
 try{localStorage.setItem(checkpointKey,JSON.stringify({current,time:lastKnownPosition,savedAt:now}));}catch{}
}
function restoreCheckpoint(saved){
 let point=null;try{point=JSON.parse(localStorage.getItem(checkpointKey)||'null');}catch{}
 if(point&&point.current===saved.current&&Number.isFinite(point.time)&&point.time>=0&&point.savedAt>=(saved.savedAt||0))return point.time;
 return Number.isFinite(saved.time)?Math.max(0,saved.time):0;
}
function cancelRecovery(){wantsPlayback=false;interrupted=false;away=false;clearTimeout(resumeTimer);resumeTimer=null;}
const config=()=>({current,queue,sourceQueue,manualNext,manualTail,continuationTail,queueExcluded,continuationMode,queueOrigin,repeat,shuffle,time:playbackPosition(),savedAt:Date.now()});
function save(){if(!db||restoring||resetting)return;clearTimeout(stateTimer);stateTimer=setTimeout(()=>op('settings','put',[config(),'player'],true).catch(()=>{}),125)}
let noticeTimer;function notice(s){clearTimeout(noticeTimer);$('notice').textContent=/^(Library ready|Reading |\d+ added)/.test(s)?'':s;if(s)noticeTimer=setTimeout(()=>{$('notice').textContent='';},3500);}
let albumCoverIndex=null,groupsCache=null,libraryDirty=false,searchRenderTimer=0;
function invalidateLibrary(){albumCoverIndex=null;groupsCache=null;}
function coverFor(song){
 if(!song)return null;if(song.cover)return song.cover;if(song.album==='Unknown album')return null;
 if(!albumCoverIndex){albumCoverIndex=new Map();for(const item of songs)if(item.cover){const k=JSON.stringify([item.artist,item.album]);if(!albumCoverIndex.has(k))albumCoverIndex.set(k,item.cover);}}
 return albumCoverIndex.get(JSON.stringify([song.artist,song.album]))||null;
}
const paintArtURLs=new Map();
function sharedArtURL(cover){let url=paintArtURLs.get(cover);if(!url){url=URL.createObjectURL(cover);paintArtURLs.set(cover,url);artUrls.push(url);}return url;}
function art(song,cls){const cover=coverFor(song),el=create('div',cover?'':'♫',cls);if(cover){const img=create('img');img.alt='';img.src=sharedArtURL(cover);img.loading='lazy';img.decoding='async';el.append(img);}return el;}
function clearArt(){for(const u of artUrls)URL.revokeObjectURL(u);artUrls=[];paintArtURLs.clear()}
let songIndex=new Map();
const byId=id=>songIndex.get(id);
function replaceSongs(items){songs=items.map(s=>repairTitle(s));songIndex=new Map(songs.map(s=>[s.id,s]));invalidateLibrary();}
const label=s=>s?[s.artist,s.album].filter(Boolean).join(' · '):'Choose a song';
function albums(s){return JSON.stringify([s.album,s.artist]);}
function sortSongs(list){
 const k=selection.sort;return [...list].sort((a,b)=>k==='recent'?b.added-a.added:k==='artist'?sort.compare(a.artist,b.artist)||sort.compare(a.title,b.title):k==='album'?sort.compare(a.album,b.album)||sort.compare(a.artist,b.artist)||(Number(a.track)||Infinity)-(Number(b.track)||Infinity)||sort.compare(a.title,b.title):sort.compare(a.title,b.title));
}
const tagKey=x=>String(x||'').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ').trim();
function libraryGroups(){
 if(groupsCache)return groupsCache;
 // Never hide distinct audio merely because metadata happens to match.
 // Only a verified byte-identical or same-entry alias may be combined.
 const representatives=[],versions=new Map(),ids=new Set(songs.map(s=>s.id));
 for(const s of songs)if(!s.duplicateOf||!ids.has(s.duplicateOf)){representatives.push(s);versions.set(s.id,[s]);}
 for(const s of songs)if(s.duplicateOf&&ids.has(s.duplicateOf)){
  let root=byId(s.duplicateOf);const visited=new Set([s.id]);
  while(root?.duplicateOf&&ids.has(root.duplicateOf)&&!visited.has(root.id)){visited.add(root.id);root=byId(root.duplicateOf);}
  if(root&&versions.has(root.id))versions.get(root.id).push(s);
  else {representatives.push(s);versions.set(s.id,[s]);}
 }
 return groupsCache={representatives,versions};
}
// v1.0 keeps the existing library, stats and playback but retires pinned tiles.
try{localStorage.removeItem('music-pins');}catch{}
const groupKey=(kind,s)=>kind==='artist'?tagKey(s.artist):JSON.stringify([tagKey(s.album),tagKey(s.artist)]);
function groupDescriptor(kind,s){return{kind,key:groupKey(kind,s),title:kind==='artist'?s.artist:s.album,subtitle:kind==='artist'?'':s.artist};}
function groupSongs(list,kind){
 const map=new Map();for(const song of list){const key=groupKey(kind,song);if(!map.has(key))map.set(key,[]);map.get(key).push(song);}
 return [...map].map(([key,items])=>({key,items,representative:items.find(s=>s.cover)||items[0]}));
}
function openGroup(kind,key,name){
 selection.view=kind==='artist'?'artists':'albums';selection.detail={kind,key,name};selection.query='';$('search').value='';render();revealPivot(selection.view);window.scrollTo(0,0);animateContent(1,true);
}
function tileCard(desc,s,open){
 const card=create('article',null,'metro-card'),b=button(null,open,'metro-open');
 b.append(art(s,'tile-art'),create('small',desc.kind,'tile-kind'));
 const copy=create('span',null,'tile-caption');copy.append(create('b',desc.title));if(desc.subtitle)copy.append(create('small',desc.subtitle));b.append(copy);card.append(b);return card;
}
// Fisher–Yates remains the uniform permutation primitive. A short recency
// buffer balances the first few *offered* songs on repeated shuffle requests.
const shuffleRecencyKey='music-shuffle-recency-v1',shuffleRecentLimit=48;
let shuffleRecent=[];
try{const x=JSON.parse(localStorage.getItem(shuffleRecencyKey)||'[]');if(Array.isArray(x))shuffleRecent=[...new Set(x.filter(id=>typeof id==='string'))].slice(-shuffleRecentLimit);}catch{}
function rawShuffle(list,rng=Math.random){let q=[...list];for(let i=q.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[q[i],q[j]]=[q[j],q[i]];}return q}
function rememberShuffle(ids){
 const added=[...new Set(ids.filter(id=>typeof id==='string'))],seen=new Set(added);
 shuffleRecent=[...shuffleRecent.filter(id=>!seen.has(id)),...added].slice(-shuffleRecentLimit);
 try{localStorage.setItem(shuffleRecencyKey,JSON.stringify(shuffleRecent));}catch{}
}
function balancedPermutation(list,recent,rng=Math.random){
 const shuffled=rawShuffle([...new Set(list)],rng),ranks=new Map(recent.map((id,i)=>[id,i]));
 if(shuffled.length<2)return shuffled;
 const count=Math.min(8,Math.max(1,Math.floor(shuffled.length/3)));
 // Fresh tracks first, then least recently offered. Sorting only the prefix
 // selection is deliberate: the remaining order stays uniformly randomized.
 const front=shuffled.slice().sort((a,b)=>(ranks.get(a)??-1)-(ranks.get(b)??-1)).slice(0,count);
 const selected=new Set(front);return [...rawShuffle(front,rng),...shuffled.filter(id=>!selected.has(id))];
}
function shuffleList(list){
 const q=balancedPermutation(list,shuffleRecent);
 if(q.length)rememberShuffle(q.slice(0,Math.min(8,Math.max(1,Math.floor(q.length/3)))));
 return q;
}
const shuffleOptions=new Set([0,10,20,30,50,100]);
let shuffleWindow=30;
try{const value=localStorage.getItem('music-shuffle-window');if(value!==null&&shuffleOptions.has(Number(value)))shuffleWindow=Number(value);}catch{}
function nearbyShuffle(ids,anchor,rankSource=sourceQueue){
 if(!shuffleWindow||ids.length<=shuffleWindow)return shuffleList(ids);
 const rank=new Map(rankSource.map((id,index)=>[id,index]));
 let pivot=rank.get(anchor);
 if(pivot==null){
  const at=queue.indexOf(anchor);
  for(let i=at-1;i>=0&&pivot==null;i--)pivot=rank.get(queue[i]);
  if(pivot==null)pivot=rank.get(ids[0])??0;
 }
 // Distance is measured in the original active search/sort list, not randomized order.
 // Shuffle the nearest unplayed group, then progressively more distant groups.
 const ordered=[...ids].sort((a,b)=>Math.abs((rank.get(a)??Infinity)-pivot)-Math.abs((rank.get(b)??Infinity)-pivot)||(rank.get(a)??Infinity)-(rank.get(b)??Infinity));
 const out=[];for(let i=0;i<ordered.length;i+=shuffleWindow)out.push(...(i===0?shuffleList:rawShuffle)(ordered.slice(i,i+shuffleWindow)));
 return out;
}
let listLimit=80,listKey='',listObserver=null;
function pageMore(box,total){
 if(total<=listLimit)return;
 const load=()=>{listObserver?.disconnect();listObserver=null;const y=window.scrollY;listLimit+=80;render();window.scrollTo(0,y);};
 const more=create('div',null,'list-sentinel');more.setAttribute('aria-hidden','true');box.append(more);
 if('IntersectionObserver'in window){listObserver=new IntersectionObserver(entries=>{if(entries[0]?.isIntersecting)load();},{rootMargin:'230px'});listObserver.observe(more);}else{listLimit=total;queueMicrotask(()=>{render();});}
}
function browseContext(){
 const q=selection.query.trim().toLowerCase(),matches=s=>!q||[s.title,s.artist,s.album,s.name,s.path?.join('/')].some(t=>String(t||'').toLowerCase().includes(q));
 const {representatives,versions}=libraryGroups();
 let list=sortSongs(representatives.filter(s=>matches(s)||(versions.get(s.id)||[]).some(matches)));
 if(selection.detail){
  const {kind,key}=selection.detail;list=list.filter(s=>groupKey(kind,s)===key);
  if(kind==='album'&&selection.sort==='title')list.sort((a,b)=>(a.track||Infinity)-(b.track||Infinity)||sort.compare(a.title,b.title));
 }
 return {list,versions,origin:selection.query.trim()?'“'+selection.query.trim()+'”':selection.detail?.name||'Library'};
}
function render(){
 if(playerOpened){libraryDirty=true;return;}
 listObserver?.disconnect();listObserver=null;
 const key=JSON.stringify([selection.view,selection.detail?.key,selection.query,selection.sort]);if(key!==listKey){listKey=key;listLimit=80;}
 clearArt();const box=$('content');box.replaceChildren();
 for(const b of $('pivots').children)b.dataset.view===selection.view?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');
 document.querySelector('.toolbar').hidden=selection.view==='stats';
 if(selection.view==='stats'){renderStats(box);renderPlayer();return;}
 const {list,versions}=browseContext();
 if(!songs.length){const x=create('section',null,'empty');x.append(create('h2','Your music, here.'));x.append(button('Choose music folder',()=>libraryDialog.showModal(),'home-shortcut'));box.append(x);renderPlayer();return;}
 if(selection.detail){
  const {kind,key,name}=selection.detail;
  box.append(button('← '+selection.view,()=>{selection.detail=null;render();animateContent(-1,true);},'detail-back'));
  const heading=create('div',null,'detail-heading');heading.append(create('h2',name));box.append(heading);
  if(list.length){const shuffleGroup=button('⤨ Shuffle',()=>startGroupShuffle(list,name),'dialog-primary');shuffleGroup.setAttribute('aria-label','Shuffle '+name);shuffleGroup.style.margin='0 0 12px';box.append(shuffleGroup);}
 }else if(selection.view==='artists'||selection.view==='albums'){
  const kind=selection.view==='artists'?'artist':'album',groups=groupSongs(list,kind);
  groups.sort((a,b)=>sort.compare(kind==='artist'?a.representative.artist:a.representative.album,kind==='artist'?b.representative.artist:b.representative.album));
  const grid=create('div',null,'metro-grid');
  for(const g of groups.slice(0,listLimit)){
   const p=groupDescriptor(kind,g.representative);grid.append(tileCard(p,g.representative,()=>openGroup(kind,g.key,p.title)));
  }box.append(grid);pageMore(box,groups.length);if(!groups.length)box.append(create('p','No matching music.','empty'));renderPlayer();return;
 }
 if(list.length){const group=create('div');for(const s of list.slice(0,listLimit)){
  const variants=versions.get(s.id)||[],row=create('div',null,'row'),b=button(null,()=>{if(Date.now()<rowClickBlockedUntil)return;startQueue(s.id,list);});
  row.dataset.track=s.id;row.playableIds=new Set(variants.map(x=>x.id));row.classList.toggle('active',row.playableIds.has(current)||s.id===current);
  const info=create('span');info.append(create('b',s.title),create('small',label(s)));if(s.titleDamaged)b.title='Title tag unreadable; using filename or track number';b.append(art(s,'row-art'),info,equalizer());row.append(b);
  const hint=create('span','＋ play next','swipe-hint');hint.hidden=true;row.append(hint);b.addEventListener('keydown',e=>{if(e.shiftKey&&e.key==='Enter'){e.preventDefault();addPlayNext(s.id);}else if(e.altKey&&e.key==='Enter'){e.preventDefault();addToQueue(s.id);}});
  group.append(row);
 }box.append(group);pageMore(box,list.length);}
 else box.append(create('p','No matching music.','empty'));
 renderPlayer();
}
const icons={
  play:'<path d="M8 4L20 12 8 20Z"/>',pause:'<path d="M7 4h4v16H7zM14 4h4v16h-4z"/>',
  previous:'<path d="M5 5v14M19 5L8 12l11 7z"/>',next:'<path d="M19 5v14M5 5l11 7-11 7z"/>',
  shuffle:'<path d="M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c2 0 4-3 6-6s4-6 6-6h3m-4-4 4 4-4 4"/>',
  repeat:'<path d="M19 10V7a3 3 0 0 0-3-3H6m3-3L6 4l3 3M5 14v3a3 3 0 0 0 3 3h10m-3-3 3 3-3 3"/>',
  repeatStop:'<path d="M19 10V7a3 3 0 0 0-3-3H6m3-3L6 4l3 3M5 14v3a3 3 0 0 0 3 3h10m-3-3 3 3-3 3M3 3l18 18"/>',
  repeatOne:'<path d="M19 10V7a3 3 0 0 0-3-3H6m3-3L6 4l3 3M5 14v3a3 3 0 0 0 3 3h10m-3-3 3 3-3 3M11 10l2-1v6"/>',
  close:'<path d="M19 12H5m6-6-6 6 6 6"/>'
};
function setIcon(id,key){const b=$(id);if(b.dataset.icon!==key){b.dataset.icon=key;b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24">'+icons[key]+'</svg>';}}
for(const id of ['previous','next','shuffle'])setIcon(id,id);setIcon('close-player','close');
let underlyingScroll=0,playerOpened=false,historyClosing=false,queueArtUrls=[],dockFrame=0;
// The transport is a single native sticky element. Scrolling never moves DOM
// nodes, changes the cover height, or resets the active scroll position.
let compactActive=false;
function setCompact(active){
 if(active===compactActive)return;
 compactActive=active;
 $('player').classList.toggle('compact-active',active);
}
function returnToCover(){
 const player=$('player');
 player.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
function updateCompactMotion(){
 dockFrame=0;
 if(!playerOpened)return;
 const face=$('player').querySelector('.player-face'),heading=$('expanded-heading');
 // Stable geometry: compact changes only the items inside the fixed-height dock.
 const distance=face.getBoundingClientRect().bottom-heading.getBoundingClientRect().bottom;
 setCompact(compactActive?distance<3:distance<=0);
}
function requestCompactMotion(){if(playerOpened&&!dockFrame)dockFrame=requestAnimationFrame(updateCompactMotion);}
$('player').addEventListener('scroll',requestCompactMotion,{passive:true});
window.addEventListener('resize',requestCompactMotion,{passive:true});
window.addEventListener('resize',()=>{const p=$('playing').firstChild.querySelector('.lyrics-panel.timed');if(p){p.style.setProperty('--cover-h',$('playing').firstChild.clientHeight+'px');lyricActive=-2;updateSyncedLyrics();}},{passive:true});

function expandPlayer(open,{fromHistory=false}={}){
 if(open===playerOpened||open&&historyClosing)return;
 playerOpened=open;
 if(open){
  underlyingScroll=window.scrollY;
  document.documentElement.classList.add('player-open');document.body.style.top=-underlyingScroll+'px';
  if(!fromHistory)window.history.pushState({...window.history.state,musicNowPlaying:true},'');
 }else{
  releaseCoverGesture();hideGesture();document.documentElement.classList.remove('player-open');document.body.style.top='';
  window.scrollTo(0,underlyingScroll);
  if(!fromHistory&&window.history.state?.musicNowPlaying){historyClosing=true;window.history.back();}
 }
 $('player').classList.toggle('expanded',open);$('expanded-heading').hidden=!open;$('upNext').hidden=!open;
 $('playing').setAttribute('aria-expanded',String(open));$('playing').setAttribute('role',open?'group':'button');$('playing').tabIndex=open?-1:0;$('playing').setAttribute('aria-label',open?'Now playing':'Open now playing');
 if(!open)setCompact(false);
 updateNowEditMenu();if(open){historyFolded=true;queuePriorShown=30;syncDock();if($('notice').textContent.startsWith('Play next:'))notice('');$('player').scrollTop=0;updateCompactMotion();renderQueue();syncLyricsUI();$('close-player').focus({preventScroll:true});}
 else {if(libraryDirty){libraryDirty=false;render();}if(dockFrame)cancelAnimationFrame(dockFrame);dockFrame=0;clearQueueArt();concealLyrics();$('playing').focus({preventScroll:true});}
 if(!open)animateElement($('player'),[{transform:'translateY(12px)'},{transform:'translateY(0)'}],160);
}
window.addEventListener('popstate',e=>{if(historyClosing){historyClosing=false;return;}if(playerOpened&&!e.state?.musicNowPlaying)expandPlayer(false,{fromHistory:true});else if(!playerOpened&&e.state?.musicNowPlaying&&current)expandPlayer(true,{fromHistory:true});});
$('playing').onclick=()=>{if(current&&!playerOpened&&Date.now()>miniClickBlockedUntil)expandPlayer(true);};$('playing').onkeydown=e=>{if(e.target===$('playing')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();$('playing').click();}};$('close-player').onclick=()=>expandPlayer(false);
function updateNowEditMenu(){
 const song=byId(current);
 $('nowEditMenu').hidden=!(playerOpened&&song);
 $('artistMini').textContent=song?.artist||'Choose a song';
 const expanded=!!(playerOpened&&song);
 $('artistMini').hidden=expanded;$('nowContext').hidden=!expanded;
 if(expanded){
  const artist=song.artist||'Unknown artist',album=song.album||'Unknown album';
  $('nowArtist').textContent=artist;$('nowAlbum').textContent=album;
  $('nowArtist').disabled=artist==='Unknown artist';$('nowAlbum').disabled=album==='Unknown album';
  $('nowArtist').setAttribute('aria-label','Open artist: '+artist);
  $('nowAlbum').setAttribute('aria-label','Open album: '+album);
 }
}
function openNowPlayingGroup(kind){
 const s=byId(current);if(!s||!playerOpened)return;
 const desc=groupDescriptor(kind,s);if(!desc.title||desc.title==='Unknown artist'||desc.title==='Unknown album')return;
 expandPlayer(false);
 openGroup(kind,desc.key,desc.title);
 // The new group is the active source immediately, not only after a search or choice.
 chooseContinuation('source',{keepShuffle:true});
}
$('nowArtist').onclick=e=>{e.stopPropagation();openNowPlayingGroup('artist')};
$('nowAlbum').onclick=e=>{e.stopPropagation();openNowPlayingGroup('album')};
$('nowEditMenu').onclick=e=>{e.stopPropagation();if(playerOpened&&current&&!$('metadataDialog').open)void openMetadataEditor(current);};
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if($('metadataDialog').open||$('libraryDialog').open)return;if(playerOpened)expandPlayer(false)});
 
const queuePaintArt=new Map();
function clearQueueArt(){for(const url of queueArtUrls)URL.revokeObjectURL(url);queueArtUrls=[];queuePaintArt.clear();}
function queueArt(s){const el=create('div','♫','row-art'),cover=coverFor(s);if(cover){el.textContent='';const img=create('img');img.alt='';let url=queuePaintArt.get(cover);if(!url){url=URL.createObjectURL(cover);queuePaintArt.set(cover,url);queueArtUrls.push(url);}img.src=url;img.loading='lazy';img.decoding='async';el.append(img);}return el;}
let queueShown=60,queuePriorShown=30,historyFolded=true,queueObserver=null;
function renderQueue(){
 queueObserver?.disconnect();queueObserver=null;if(!playerOpened)return;
 const box=$('queueTracks'),scroll=$('player').scrollTop;box.replaceChildren();clearQueueArt();
 const at=queue.indexOf(current),up=queue.slice(Math.max(0,at+1)).filter(id=>byId(id)),past=at>0?queue.slice(0,at).filter(id=>byId(id)):[];
 const earlier=historyFolded?[]:past.slice(Math.max(0,past.length-queuePriorShown));
 const ids=[...earlier,...(current?[current]:[]),...up.slice(0,queueShown)];
 if(past.length){
  const togglePast=button('previously played ('+past.length+') '+(historyFolded?'⌄':'⌃'),()=>{historyFolded=!historyFolded;queuePriorShown=30;renderQueue();},'queue-earlier history-fold');
  togglePast.setAttribute('aria-expanded',String(!historyFolded));box.append(togglePast);
  if(!historyFolded&&past.length>earlier.length)box.append(button('Show earlier songs',()=>{queuePriorShown+=60;renderQueue();},'queue-earlier'));
 }
 let lastGroup=null,addedChoices=false;
 const choices=()=>{
  const el=create('div',null,'queue-choices');
  for(const [mode,title] of [['source','next'],['nearby','nearby'],['random','nuts']]){
   const choice=button(title,()=>chooseContinuation(mode),'queue-choice');
   choice.setAttribute('aria-pressed',String(continuationMode===mode));
   choice.title=mode==='source'?'Continue from '+queueOrigin:mode==='nearby'?'Nearby tracks in the library order':'Whole library, balanced to avoid repeated shuffle picks';
   el.append(choice);
  }
  box.append(el);addedChoices=true;
 };
 for(const id of ids){const song=byId(id);if(!song)continue;
  const manual=manualNext.includes(id)||manualTail.includes(id);
  const group=id===current?'current':earlier.includes(id)?'past':manual?'manual':continuationTail.includes(id)&&continuationMode!=='source'?'continued':'automatic';
  if(!addedChoices&&(group==='automatic'||group==='continued'))choices();
  if(group!==lastGroup&&['manual','automatic','continued'].includes(group)){
   const title=group==='manual'?'added to queue':group==='continued'?(continuationMode==='nearby'?'nearby tracks':'random tracks'):'from '+queueOrigin;
   box.append(create('div',title,'queue-divider'));
  }
  lastGroup=group;
  const wrap=create('div',null,'queue-gesture-row');wrap.dataset.track=id;
  const row=button(null,()=>{if(Date.now()>rowClickBlockedUntil&&id!==current)void play(id,{jumpAhead:true});},'queue-row'+(id===current?' current':group==='past'?' past':''));
  const copy=create('span');copy.append(create('b',song.title),create('small',song.artist));
  row.append(queueArt(song),copy);row.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.shiftKey){e.preventDefault();addPlayNext(id);}else if(e.key==='Enter'&&e.altKey){e.preventDefault();addToQueue(id);}});
  if(id===current){row.setAttribute('aria-current','true');row.append(equalizer());}
  wrap.append(row);
  if(group!=='past'&&group!=='current'){
   const remove=button('×',()=>removeFromQueue(id),'queue-remove');remove.setAttribute('aria-label','Remove '+song.title+' from queue');wrap.append(remove);
  }
  const hint=create('span','Play next','queue-swipe-hint');hint.hidden=true;wrap.append(hint);box.append(wrap);
 }
 if(!addedChoices)choices();
 if(up.length>queueShown){
  const sentinel=create('div',null,'list-sentinel');sentinel.setAttribute('aria-hidden','true');box.append(sentinel);
  if('IntersectionObserver'in window){queueObserver=new IntersectionObserver(entries=>{if(entries[0]?.isIntersecting){queueObserver?.disconnect();queueObserver=null;queueShown+=60;renderQueue();}},{root:$('player'),rootMargin:'240px'});queueObserver.observe(sentinel);}else{queueShown=up.length;queueMicrotask(renderQueue);}
 }
 if(!up.length)box.append(create('p','No more songs in this queue.','dialog-muted'));
 $('player').scrollTop=scroll;
}

function startQueue(id,list,origin=null){
 const ids=[...new Set(list.map(s=>s.id))],at=ids.indexOf(id);
 sourceQueue=ids;manualNext=[];manualTail=[];continuationTail=[];queueExcluded=[];continuationMode='source';history=[];queueOrigin=origin||selection.detail?.name||(selection.query.trim()?'“'+selection.query.trim()+'”':'Library');
 const rest=ids.slice(at+1).concat(ids.slice(0,at));queue=[id,...(shuffle?nearbyShuffle(rest,id):rest)];
 queueShown=60;queuePriorShown=30;historyFolded=true;void play(id);
}
function startGroupShuffle(list,origin){
 const ids=[...new Set(list.map(s=>s.id))];if(!ids.length)return;
 sourceQueue=ids;manualNext=[];manualTail=[];continuationTail=[];queueExcluded=[];continuationMode='source';history=[];queueOrigin=origin;shuffle=true;
 queue=shuffleList(ids);queueShown=60;queuePriorShown=30;historyFolded=true;void play(queue[0]);
}
function addPlayNext(id){
 const anchor=pendingTrack||current;
 if(id===anchor){notice('Already playing');return;}
 queueExcluded=queueExcluded.filter(x=>x!==id);
 if(!anchor){startQueue(id,[byId(id)]);return;}
 // A manually inserted track moves from its old position into the FIFO priority block.
 queue=queue.filter(x=>x!==id);manualTail=manualTail.filter(x=>x!==id);continuationTail=continuationTail.filter(x=>x!==id);
 if(!queue.includes(anchor))queue.unshift(anchor);
 manualNext=manualNext.filter(x=>x!==id&&queue.includes(x));manualNext.push(id);queue.push(id);
 normalizeManualQueue(anchor);
 prepared=null;prepareNext();save();renderQueue();notice('Play next: '+byId(id)?.title);
}
function addToQueue(id){
 const anchor=pendingTrack||current;if(!byId(id))return;
 if(id===anchor){notice('Already playing');return;}
 queueExcluded=queueExcluded.filter(x=>x!==id);
 if(!anchor){startQueue(id,[byId(id)]);return;}
 queue=queue.filter(x=>x!==id);manualNext=manualNext.filter(x=>x!==id);continuationTail=continuationTail.filter(x=>x!==id);manualTail=manualTail.filter(x=>x!==id);
 if(!queue.includes(anchor))queue.unshift(anchor);manualTail.push(id);queue.push(id);normalizeManualQueue(anchor);
 prepared=null;prepareNext();save();renderQueue();notice('Added to queue: '+byId(id)?.title);
}
function removeFromQueue(id){
 if(id===current||id===pendingTrack)return;
 if(!queueExcluded.includes(id))queueExcluded.push(id);
 queue=queue.filter(x=>x!==id);manualNext=manualNext.filter(x=>x!==id);manualTail=manualTail.filter(x=>x!==id);continuationTail=continuationTail.filter(x=>x!==id);
 prepared=null;prepareNext();save();renderQueue();
}
function normalizeManualQueue(anchor=current){
 const at=queue.indexOf(anchor);if(at<0)return;
 const head=queue.slice(0,at+1),rest=queue.slice(at+1),future=new Set(rest);
 const priority=manualNext.filter(id=>future.has(id)),added=manualTail.filter(id=>future.has(id)&&!priority.includes(id));
 const manual=new Set([...priority,...added]);queue=[...head,...priority,...added,...rest.filter(id=>!manual.has(id))];
}
function chooseContinuation(mode,{keepShuffle=false}={}){
 if(!['source','nearby','random'].includes(mode))return;
 const anchor=pendingTrack||current,at=queue.indexOf(anchor);if(at<0)return;
 normalizeManualQueue(anchor);
 const head=queue.slice(0,at+1),rest=queue.slice(at+1),priority=rest.filter(id=>manualNext.includes(id)),added=rest.filter(id=>manualTail.includes(id));
 const occupied=new Set([...head,...priority,...added,...queueExcluded]),library=sortSongs(libraryGroups().representatives).map(s=>s.id);
 if(mode==='source'&&selection.view!=='stats'){const browse=browseContext();sourceQueue=browse.list.map(s=>s.id);queueOrigin=browse.origin;}
 const pool=(mode==='source'?sourceQueue:library).filter(id=>byId(id)&&!occupied.has(id));
  const shuffled=!keepShuffle||shuffle||mode!=='source';
 const ordered=mode==='source'&&!shuffled?sourceQueue.slice(sourceQueue.indexOf(anchor)+1).concat(sourceQueue.slice(0,Math.max(0,sourceQueue.indexOf(anchor)))).filter(id=>pool.includes(id)):pool;
 const tail=mode==='random'?shuffleList(pool):mode==='nearby'?nearbyShuffle(pool,anchor,library):shuffled?nearbyShuffle(pool,anchor,sourceQueue):ordered;
 shuffle=shuffled;renderPlayer();
 continuationMode=mode;continuationTail=tail;queue=[...head,...priority,...added,...tail];
 queueShown=60;prepared=null;prepareNext();save();renderQueue();
}
function reorderFuture(){
 const anchor=pendingTrack||current,at=queue.indexOf(anchor);
 if(at>=0){normalizeManualQueue(anchor);const head=queue.slice(0,at+1),rest=queue.slice(at+1),priority=rest.filter(id=>manualNext.includes(id)),added=rest.filter(id=>manualTail.includes(id)),continued=rest.filter(id=>continuationTail.includes(id)&&!manualNext.includes(id)&&!manualTail.includes(id)),base=rest.filter(id=>!manualNext.includes(id)&&!manualTail.includes(id)&&!continuationTail.includes(id));
  const ordered=shuffle?nearbyShuffle(base,anchor):base.sort((a,b)=>sourceQueue.indexOf(a)-sourceQueue.indexOf(b));
  const reshuffled=shuffle&&continued.length?(continuationMode==='random'?shuffleList(continued):continuationMode==='nearby'?nearbyShuffle(continued,anchor,sortSongs(libraryGroups().representatives).map(s=>s.id)):nearbyShuffle(continued,anchor,sourceQueue)):continued;queue=[...head,...priority,...added,...ordered,...reshuffled];}
 prepared=null;prepareNext();renderPlayer();renderQueue();save();
}
function setShuffle(){shuffle=!shuffle;reorderFuture();}
function showShuffleSetting(){
 $('shuffleWindow').value=String(shuffleWindow);
 
}
$('shuffleWindow').onchange=e=>{const n=Number(e.target.value);if(!shuffleOptions.has(n))return;shuffleWindow=n;try{localStorage.setItem('music-shuffle-window',String(n));}catch{}showShuffleSetting();if(shuffle)reorderFuture();};
showShuffleSetting();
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

let lyricTrack=null,lyricValue=null,lyricOpen=false,lyricActive=-1,lyricsUserAt=0,lyricsTimeline=null,lyricsTimelineSource=null,lyricsLastTime=null;
function concealLyrics(){
 lyricOpen=false;lyricActive=-1;lyricsTimeline=null;lyricsTimelineSource=null;lyricsLastTime=null;const spot=$('playing').firstChild;
 spot.classList.remove('lyrics-open');spot.querySelector('.lyrics-panel')?.remove();spot.querySelector('.lyrics-gap')?.remove();spot.querySelector('.lyrics-toggle')?.remove();
}
function clearLyrics(){concealLyrics();lyricTrack=null;lyricValue=null;}
function lyricContent(){
 if(!lyricValue)return null;
 const panel=create('div',null,'lyrics-panel');panel.setAttribute('role','region');panel.setAttribute('aria-label','Embedded lyrics');panel.tabIndex=0;
 if(lyricValue.synced?.length){
 panel.classList.add('timed');panel.style.setProperty('--cover-h',$('playing').firstChild.clientHeight+'px');
 const leadAgent=lyricValue.synced.find(l=>l.agent&&l.role!=='x-bg')?.agent;
 for(const [i,line] of lyricValue.synced.entries()){
 if(isGapCue(line.text)){const marker=create('span');marker.hidden=true;marker.dataset.lyricIndex=String(i);panel.append(marker);continue;}
 const e=button(null,event=>{if(Date.now()-lyricsGestureAt<350)return;
 const rect=$('playing').firstChild.getBoundingClientRect(),x=(event.clientX-rect.left)/rect.width;
 if(event.detail>0&&(x<.34||x>.66))return;
 lyricsUserAt=0;audio.currentTime=Math.min(audio.duration||line.time,line.time);lyricActive=-2;updateSyncedLyrics();},'lyric-line');
 e.dataset.lyricIndex=String(i);
 if(line.agent){e.dataset.agent=line.agent;if(leadAgent&&line.agent!==leadAgent)e.classList.add('vocal-other');}
 if(line.role){e.dataset.role=line.role;if(line.role==='x-bg')e.classList.add('vocal-backing');}
 e.setAttribute('aria-label',(line.role==='x-bg'?'Backing vocal: ':line.agent?'Vocalist '+line.agent+': ':'')+(line.text||'Instrumental'));
 if(line.words?.length){e.classList.add('has-words');for(const w of line.words){const part=create('span',w.text,'lyric-word');if(w.time!=null)part.dataset.wordTime=String(w.time);if(w.end!=null)part.dataset.wordEnd=String(w.end);e.append(part);}}
 else e.textContent=line.text||'♪';
 panel.append(e);}
 }
 
 else {panel.append(create('div',lyricValue.plain,'lyrics-plain'));}
 panel.addEventListener('touchmove',()=>{lyricsUserAt=Date.now();updateSyncedLyrics();},{passive:true});
 panel.addEventListener('wheel',()=>{lyricsUserAt=Date.now();updateSyncedLyrics();},{passive:true});
 panel.addEventListener('click',e=>e.stopPropagation());return panel;
}
function syncLyricsUI(){
 const spot=$('playing').firstChild;
 if(!playerOpened||lyricTrack!==current||!lyricValue||(!lyricValue.plain&&!lyricValue.synced?.length)){
  spot.classList.remove('lyrics-open');spot.querySelector('.lyrics-panel')?.remove();spot.querySelector('.lyrics-gap')?.remove();spot.querySelector('.lyrics-toggle')?.remove();return;
 }
 let toggle=spot.querySelector('.lyrics-toggle');
 if(!toggle){
  toggle=button(null,()=>{lyricOpen=!lyricOpen;lyricActive=-1;lyricsUserAt=0;syncLyricsUI();updateSyncedLyrics();},'lyrics-toggle');
  toggle.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 7h12M6 12h12M6 17h8"/></svg>';
  toggle.addEventListener('click',e=>e.stopPropagation());
  spot.append(toggle);
 }
 toggle.setAttribute('aria-label',lyricOpen?'Hide lyrics':'Show lyrics');toggle.setAttribute('aria-pressed',String(lyricOpen));
 let panel=spot.querySelector('.lyrics-panel');
 if(lyricOpen&&!panel){panel=lyricContent();spot.insertBefore(panel,toggle);lyricActive=-2;}
 if(!lyricOpen&&panel)panel.remove();
 let gap=spot.querySelector('.lyrics-gap');
 if(lyricOpen&&lyricValue.synced?.length&&!gap){
  gap=create('div',null,'lyrics-gap');gap.hidden=true;gap.setAttribute('role','status');gap.setAttribute('aria-label','No lyric cue');
  for(let i=0;i<3;i++){const dot=create('i');dot.setAttribute('aria-hidden','true');gap.append(dot);}spot.insertBefore(gap,toggle);
 }
 if((!lyricOpen||!lyricValue.synced?.length)&&gap)gap.remove();
 spot.classList.toggle('lyrics-open',lyricOpen);
 if(lyricOpen&&lyricValue?.synced?.length&&!audio.paused&&!wordFrame)wordFrame=requestAnimationFrame(animateWords);
}
let lyricsGestureAt=0,lyricsScrollResume=false,wordFrame=0;
function updateWordInk(row,l,t){
 if(!row||!l?.words?.length)return;
 let cached=row._lyricFragments;
 if(!cached){const spans=[...row.querySelectorAll('.lyric-word')];let next=null;const ends=new Array(l.words.length);
  for(let k=l.words.length-1;k>=0;k--){const w=l.words[k];ends[k]=w.end??next??l.end??null;if(w.time!=null)next=w.time;}
  cached=row._lyricFragments={spans,ends};
 }
 const {spans,ends}=cached;
 for(let k=0;k<l.words.length;k++){
  const w=l.words[k],part=spans[k];if(!part)continue;
  const start=w.time;
  // The following fragment is considered only within this singer's row.
  // Explicit end always wins, including sustained notes across other cues.
  const end=ends[k];
  const done=start===null||start<=t&&(end==null||end<=t);
  const active=start!=null&&start<=t&&end!=null&&end>t;
  part.classList.toggle('word-done',done);part.classList.toggle('word-current',active);
  if(active)part.style.setProperty('--word-fill',(Math.max(0,Math.min(1,(t-start)/(end-start)))*100).toFixed(1)+'%');
 }
}
function updateSyncedLyrics(){
 if(!lyricOpen||!lyricValue?.synced?.length)return;
 const spot=$('playing').firstChild,panel=spot.querySelector('.lyrics-panel.timed'),gapDots=spot.querySelector('.lyrics-gap');if(!panel)return;
 const lines=lyricValue.synced,t=audio.currentTime;
 const seekJump=audio.seeking||lyricsLastTime==null||Math.abs(t-lyricsLastTime)>1.8;lyricsLastTime=t;if(audio.seeking)lyricsUserAt=0;
 if(lyricsTimelineSource!==lines){lyricsTimelineSource=lines;lyricsTimeline=buildLyricTimeline(lines);lyricActive=-2;}
 const state=lyricStateAt(lyricsTimeline,t,Number.isFinite(audio.duration)?audio.duration:undefined),active=state.active;
 const anchor=active.at(-1)??(state.showDots&&state.upcoming>=0?state.upcoming:state.previous>=0?state.previous:state.upcoming);
 const key=active.length?'a:'+active.join(','):'gap:'+anchor+':'+state.showDots;
 const manual=Date.now()-lyricsUserAt<5000,rows=panel.children;
 if(gapDots){
  const show=state.showDots&&!manual;gapDots.hidden=!show;panel.classList.toggle('is-gap',show);
  if(show){const progress=state.upcoming>=0?state.gapProgress:null;gapDots.dataset.progress=progress==null?'outro':String(progress.toFixed(3));
   [...gapDots.children].forEach((dot,i)=>{const fill=progress==null?.45:Math.max(0,Math.min(1,progress*3-i));dot.style.setProperty('--dot-fill',(fill*100).toFixed(1)+'%');});
  }
 }
 if(key!==lyricActive||(lyricsScrollResume&&!manual)){
  lyricActive=key;lyricsScrollResume=manual;
  const set=new Set(active);
  [...rows].forEach((row,k)=>{row.classList.toggle('lyric-active',set.has(k));row.classList.toggle('lyric-adjacent',!set.has(k)&&Math.abs(k-anchor)<=1);if(set.has(k))row.setAttribute('aria-current','true');else row.removeAttribute('aria-current')});
  const last=rows[anchor],first=active.length?rows[active[0]]:last;
  if(last&&first&&!coverGesture&&!manual){
   let center=last.offsetTop+last.offsetHeight/2;
   if(active.length>1&&last.offsetTop+last.offsetHeight-first.offsetTop<panel.clientHeight*.76)center=(first.offsetTop+last.offsetTop+last.offsetHeight)/2;
   const y=panel.clientHeight*(state.showDots?(state.upcoming>=0?.72:.28):.5);
   panel.scrollTo({top:Math.max(0,center-y),behavior:seekJump||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
 }else if(manual)lyricsScrollResume=true;
 for(const i of active)updateWordInk(rows[i],lines[i],t);
}
function animateWords(){wordFrame=0;if(!audio.paused&&lyricOpen&&lyricValue?.synced?.length){updateSyncedLyrics();wordFrame=requestAnimationFrame(animateWords)}}
audio.addEventListener('play',()=>{if(!wordFrame&&lyricOpen&&lyricValue?.synced?.length)wordFrame=requestAnimationFrame(animateWords)});
audio.addEventListener('pause',()=>{if(wordFrame)cancelAnimationFrame(wordFrame);wordFrame=0;updateSyncedLyrics()});
const timedLyricsKey=id=>'timed-lyrics:'+id;
function showCurrentLyrics(value,open=lyricOpen){
 lyricValue=value;lyricOpen=!!open;lyricActive=-2;lyricsUserAt=0;lyricsTimelineSource=null;lyricsLastTime=null;
 $('playing').firstChild.querySelector('.lyrics-panel')?.remove();syncLyricsUI();updateSyncedLyrics();
}
function loadCurrentLyrics(song,file,seq){
 clearLyrics();lyricTrack=song.id;
 const fileFinger=signature(file);
 const known=Object.prototype.hasOwnProperty.call(song,'lyrics')&&(!song.finger||fileFinger===song.finger);
 if(known){lyricValue=song.lyrics;syncLyricsUI();}
 void (async()=>{
  const side=await op('settings','get',[timedLyricsKey(song.id)]).catch(()=>null);
  if(epoch!==seq||current!==song.id)return;
  if(side?.finger===fileFinger&&side.value?.synced?.length){showCurrentLyrics(side.value);return;}
  if(!known){const value=await readLyrics(file);if(epoch===seq&&current===song.id)showCurrentLyrics(value);}
 })().catch(()=>{});
}
let dockArtId=null,dockArtCover=null;
function syncDock(){
 const s=byId(current),cover=coverFor(s);
 $('dockCurrent').textContent=s?.title||'Nothing playing';$('dockArtist').textContent=s?.artist||'';
 if(dockArtId!==s?.id||dockArtCover!==cover){dockArtId=s?.id;dockArtCover=cover;const spot=$('dockArt');spot.textContent='♫';if(cover){const img=create('img');img.alt='';const url=URL.createObjectURL(cover);img.src=url;img.onload=img.onerror=()=>URL.revokeObjectURL(url);spot.replaceChildren(img);}}
}
$('dock-track').onclick=returnToCover;
function renderPlayer(){const s=byId(current);const visible=!!(s||pendingTrack);$('player').hidden=!visible;document.documentElement.classList.toggle('mini-visible',visible);document.documentElement.classList.toggle('audio-active',!!s&&!audio.paused&&!audio.ended);$('current').textContent=s?.title||'Nothing playing';updateNowEditMenu();$('playing').setAttribute('aria-disabled',String(!s));setIcon('toggle',audio.paused?'play':'pause');$('toggle').setAttribute('aria-label',audio.paused?'Play':'Pause');$('shuffle').setAttribute('aria-pressed',String(shuffle));$('repeat').setAttribute('aria-pressed',String(!!repeat));setIcon('repeat',repeat===3?'repeatStop':repeat===2?'repeatOne':'repeat');$('repeat').setAttribute('aria-label',['Repeat off','Repeat all','Repeat one','Stop after current song'][repeat]);$('repeat').title=['Repeat off','Repeat all','Repeat one','Stop after current song'][repeat];const spot=$('playing').firstChild,cover=coverFor(s);if(nowArt!==s?.id||nowCover!==cover){nowArt=s?.id;nowCover=cover;if(s&&(sessionTrack!==s.id||sessionCover!==cover))setSession(s);spot.replaceChildren();if(cover){const img=create('img');img.alt='';img.src=URL.createObjectURL(cover);img.onload=()=>{URL.revokeObjectURL(img.src);animateElement(img,[{opacity:.25},{opacity:1}],210)};img.onerror=()=>{URL.revokeObjectURL(img.src);if(nowArt===s?.id){spot.textContent='♫';syncLyricsUI();}};spot.append(img);}else spot.textContent='♫';}syncLyricsUI();syncDock();}
function setSession(song){
 const generation=++sessionGeneration,cover=coverFor(song),prior=sessionArtUrl;sessionTrack=song.id;sessionCover=cover;
 palette=null;applyPalette();sessionArtUrl=cover?URL.createObjectURL(cover):null;
 const meta={title:song.title,artist:song.artist,album:song.album};
 if(media&&typeof MediaMetadata!=='undefined'){
   media.metadata=new MediaMetadata({...meta,artwork:sessionArtUrl?[{src:sessionArtUrl,type:cover.type}]:[{src:new URL('./icon-512.png?v=1.1',location.href).href,sizes:'512x512',type:'image/png'}]});
 }
 if(prior)URL.revokeObjectURL(prior);
 if(cover)void prepareArtwork(cover,generation).then(data=>{
   if(!data||generation!==sessionGeneration)return;
   if(media&&typeof MediaMetadata!=='undefined')media.metadata=new MediaMetadata({...meta,artwork:[{src:data,sizes:'512x512',type:'image/jpeg'}]});
 });
}
// Keep one adjacent track ready in RAM. No permission prompts or full-library copies.
let pendingTrack=null, prepared=null, searchPrepared=null, searchTimer=null, prefetchTimer=null,recentSwitch=0;
function prioritizePlayback(){recentSwitch=Date.now();}
function adjacentTarget(from,auto=false){
 if(!queue.length||auto&&repeat===3)return null;
 if(auto&&repeat===2&&from)return from;
 const i=queue.indexOf(from);
 return queue[i+1]||((repeat===1||!auto)?queue[0]:null);
}
function prepareFile(s){
 return (async()=>{
  if(s.audio)return s.audio;
  if(s.cachedAudio&&(!s.finger||signature(s.cachedAudio)===s.finger))return s.cachedAudio;
  return await fileForSong(s,false);
 })().catch(()=>null);
}
function prepareNext(){
 clearTimeout(prefetchTimer);
 if(!current||audio.paused)return;
 const id=adjacentTarget(current),s=byId(id);
 if(!s||id===current||prepared?.id===id)return;
 prefetchTimer=setTimeout(()=>{
  if(audio.paused||adjacentTarget(current)!==id||pendingTrack)return;
  prepared={id,promise:prepareFile(s)};
 },130);
}
function prepareSearch(){
 clearTimeout(searchTimer);
 if(!selection.query.trim()){searchPrepared=null;return;}
 const id=$('content').querySelector('.row')?.dataset.track,s=byId(id);
 if(!s||searchPrepared?.id===id||prepared?.id===id)return;
 searchTimer=setTimeout(()=>{if(!pendingTrack&&$('content').querySelector('.row')?.dataset.track===id)searchPrepared={id,promise:prepareFile(s)};},200);
}
function markPlaying(){
 for(const row of $('content').querySelectorAll('.row'))row.classList.toggle('active',row.dataset.track===current||row.playableIds?.has(current));
 renderPlayer();renderQueue();
}
function promoteUpcoming(order,playing,selected){
 const at=order.indexOf(playing),target=order.indexOf(selected);
 if(at<0||target<=at+1)return order;
 const next=order.slice();next.splice(target,1);next.splice(at+1,0,selected);return next;
}
async function play(id,{resume=false,time=0,jumpAhead=false,recover=false,askPermission=!resume&&!recover}={}){
 const s=byId(id);if(!s)return;checkSleepTimer();if(recover&&sleepStopped)return;if(!resume&&!recover)sleepStopped=false;const seq=++epoch;let file,usedCache=false;const sameTrack=current===id;if(!resume){wantsPlayback=true;interrupted=false;}
 clearTimeout(prefetchTimer);prioritizePlayback();pendingTrack=id;
 $('player').dataset.loading='true';renderPlayer();
 try{
  const ready=prepared?.id===id?prepared.promise:searchPrepared?.id===id?searchPrepared.promise:null;prepared=null;searchPrepared=null;clearTimeout(searchTimer);
  file=ready?await ready:null;
  if(!file&&s.cachedAudio&&(!s.finger||signature(s.cachedAudio)===s.finger)){file=s.cachedAudio;usedCache=true;}
  if(!file)file=await fileForSong(s,askPermission);
 }catch(e){
   if(seq!==epoch)return;pendingTrack=null;delete $('player').dataset.loading;
   if(resume&&!playbackUrl){current=id;lastKnownPosition=time;pendingSeek={id,time};}if(!resume){wantsPlayback=false;interrupted=false;}markPlaying();
   notice('Chrome needs renewed folder access for this uncached track.');$('folderStatus').textContent='Folder access needed';$('folderSync').hidden=false;$('folderRefresh').hidden=false;$('folderRefresh').textContent='Reconnect';return;
 }
 checkSleepTimer();if(seq!==epoch)return;pendingTrack=null;delete $('player').dataset.loading;
 if(jumpAhead)queue=promoteUpcoming(queue,current,id);
 finishListening(sameTrack&&recover?'audio recovery':'track changed');releaseCoverGesture();clearLyrics();if(!sameTrack||!recover)playInstance=crypto.randomUUID();current=id;if(!resume&&!recover)rememberShuffle([id]);lastKnownPosition=Math.max(0,Number(time)||0);pendingSeek={id,time:lastKnownPosition};manualNext=manualNext.filter(x=>x!==id);manualTail=manualTail.filter(x=>x!==id);
 const previousUrl=playbackUrl;playbackUrl=URL.createObjectURL(file);
 audio.src=playbackUrl;if(previousUrl)URL.revokeObjectURL(previousUrl);
 const applyPosition=()=>{if(seq!==epoch)return;const t=pendingSeek?.id===id?pendingSeek.time:0;if(t>0)try{audio.currentTime=Math.min(t,Number.isFinite(audio.duration)?audio.duration:t);}catch{}pendingSeek=null;checkpoint(true);};
 audio.addEventListener('loadedmetadata',applyPosition,{once:true});
 // Start the decoder before repainting art, storing files, or touching the library list.
 const started=resume?Promise.resolve():audio.play();
 markPlaying();loadCurrentLyrics(s,file,seq);save();
 try{await started;}catch(err){if(seq===epoch&&!sleepStopped){wantsPlayback=false;interrupted=false;notice(err?.name==='NotAllowedError'?'Playback paused by the browser. Tap Play to resume.':'Could not start audio. Tap Play to retry.');}}
 if(seq!==epoch)return;
 if(!resume){
  prepareNext();
  if(!metadataSaving&&!pendingTrack)rememberPlayedAudio(s,file);if(usedCache){const refresh=()=>{if(seq===epoch&&!metadataSaving&&!pendingTrack)void refreshCachedSource(s).catch(()=>{});};if('requestIdleCallback'in window)requestIdleCallback(refresh,{timeout:12000});else setTimeout(refresh,2500);}
 }
 if(s.folderId&&s.finger&&signature(file)!==s.finger){void readTags(file).then(async tags=>{
  const latest=byId(id);if(!latest)return;
  const item={...latest,...tags,finger:signature(file),tagVersion:2,duplicateChecked:false,pendingMetadata:false};
  await op('songs','put',[item],true);replaceSongs(songs.map(x=>x.id===item.id?item:x));if(current===item.id){if(item.lyrics&&lyricTrack===item.id){void op('settings','get',[timedLyricsKey(item.id)]).then(side=>{if(current===item.id&&lyricTrack===item.id&&!side?.value?.synced?.length)showCurrentLyrics(item.lyrics);}).catch(()=>{});}setSession(item);markPlaying();}
 }).catch(()=>{});}
}
async function refreshCachedSource(song){
 // Playback can use the already-local recent copy immediately. Check for edits in
 // the source afterward, without requesting permission or restarting the song.
 const file=await fileForSong(song,false),latest=byId(song.id);
 if(!latest||signature(file)===latest.finger)return;
 const tags=await readTags(file);
 const item={...latest,...tags,finger:signature(file),tagVersion:2,pendingMetadata:false,duplicateChecked:false};
 delete item.cachedAudio;delete item.cachedAt;
 await op('songs','put',[item],true);replaceSongs(songs.map(x=>x.id===item.id?item:x));
 // Subsequent play uses the edited source; this playback remains uninterrupted.
 rememberPlayedAudio(item,file);if(current===item.id){if(item.lyrics&&lyricTrack===item.id){void op('settings','get',[timedLyricsKey(item.id)]).then(side=>{if(current===item.id&&lyricTrack===item.id&&!side?.value?.synced?.length)showCurrentLyrics(item.lyrics);}).catch(()=>{});}setSession(item);markPlaying();}
}
function dismissPlayback(){
 ++epoch;pendingTrack=null;clearTimeout(prefetchTimer);clearTimeout(searchTimer);prepared=null;searchPrepared=null;
 cancelRecovery();pendingSeek=null;lastKnownPosition=0;releaseCoverGesture();clearLyrics();finishListening('dismissed');audio.pause();audio.removeAttribute('src');audio.load();
 if(playbackUrl)URL.revokeObjectURL(playbackUrl);playbackUrl=null;
 current=null;queue=[];sourceQueue=[];manualNext=[];manualTail=[];continuationTail=[];queueExcluded=[];continuationMode='source';history=[];queueOrigin='Library';playInstance=null;
 ++sessionGeneration;if(sessionArtUrl)URL.revokeObjectURL(sessionArtUrl);sessionArtUrl=null;sessionTrack=null;sessionCover=null;palette=null;applyPalette();
 if(media){try{media.metadata=null;media.playbackState='none';media.setPositionState();}catch{}}
 delete $('player').dataset.loading;restoring=false;markPlaying();clock();checkpoint(true);save();
 if(db)void op('settings','put',[config(),'player'],true).catch(()=>{});
}
function next(auto=false){
 if(auto&&(checkSleepTimer()||sleepStopped))return;
 const from=pendingTrack||current;if(!queue.length)return;
 const pick=adjacentTarget(from,auto);
 if(pick&&byId(pick)){if(current)history.push(current);void play(pick);}else if(pick){queue=queue.filter(id=>byId(id));if(queue.length)next(auto);}else renderPlayer();
}
function previous(){if(!pendingTrack&&audio.currentTime>3){audio.currentTime=0;return;}const p=queue[queue.indexOf(pendingTrack||current)-1]||queue.at(-1);if(p)void play(p);}
function syncMediaSession(){
 if(!media||!current)return;try{if(!media.metadata&&byId(current))setSession(byId(current));media.playbackState=audio.paused?'paused':'playing';if(Number.isFinite(audio.duration)&&audio.duration>0)media.setPositionState({duration:audio.duration,position:Math.min(audio.duration,Math.max(0,playbackPosition())),playbackRate:audio.playbackRate||1});}catch{}
}
function pausePlayback(){cancelRecovery();if(pendingTrack){++epoch;pendingTrack=null;delete $('player').dataset.loading;renderPlayer();}audio.pause();syncMediaSession();checkpoint(true);save();}
async function resumePlayback({automatic=false}={}){
 if(pendingTrack||recoveryBusy||resetting)return;
 if(automatic&&(sleepStopped||!wantsPlayback||!interrupted||document.visibilityState!=='visible'))return;
 if(checkSleepTimer()&&automatic)return;
 if(!automatic)sleepStopped=false;
 if(!current){if(automatic)return;if(!queue.length){sourceQueue=sortSongs(libraryGroups().representatives).map(s=>s.id);queue=shuffle?shuffleList(sourceQueue):[...sourceQueue];}if(queue[0])await play(queue[0]);return;}
 if(!audio.paused&&!audio.error)return;
 wantsPlayback=true;interrupted=false;
 const id=current,seq=epoch,t=playbackPosition();
 recoveryBusy=true;
 try{
  if(!playbackUrl||audio.error){await play(id,{time:t,recover:true,askPermission:!automatic});return;}
  await audio.play();
  if(current===id&&epoch===seq)prepareNext();
 }catch(err){
  if(current!==id||epoch!==seq)return;
  if(err?.name!=='NotAllowedError'&&err?.name!=='AbortError'&&audio.error){await play(id,{time:t,recover:true,askPermission:!automatic});}
  else{cancelRecovery();notice('Playback paused by the browser. Tap Play to resume.');}
 }finally{recoveryBusy=false;checkpoint(true);save();}
}
async function toggle(){if(pendingTrack)return;if(!audio.paused&&!audio.ended)pausePlayback();else await resumePlayback();}
function considerResume(){
 if(document.visibilityState!=='visible')return;syncMediaSession();if(!away)return;
 away=false;clearTimeout(resumeTimer);resumeTimer=setTimeout(()=>{resumeTimer=null;if(document.visibilityState==='visible'&&!pendingTrack&&audio.paused&&!audio.ended&&wantsPlayback){interrupted=true;void resumePlayback({automatic:true});}},300);
}
function leavePlaybackView(){syncMediaSession();clearTimeout(resumeTimer);resumeTimer=null;away=true;checkpoint(true);if(db&&!restoring&&!resetting)void op('settings','put',[config(),'player'],true).catch(()=>{});}
document.addEventListener('visibilitychange',()=>{if(document.hidden)leavePlaybackView();else considerResume();});
window.addEventListener('blur',leavePlaybackView);
window.addEventListener('focus',considerResume);
window.addEventListener('pageshow',e=>{if(e.persisted){away=true;considerResume();}});
document.addEventListener('freeze',leavePlaybackView);

function time(n){return Number.isFinite(n)?Math.floor(n/60)+':'+('0'+Math.floor(n%60)).slice(-2):'0:00';}
let lastMediaClock=0;function clock(){updateSyncedLyrics();const max=Number.isFinite(audio.duration)?audio.duration:0;$('seek').max=max||1;$('seek').value=audio.currentTime||0;$('seek').disabled=!max;$('elapsed').textContent=time(audio.currentTime);$('duration').textContent=time(max);if(media&&max>0&&Date.now()-lastMediaClock>=900)try{lastMediaClock=Date.now();media.setPositionState({duration:max,position:Math.max(0,Math.min(audio.currentTime||0,max)),playbackRate:audio.playbackRate});}catch{}}
for(const e of ['play','pause','ended'])audio.addEventListener(e,()=>{
 if(e==='play'){wantsPlayback=true;interrupted=false;}
 if(e==='pause'&&wantsPlayback&&!pendingTrack&&!audio.ended&&!sleepStopped)interrupted=true;
 if(e==='ended'){cancelRecovery();}
 syncMediaSession();renderPlayer();checkpoint(true);save();
});
let lastStateSave=0;for(const e of ['timeupdate','durationchange','loadedmetadata','seeking','seeked','ratechange'])audio.addEventListener(e,()=>{if(sleepDeadline)checkSleepTimer();clock();if(e==='loadedmetadata'||e==='durationchange'||e==='seeked')syncMediaSession();checkpoint(e==='seeked');if(e==='seeked'||Date.now()-lastStateSave>=5000){lastStateSave=Date.now();save();}});
audio.addEventListener('ended',()=>next(true));
audio.addEventListener('error',()=>{if(current||pendingTrack){checkpoint(true);if(wantsPlayback)interrupted=true;notice('Audio interrupted. Tap Play to retry from the saved position.');}});
$('toggle').onclick=toggle;$('previous').onclick=previous;$('next').onclick=()=>next();$('shuffle').onclick=setShuffle;$('repeat').onclick=()=>{repeat=(repeat+1)%4;renderPlayer();save();};$('seek').oninput=e=>{if(Number.isFinite(audio.duration)){lyricsUserAt=0;audio.currentTime=+e.target.value;lyricActive=-2;updateSyncedLyrics();}};
for(const [name,fn] of [['play',()=>resumePlayback()],['pause',pausePlayback],['stop',pausePlayback],['previoustrack',previous],['nexttrack',()=>next()],['seekto',e=>{if(e.seekTime!=null)audio.currentTime=e.seekTime}],['seekbackward',e=>audio.currentTime=Math.max(0,audio.currentTime-(e.seekOffset??10))],['seekforward',e=>audio.currentTime=Math.min(audio.duration||0,audio.currentTime+(e.seekOffset??10))]])try{media?.setActionHandler(name,fn);}catch{}
async function ingest(files){
 if(importing||folderSyncBusy||metadataBusy){notice('Library scan in progress. Try again when it finishes.');return;}if(!db){notice('Local storage is unavailable.');return;}
 importing=true;let added=0,skipped=0,failed=0,processed=0;updateLibraryProgress('import',0,files.length);const keys=new Set(songs.map(s=>s.finger||s.id));
 try{for(const file of files){updateLibraryProgress('import',processed++,files.length,failed);if(!supported.test(file.name)&&!file.type.startsWith('audio/')){skipped++;continue;}const id=JSON.stringify([file.name,file.size,file.lastModified]);if(keys.has(id)){skipped++;continue;}
   notice('Reading '+file.name+'…');try{const tags=await readTags(file),s={...tags,tagVersion:2,id,name:file.name,audio:file,added:Date.now()};await op('songs','put',[s],true);songs.push(s);songIndex.set(s.id,s);invalidateLibrary();keys.add(id);added++;}catch{failed++;}}
 }finally{importing=false;updateLibraryProgress(failed?'partial':'done',files.length,files.length,failed,files.length);}
 notice(added+' added · '+skipped+' skipped'+(failed?' · '+failed+' could not be stored':''));render();deferDuplicateAudit();
}
$('import').onclick=()=>{if($('libraryDialog').open)$('libraryDialog').close();$('files').click();};$('files').onchange=e=>{const f=Array.from(e.target.files);e.target.value='';if($('libraryDialog').open)$('libraryDialog').close();void ingest(f);};
// Sleep timer: persist an absolute wall-clock deadline, not a tick count.
const sleepKey='music-sleep-deadline',sleepOptions=new Set([5,10,15,20,25,30,40,50,60,70,80,90,100,110,120]);
let sleepDeadline=0,sleepTick=0,sleepStopped=false;
function showSleepTimer(){
 const active=sleepDeadline>Date.now(),remaining=Math.ceil(Math.max(0,sleepDeadline-Date.now())/1000);
 const label=active?'pauses in '+Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0'):sleepStopped?'finished · music paused':'off';
 const out=$('sleepStatus');if(out.textContent!==label)out.textContent=label;
 $('sleepCancel').hidden=!active;$('sleepStart').textContent=active?'restart':'start';
}
function persistSleepDeadline(){
 try{if(sleepDeadline)localStorage.setItem(sleepKey,String(sleepDeadline));else localStorage.removeItem(sleepKey);}catch{}
}
function cancelSleepTimer(){
 clearTimeout(sleepTick);sleepDeadline=0;sleepTick=0;sleepStopped=false;persistSleepDeadline();showSleepTimer();
}
function checkSleepTimer(){
 if(!sleepDeadline||Date.now()<sleepDeadline)return false;
 clearTimeout(sleepTick);sleepDeadline=0;sleepTick=0;sleepStopped=true;persistSleepDeadline();
 // Invalidate pending file reads so a late decoder start cannot undo the pause.
 if(pendingTrack){++epoch;pendingTrack=null;delete $('player').dataset.loading;}
 cancelRecovery();audio.pause();renderPlayer();save();showSleepTimer();notice('Sleep timer finished. Music paused.');
 return true;
}
function scheduleSleepTick(){
 clearTimeout(sleepTick);sleepTick=0;if(checkSleepTimer())return;showSleepTimer();
 if(sleepDeadline)sleepTick=setTimeout(scheduleSleepTick,Math.min(1000,Math.max(0,sleepDeadline-Date.now())));
}
function startSleepTimer(minutes){
 if(!sleepOptions.has(minutes))return;
 sleepStopped=false;sleepDeadline=Date.now()+minutes*60000;persistSleepDeadline();scheduleSleepTick();
}
function restoreSleepTimer(){
 try{const value=Number(localStorage.getItem(sleepKey));if(Number.isFinite(value)&&value>0)sleepDeadline=value;}catch{}
 // The restored song never autoplays. Ignore a timer that expired while the app was closed.
 if(sleepDeadline&&sleepDeadline<=Date.now()){sleepDeadline=0;persistSleepDeadline();}
 scheduleSleepTick();
}
$('sleepStart').onclick=()=>startSleepTimer(Number($('sleepMinutes').value));
$('sleepCancel').onclick=cancelSleepTimer;
document.addEventListener('visibilitychange',()=>{if(sleepDeadline)scheduleSleepTick();});
window.addEventListener('focus',()=>{if(sleepDeadline)scheduleSleepTick();});
 
const libraryDialog=$('libraryDialog');
$('resetApp').onclick=async()=>{
 if(resetting||!db){notice('Music storage is opening. Try again shortly.');return;}
 if(!confirm('Reset Music? This permanently clears all listening history, imported copies, settings and linked folders. Your original music files will not be deleted.'))return;
 cancelSleepTimer();resetting=true;$('resetApp').disabled=true;$('resetApp').textContent='Resetting…';
 clearTimeout(stateTimer);activeListen=null;dismissPlayback();clearTimeout(stateTimer);
 const oldDB=db;db=null;oldDB.close();
 try{
  await new Promise((resolve,reject)=>{
   const request=indexedDB.deleteDatabase('local-music-store');
   request.onsuccess=resolve;request.onerror=()=>reject(request.error);
   request.onblocked=()=>{$('resetApp').textContent='Close other Music tabs to finish reset';};
  });
  for(const key of Object.keys(localStorage))if(key.startsWith('music-'))localStorage.removeItem(key);
  for(const key of Object.keys(sessionStorage))if(key.startsWith('music-'))sessionStorage.removeItem(key);
  location.reload();
 }catch(err){
  $('resetApp').textContent='Reset failed — reload and retry';
  notice('Reset failed: '+err.message);
 }
};

$('libraryAccess').onclick=()=>{$('libraryReconnect').hidden=!linkedFolders.length;$('refreshTags').hidden=!linkedFolders.length;showShuffleSetting();showSleepTimer();libraryDialog.showModal();};$('libraryClose').onclick=()=>libraryDialog.close();
$('libraryReconnect').onclick=()=>void syncFolders({ask:true,force:true});
$('refreshTags').onclick=()=>void syncFolders({ask:true,force:true,refreshTags:true});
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
const fileHandles=new Map();
async function fileForSong(song,ask=false){
 if(song.audio)return song.audio;
 const folder=linkedFolders.find(f=>f.id===song.folderId);
 if(!folder){if(song.cachedAudio)return song.cachedAudio;throw Error('Permission unavailable');}
 let granted=await permissionFor(folder.handle,false);
 if(!granted&&song.cachedAudio)return song.cachedAudio;
 if(!granted&&ask)granted=await permissionFor(folder.handle,true);
 if(!granted)throw Error('Permission unavailable');
 try{
  let handle=fileHandles.get(song.id);
  if(!handle){let cursor=folder.handle;for(const name of song.path.slice(0,-1))cursor=await cursor.getDirectoryHandle(name);handle=await cursor.getFileHandle(song.path.at(-1));fileHandles.set(song.id,handle);}
  return await handle.getFile();
 }catch(e){if(song.cachedAudio)return song.cachedAudio;throw e;}
}
let editingId=null,editingInitial=null,metadataSaving=false,selectedTimed=null,selectedTimedName='',timedSelectionError=false,timedSelectionSeq=0;
const metadataStatus=text=>{$('metadataStatus').textContent=text;};
function setMetadataBusy(on){metadataSaving=on;for(const id of ['metaSave','metaDownload','metadataClose','metaLyricsFile','metaApplyLyrics'])$(id).disabled=on;}
function metadataFields(){return {title:$('metaTitle').value.trim(),artist:$('metaArtist').value.trim(),album:$('metaAlbum').value.trim(),track:$('metaTrack').value.trim(),lyrics:$('metaLyrics').value};}
async function openMetadataEditor(id){
 const song=byId(id);if(!song||metadataSaving)return;
 editingId=id;selectedTimed=null;selectedTimedName='';timedSelectionError=false;++timedSelectionSeq;$('lyricsPromptText').hidden=true;showTimingReport([],null);
 $('metaLyricsFile').value='';$('metaApplyLyrics').hidden=true;$('metaLyricsFileStatus').textContent='.ttml, .lrc, .srt or .vtt';
 $('metadataFile').textContent=song.name;
 for(const field of ['metaTitle','metaArtist','metaAlbum','metaTrack','metaLyrics'])$(field).readOnly=!editableName(song.name);
 $('metaTitle').value=song.title||'';$('metaArtist').value=song.artist==='Unknown artist'?'':song.artist||'';$('metaAlbum').value=song.album==='Unknown album'?'':song.album||'';$('metaTrack').value=song.track||'';$('metaLyrics').value=song.lyrics?.plain||'';
 const folder=linkedFolders.find(f=>f.id===song.folderId);
 const canEdit=editableName(song.name);
 $('metaSave').hidden=!canEdit||!folder||!canLink;$('metaDownload').hidden=!canEdit;
 metadataStatus(!canEdit?'Timed lyrics can be attached locally. This audio format cannot be edited in place.':folder&&canLink?'Changes require write permission. Audio is not re-encoded.':'Apply locally, or download an edited copy.');
 editingInitial=metadataFields();$('metadataDialog').showModal();
 const editorSeq=timedSelectionSeq;
 void op('settings','get',[timedLyricsKey(song.id)]).then(side=>{if(editingId===id&&timedSelectionSeq===editorSeq&&side?.value?.synced?.length)$('metaLyricsFileStatus').textContent=(side.name||'Timed lyrics')+' · '+side.value.synced.length+' lines (local)';}).catch(()=>{});

 if(!Object.prototype.hasOwnProperty.call(song,'lyrics')){
  const target=id;try{const file=await fileForSong(song,false),lyr=await readLyrics(file);if(editingId===target&&$('metaLyrics').value===editingInitial.lyrics){$('metaLyrics').value=lyr?.plain||'';editingInitial.lyrics=$('metaLyrics').value;}}catch{}
 }
}
$('copyLyricsPrompt').onclick=async()=>{
 let copied=false;
 try{await navigator.clipboard.writeText(LYRIC_TRANSCRIPTION_PROMPT);copied=true;}catch{
  const field=$('lyricsPromptText');field.hidden=false;field.value=LYRIC_TRANSCRIPTION_PROMPT;field.focus();field.select();
  try{copied=document.execCommand('copy');}catch{}
  if(copied)field.hidden=true;
 }
 metadataStatus(copied?'Prompt copied. Paste it into a multimodal chat with your audio.':'Select and copy this prompt, then attach your audio in a multimodal chat.');
};
function showTimingReport(diagnostics=[],profile=null){
 const box=$('metaTimingReport'),details=$('metaTimingDetails');if(!box||!details)return;
 box.hidden=!diagnostics.length&&!profile;box.open=diagnostics.length>0;
 $('metaTimingSummary').textContent=diagnostics.length?'Timing report · '+diagnostics.length+' warning'+(diagnostics.length===1?'':'s'):'Timing profile';
 const formatInterval=v=>v?('['+(Number.isFinite(v.start)?v.start.toFixed(3):'unbounded')+'s – '+(Number.isFinite(v.end)?v.end.toFixed(3):'unbounded')+'s]'):'unknown';
 const report=[];
 if(profile)report.push('Profile: '+profile);
 for(const d of diagnostics.slice(0,100)){if(typeof d==='string'){report.push(d);continue;}
  let msg=(d.line?'XML line '+d.line+': ':'')+(d.reason||d.message||'Timing warning');
  if(d.parent||d.child)msg+=' · parent '+formatInterval(d.parent)+' · child '+formatInterval(d.child);
  if(d.action)msg+=' · '+d.action;report.push(msg);
 }
 if(diagnostics.length>100)report.push('… '+(diagnostics.length-100)+' more warnings');
 details.textContent=report.join('\n');
}
$('metaLyricsFile').onchange=async e=>{
 const f=e.target.files[0],id=editingId,seq=++timedSelectionSeq;if(!f)return;
 selectedTimed=null;selectedTimedName='';timedSelectionError=false;$('metaApplyLyrics').hidden=true;showTimingReport([],null);
 try{
  if(f.size>4_000_000)throw Error('Lyrics file is too large.');
  const rows=parseTimedLyrics(await f.text(),f.name);
  if(editingId!==id||seq!==timedSelectionSeq)return;
  if(!rows.length)throw Error('No valid lyric timestamps. Choose a .ttml, .lrc, .srt or .vtt file.');
  selectedTimed=normalizeSyncedLyrics({plain:rows.map(r=>r.text).join('\n'),synced:rows});selectedTimedName=f.name;
  showTimingReport(rows.diagnostics||[],rows.profile||null);
  $('metaLyricsFileStatus').textContent=f.name+' · '+rows.length+' lines'+(rows.some(r=>r.words?.length)?' · word-timed':' · line-timed');
  $('metaApplyLyrics').hidden=false;metadataStatus(rows.diagnostics?.length?'Valid cues ready. Review '+rows.diagnostics.length+' timing warning'+(rows.diagnostics.length===1?'':'s')+' below before applying.':'Ready. Apply locally or save into the audio file.');
 }catch(err){if(editingId===id&&seq===timedSelectionSeq){timedSelectionError=true;showTimingReport(err.diagnostics||[],err.profile||null);metadataStatus(err.message||String(err));}}
};
async function attachTimedLyrics(song,value,name,file=null){
 if(!value)return;
 file=file||await fileForSong(song,false);
 await op('settings','put',[{finger:signature(file),value,name},timedLyricsKey(song.id)],true);
 if(current===song.id){lyricTrack=song.id;showCurrentLyrics(value,true);}
}
$('metaApplyLyrics').onclick=async()=>{
 const song=byId(editingId);if(!song||!selectedTimed||metadataSaving||timedSelectionError)return;
 setMetadataBusy(true);try{await attachTimedLyrics(song,selectedTimed,selectedTimedName);$('metadataDialog').close();notice('Timed lyrics saved on this device.');}
 catch(err){metadataStatus(err.message||String(err));}finally{setMetadataBusy(false);}
};
$('metadataClose').onclick=()=>{if(!metadataSaving){editingId=null;$('metadataDialog').close();}};
$('metadataDialog').addEventListener('cancel',e=>{if(metadataSaving)e.preventDefault();else editingId=null;});
async function resolveOriginalHandle(song,folder){
 let handle=fileHandles.get(song.id);
 if(!handle){let parent=folder.handle;for(const name of song.path.slice(0,-1))parent=await parent.getDirectoryHandle(name);handle=await parent.getFileHandle(song.path.at(-1));fileHandles.set(song.id,handle);}
 return handle;
}
function sameTimedLyrics(a,b){
 const normal=x=>(x?.synced||[]).map(l=>({time:l.time,text:l.text,...(l.end!=null?{end:l.end}:{}),...(l.agent?{agent:l.agent}:{}),...(l.role?{role:l.role}:{}),...(l.words?.length?{words:l.words.map(w=>({time:w.time??null,text:w.text,...(w.end!=null?{end:w.end}:{})}))}:{})}));
 return JSON.stringify(normal(a))===JSON.stringify(normal(b));
}
async function editMetadata(saveOriginal){
 const song=byId(editingId);if(!song||metadataSaving||timedSelectionError||!editableName(song.name))return;
 const values=metadataFields(),changes={};for(const key of Object.keys(values))if(values[key]!==editingInitial[key])changes[key]=values[key];
 if(selectedTimed){changes.syncedLyrics=selectedTimed;delete changes.lyrics;}
 if(!Object.keys(changes).length){metadataStatus('No changes to save.');return;}
 if(changes.track&&!/^\d+(?:\/\d+)?$/.test(changes.track)){metadataStatus('Track must be a number, e.g. 3.');return;}
 if(saveOriginal&&(folderSyncBusy||metadataBusy||importing)){metadataStatus('Wait for the library scan to finish, then save.');return;}
 setMetadataBusy(true);metadataStatus('Preparing edited file…');
 let writable=null,wrote=false;
 try{
  const folder=linkedFolders.find(f=>f.id===song.folderId);let file,handle;
  if(saveOriginal){
   if(!folder)throw Error('Original folder is not linked. Use Download edited copy.');
   // The write prompt is triggered only by this explicit button, never when browsing.
   if(await folder.handle.requestPermission({mode:'readwrite'})!=='granted')throw Error('Write permission was not granted. Use Download edited copy.');
   handle=await resolveOriginalHandle(song,folder);file=await handle.getFile();
  }else if(folder){handle=await resolveOriginalHandle(song,folder);file=await handle.getFile();}else file=await fileForSong(song,true);
  if(!file.name)file=new File([file],song.name,{type:file.type,lastModified:file.lastModified});
  const edited=await writeEditedTags(file,changes);const verified=await readTags(edited);for(const key of ['title','artist','album'])if(changes[key]&&verified[key]!==changes[key])throw Error('Edited tag verification failed: '+key);if(changes.track&&verified.track!==parseInt(changes.track,10))throw Error('Track verification failed.');if(changes.lyrics&&verified.lyrics?.plain?.trim()!==changes.lyrics.replace(/\r\n?/g,'\n').trim())throw Error('Lyrics verification failed.');
  if(changes.syncedLyrics&&!sameTimedLyrics(verified.lyrics,changes.syncedLyrics))throw Error('Timed lyric verification failed.');
  if(!saveOriginal){const url=URL.createObjectURL(edited),a=create('a');a.href=url;a.download=song.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);let localApplied=false;if(changes.syncedLyrics)try{await attachTimedLyrics(song,changes.syncedLyrics,selectedTimedName,file);localApplied=true;}catch{}
  metadataStatus(localApplied?'Edited copy downloaded. Timed lyrics also applied locally.':'Edited copy prepared for download. Original unchanged.');return;}
  // Refuse to overwrite an independently changed source.
  const latest=await handle.getFile();if(signature(latest)!==signature(file))throw Error('The original changed during editing. Reopen the editor and try again.');
  writable=await handle.createWritable();await writable.write(edited);await writable.close();writable=null;wrote=true;
  const savedFile=await handle.getFile(),savedTags=await readTags(savedFile);
  let localSide=null;
  if(changes.syncedLyrics)await op('settings','delete',[timedLyricsKey(song.id)],true).catch(()=>{});
  else{const oldSide=await op('settings','get',[timedLyricsKey(song.id)]).catch(()=>null);if(oldSide?.finger===signature(file)){localSide={...oldSide,finger:signature(savedFile)};await op('settings','put',[localSide,timedLyricsKey(song.id)],true).catch(()=>{});}}
  const old=byId(song.id);if(!old)throw Error('File saved. Library needs a rescan.');
  const item={...old,...savedTags,originalModified:old.originalModified??file.lastModified,metadataEdited:true,finger:signature(savedFile),tagVersion:2,duplicateChecked:false,pendingMetadata:false};
  delete item.cachedAudio;delete item.cachedAt;delete item.duplicateOf;
  await op('songs','put',[item],true);replaceSongs(songs.map(s=>s.id===item.id?item:s));prepared=null;searchPrepared=null;
  if(current===item.id){if(activeListen){activeListen.title=item.title;activeListen.artist=item.artist;activeListen.album=item.album;}lyricTrack=item.id;showCurrentLyrics(localSide?.value||item.lyrics,!!changes.syncedLyrics||lyricOpen);setSession(item);renderPlayer();}
  editingInitial=metadataFields();selectedTimed=null;$('metaApplyLyrics').hidden=true;render();renderQueue();metadataStatus('Saved to the original file.');notice('Metadata saved.');
 }catch(err){if(writable)try{await writable.abort();}catch{}metadataStatus((wrote?'File was written; rescan for the updated tags. ':'')+(err.message||String(err)));}
 finally{setMetadataBusy(false);}
}
$('metaSave').onclick=()=>void editMetadata(true);$('metaDownload').onclick=()=>void editMetadata(false);
function rememberPlayedAudio(song,file){
 if(!song.folderId||!file||file.size>SINGLE_AUDIO_LIMIT)return;
 // Cache only tracks actually opened, not a new copy of the entire music collection.
 cacheWrite=cacheWrite.catch(()=>{}).then(async()=>{
   const item=byId(song.id);if(!item)return;
   if(item.cachedAudio&&item.cachedAudio.size===file.size&&item.cachedAudio.lastModified===file.lastModified){item.cachedAt=Date.now();await writeBatch([item]);return;}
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
 if(resetting||!db)throw new Error('Music storage closed');
 if(!items.length&&!removed.length)return;
 await new Promise((resolve,reject)=>{
  const t=db.transaction('songs','readwrite'),store=t.objectStore('songs');
  for(const item of items)store.put(item);
  for(const id of removed)store.delete(id);
  t.oncomplete=resolve;t.onabort=()=>reject(t.error);t.onerror=()=>reject(t.error);
 });
}
function updateLibraryProgress(phase='idle',done=0,total=null,failed=0,found=null){
 const bar=$('libraryProgress'),status=$('libraryProgressStatus'),count=$('libraryIndexed');
 const indexed=songs.length,visible=songs.filter(s=>!s.duplicateOf||!byId(s.duplicateOf)).length,ready=songs.filter(s=>s.tagVersion===2&&!s.pendingMetadata).length;
 count.textContent=indexed+' files indexed · '+ready+' metadata ready'+(indexed!==visible?' · '+visible+' songs visible':'');
 bar.hidden=phase==='idle';
 if(total!=null&&total>0){bar.max=total;bar.value=Math.min(done,total);}else bar.removeAttribute('value');
 const steps=phase==='discover'?'Finding files · '+done+' found':phase==='metadata'?'Reading metadata · '+done+' / '+total:phase==='import'?'Importing · '+done+' / '+total:phase==='done'?'Scan complete':phase==='partial'?'Scan incomplete':indexed?'Ready':'No songs indexed';
 status.textContent=steps+(failed?' · '+failed+' unreadable/skipped':'')+(found!=null&&phase!=='discover'?' · '+found+' found':'');
}
function folderUI(text,needsGrant=false){
  $('folderSync').hidden=!(needsGrant&&!songs.length);
  $('folderStatus').textContent=needsGrant&&!songs.length?'Folder access needed':'';
  $('libraryDetails').textContent=text||'';$('libraryDetails').hidden=!text;
  $('folderRefresh').hidden=!linkedFolders.length||!needsGrant||songs.length>0;
  $('libraryReconnect').hidden=!linkedFolders.length;$('refreshTags').hidden=!linkedFolders.length;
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
async function syncFolders({ask=false,force=false,refreshTags=false}={}){
 if(resetting||metadataSaving)return;
 if(!db||!linkedFolders.length||folderSyncBusy||metadataBusy||importing)return;
 if(!force&&Date.now()-lastSync<30000)return;
 folderSyncBusy=true;if(!songs.length)selection.view='songs';updateLibraryProgress('discover',0);
 let locked=0,errors=0,asked=false,discovered=0,added=0,removed=0,paintAt=0;
 const jobs=[],byKey=new Map(songs.map(s=>[s.id,s])),manualNames=new Set(songs.filter(s=>s.audio).map(s=>s.name));
 const paint=()=>{replaceSongs([...byKey.values()]);render();paintAt=Date.now();folderUI('Discovering files · '+trackCount()+' tracks ready',!!locked);updateLibraryProgress('discover',discovered);};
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
    if(Date.now()-paintAt>1200)paint();
   }
   try{
    for await(const {handle,path} of walkMusic(folder.handle)){
     discovered++;if(discovered%25===0)updateLibraryProgress('discover',discovered);
     const id=folderSongId(folder,path),old=byKey.get(id);fileHandles.set(id,handle);
     if(old)seen.add(id);
     if(old?.tagVersion===2&&!old.pendingMetadata&&!refreshTags&&!(old.titleDamaged&&!old.titleRepairVersion)){
      // Cached paths are usable immediately. Edits to audio contents are checked when played.
      // Only reconcile a previously saved manual duplicate once, outside discovery.
      if(!old.duplicateChecked&&manualNames.has(old.name))jobs.push({folder,handle,path,id,verifyOnly:true});
      continue;
     }
     if(!old&&supported.test(handle.name)&&!manualNames.has(handle.name)){
      const item=provisionalSong(folder,path);byKey.set(id,item);pending.push(item);seen.add(id);added++;
      if(added===1)paint(); // First song appears without any tag/audio read.
     }
     jobs.push({folder,handle,path,id,verifyOnly:false,refreshTags});
     if(pending.length>=64||Date.now()-paintAt>700)await persist();
    }
    await persist();
    // Remove absent index entries only after complete name enumeration.
    const missing=existing.filter(old=>!seen.has(old.id)).map(old=>old.id);
    await writeBatch([],missing);for(const id of missing){byKey.delete(id);fileHandles.delete(id);if(prepared?.id===id)prepared=null;removed++;}
   }catch{errors++;if(pending.length)await writeBatch(pending).catch(()=>{});}
  }
  replaceSongs([...byKey.values()]);queue=queue.filter(id=>byId(id));manualNext=manualNext.filter(id=>queue.includes(id));manualTail=manualTail.filter(id=>queue.includes(id));continuationTail=continuationTail.filter(id=>queue.includes(id));
  if(current&&!byId(current)){cancelRecovery();pendingSeek=null;lastKnownPosition=0;finishListening('track removed');audio.pause();audio.removeAttribute('src');audio.load();if(playbackUrl)URL.revokeObjectURL(playbackUrl);playbackUrl=null;current=null;palette=null;applyPalette();}
  save();render();
  folderUI(linkedSummary(locked,errors,jobs.length?' · finishing metadata':locked?'':' · up to date'),!!locked);
  if(locked&&songs.length)notice('');else if(locked)notice('Folder access needs to be renewed. Tap Reconnect.');
  else if(errors)notice('Some folders could not be fully enumerated; their cached tracks are kept.');
  else notice('');
 }catch(err){errors++;folderUI('Scan interrupted; rescan to retry.',!!locked);notice('Scan interrupted. Try rescanning.');}
 finally{folderSyncBusy=false;lastSync=Date.now();}
 // Phase 2: enrich tags/covers in bounded background batches; don't block playback or list rendering.
 if(jobs.length)void enrichJobs(jobs,locked,errors,discovered);else {updateLibraryProgress(locked||errors?'partial':'done',discovered,discovered,locked+errors,discovered);if(added||removed)deferDuplicateAudit();}
}
const verifiedDistinctPairs=new Set();
async function identicalBytes(a,b){
 if(!a||!b||a.size!==b.size)return false;
 try{
  const step=1024*1024;
  for(let start=0;start<a.size;start+=step){
   const [x,y]=await Promise.all([a.slice(start,start+step).arrayBuffer(),b.slice(start,start+step).arrayBuffer()]);
   const u=new Uint8Array(x),v=new Uint8Array(y);for(let i=0;i<u.length;i++)if(u[i]!==v[i])return false;
  }
  return true;
 }catch{return false;}
}
async function exactDuplicate(file,manual){return identicalBytes(file,manual.audio);}
let auditBusy=false,auditScheduled=false;
function deferDuplicateAudit(){if(auditScheduled||resetting)return;auditScheduled=true;const run=()=>{auditScheduled=false;if(pendingTrack||!audio.paused){setTimeout(deferDuplicateAudit,10000);return;}void reconcileDuplicates().catch(()=>{});};if('requestIdleCallback'in window)requestIdleCallback(run,{timeout:6000});else setTimeout(run,1500);}
function candidateKeys(s){
 const keys=['name:'+tagKey(s.name)];
 if(s.artist!=='Unknown artist'&&s.album!=='Unknown album'&&s.title&&s.artist&&s.album)keys.push('tags:'+JSON.stringify([tagKey(s.title),tagKey(s.artist),tagKey(s.album)]));
 return keys;
}
function physicalSize(s){if(s.audio)return s.audio.size;try{return JSON.parse(s.finger)[1];}catch{return null;}}
async function reconcileDuplicates(){
 if(auditBusy||!db)return;auditBusy=true;
 try{
  const buckets=new Map(),pairs=new Set(),changed=new Map();
  const candidates=songs.filter(s=>!(s.duplicateOf&&byId(s.duplicateOf))).sort((a,b)=>Number(!!b.audio)-Number(!!a.audio)||a.added-b.added);
  for(const item of candidates){
   if(item.duplicateOf&&byId(item.duplicateOf))continue;
   for(const k of candidateKeys(item)){
    const group=buckets.get(k)||[];
    for(const first of group){
     if(first.duplicateOf&&byId(first.duplicateOf))continue;
     const pair=JSON.stringify([first.id,first.finger||first.id,item.id,item.finger||item.id]);if(pairs.has(pair)||verifiedDistinctPairs.has(pair))continue;pairs.add(pair);
     if(pendingTrack||Date.now()-recentSwitch<800)await new Promise(r=>setTimeout(r,900));
     let same=false;
     const h1=fileHandles.get(first.id),h2=fileHandles.get(item.id);
     if(h1&&h2)try{same=await h1.isSameEntry(h2);}catch{}
     // Different index IDs or names do not imply different files. Compare actual content only
     // for plausible duplicate pairs with equal byte sizes; keep distinct recordings intact.
     if(!same&&physicalSize(first)!=null&&physicalSize(first)===physicalSize(item)){
      try{
       const [a,b]=await Promise.all([fileForSong(first,false),fileForSong(item,false)]);
       same=await identicalBytes(a,b);if(!same)verifiedDistinctPairs.add(pair);
      }catch{}
     }
     if(same&&byId(item.id)&&byId(first.id)){
      const alias=byId(item.id);alias.duplicateOf=first.id;changed.set(alias.id,alias);break;
     }
    }
    if(item.duplicateOf&&byId(item.duplicateOf))break;
    group.push(item);buckets.set(k,group);
   }
  }
  if(changed.size){await writeBatch([...changed.values()]);invalidateLibrary();queue=[...new Set(queue.map(id=>id===current?id:byId(id)?.duplicateOf||id))].filter(id=>byId(id));manualNext=[...new Set(manualNext.map(id=>byId(id)?.duplicateOf||id))].filter(id=>queue.includes(id));manualTail=[...new Set(manualTail.map(id=>byId(id)?.duplicateOf||id))].filter(id=>queue.includes(id)&&!manualNext.includes(id));continuationTail=[...new Set(continuationTail.map(id=>byId(id)?.duplicateOf||id))].filter(id=>queue.includes(id));render();renderQueue();if(!folderSyncBusy&&!metadataBusy&&!importing){const count=$('libraryIndexed');const visible=songs.filter(s=>!s.duplicateOf||!byId(s.duplicateOf)).length;count.textContent=songs.length+' files indexed · '+songs.filter(s=>s.tagVersion===2&&!s.pendingMetadata).length+' metadata ready'+(visible!==songs.length?' · '+visible+' songs visible':'');}}
 }finally{auditBusy=false;}
}
async function enrichJobs(jobs,locked,errors,discovered){
 if(metadataBusy)return;metadataBusy=true;updateLibraryProgress('metadata',0,jobs.length,0,discovered);
 let done=0,updated=0,failed=0,paintAt=0;
 const manualByName=new Map();
 for(const s of songs)if(s.audio){if(!manualByName.has(s.name))manualByName.set(s.name,[]);manualByName.get(s.name).push(s);}
 try{
  for(let i=0;i<jobs.length;){
   while(pendingTrack||Date.now()-recentSwitch<1200)await new Promise(r=>setTimeout(r,80));
   const batch=jobs.slice(i,i+(audio.paused?4:2));i+=batch.length;
   const loaded=await Promise.all(batch.map(async({folder,handle,path,id,verifyOnly,refreshTags})=>{
    let old=byId(id);
    try{
     const file=await handle.getFile();if(!isAudio(file))return {remove:old?.pendingMetadata?id:null};
     const finger=signature(file);
     let duplicate=null;
     for(const copy of manualByName.get(file.name)||[])if(copy.audio.size===file.size&&await exactDuplicate(file,copy)){duplicate=copy;break;}
     if(duplicate){
      // Preserve the linked entry, but display only one copy. No original audio is deleted.
      return {item:{...(old||provisionalSong(folder,path)),title:duplicate.title,artist:duplicate.artist,album:duplicate.album,track:duplicate.track,cover:duplicate.cover,titleDamaged:duplicate.titleDamaged,titleRepairVersion:duplicate.titleRepairVersion,finger,tagVersion:2,pendingMetadata:false,duplicateChecked:true,duplicateOf:duplicate.id}};
     }
     if(verifyOnly&&old)return {item:{...old,duplicateChecked:true}};
     if(!refreshTags&&old?.finger===finger&&old.tagVersion===2&&!old.pendingMetadata&&!(old.titleDamaged&&!old.titleRepairVersion))return {item:{...old,duplicateChecked:true}};
     const tags=await readTags(file).catch(()=>({title:file.name.replace(/\.[^.]+$/,''),artist:'Unknown artist',album:'Unknown album',track:0,cover:null}));
     const item={...tags,tagVersion:2,id,name:file.name,folderId:folder.id,path,finger,added:old?.added||Date.now(),metadataEdited:old?.metadataEdited,originalModified:old?.originalModified,pendingMetadata:false,duplicateChecked:true};
     if(old?.coverSource&&!item.cover){item.cover=old.cover;item.coverSource=old.coverSource;item.coverRelease=old.coverRelease;}
     if(old?.cachedAudio){item.cachedAudio=old.cachedAudio;item.cachedAt=old.cachedAt;}
     return {item};
    }catch{return {failed:true};}
   }));
   const accepted=loaded.filter(x=>x.item).map(x=>x.item),removed=loaded.filter(x=>x.remove).map(x=>x.remove);
   failed+=loaded.filter(x=>x.failed).length;done+=batch.length;updated+=accepted.length;
   await writeBatch(accepted,removed);
   const map=new Map(songs.map(s=>[s.id,s]));for(const item of accepted)map.set(item.id,item);for(const id of removed)map.delete(id);replaceSongs([...map.values()]);
   const playing=accepted.find(x=>x.id===current);if(playing){
    if(activeListen){activeListen.title=playing.title;activeListen.artist=playing.artist;activeListen.album=playing.album;}
    setSession(playing);renderPlayer();
   }
   if(!pendingTrack&&(Date.now()-paintAt>2500||done===jobs.length)){render();paintAt=Date.now();}
   folderUI(linkedSummary(locked,errors,' · metadata '+done+'/'+jobs.length),!!locked);updateLibraryProgress('metadata',done,jobs.length,failed,discovered);
   // Let Android service UI/input between batches.
   await new Promise(r=>setTimeout(r,30));
  }
  render();folderUI(linkedSummary(locked,errors,failed?' · '+failed+' metadata unavailable':locked?'':' · up to date'),!!locked);
  updateLibraryProgress(locked||errors||failed?'partial':'done',jobs.length,jobs.length,failed+locked+errors,discovered);
  if(updated&&!locked&&!errors)notice('Library ready · artwork indexed');
 }catch(e){updateLibraryProgress('partial',done,jobs.length,failed+1,discovered);notice('Some metadata could not be saved. Existing tracks are still available.');}
 finally{metadataBusy=false;lastSync=Date.now();deferDuplicateAudit();}
}
async function linkFolder(){
  if(!db){notice('Local library is opening. Close any other Music tabs if startup is stuck.');return;}if(folderSyncBusy||metadataBusy||importing){notice('The library is already updating.');return;}
  libraryDialog.close();
  if(!canLink){if(canImportFolder)$('folders').click();else $('files').click();return;}
  try{
    let pickerId=localStorage.getItem('music-picker-id');
    if(!pickerId){pickerId='music-'+crypto.randomUUID().replaceAll('-','').slice(0,22);localStorage.setItem('music-picker-id',pickerId);}
    const handle=await window.showDirectoryPicker({mode:'read',id:pickerId,startIn:'downloads'});
    let same=null;
    for(const existing of linkedFolders){if(await handle.isSameEntry(existing.handle)){same=existing;break;}try{if(await existing.handle.resolve(handle)!==null){await syncFolders({force:true});return;}}catch{}}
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
$('folder').textContent='Choose music folder';
$('folder').onclick=linkFolder;
$('folderRefresh').onclick=()=>void syncFolders({ask:true,force:true});
$('folders').onchange=e=>{const f=Array.from(e.target.files);e.target.value='';void ingest(f).then(()=>{folderUI('Folder imported once. This browser cannot retain a live folder link.');});};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void syncFolders();});
window.addEventListener('focus',()=>void syncFolders());
setInterval(()=>{if(document.visibilityState==='visible')void syncFolders();},120000);

const pivots=['songs','artists','albums','stats'];
function revealPivot(v){const nav=$('pivots'),b=nav.querySelector('[data-view='+v+']');if(!b)return;const a=nav.getBoundingClientRect(),r=b.getBoundingClientRect();if(r.right>a.right)nav.scrollLeft+=r.right-a.right+8;else if(r.left<a.left)nav.scrollLeft-=a.left-r.left+8;}
function switchPivot(v){if(!pivots.includes(v))return;const direction=pivots.indexOf(v)-pivots.indexOf(selection.view);if(!direction&&!selection.detail)return;selection.view=v;selection.detail=null;if(v==='stats')storeListening('playing');render();revealPivot(v);animateContent(direction>=0?1:-1);}
$('pivots').onclick=e=>{const v=e.target.closest('[data-view]')?.dataset.view;if(v)switchPivot(v);};
let rowClickBlockedUntil=0,miniClickBlockedUntil=0,rowGesture=null,miniGesture=null,backGesture=null;
const dxEnough=(dx,dy)=>Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.5;
function startRowGesture(e){
 if(e.button!==0||e.target.closest('.queue-remove,.queue-choice'))return;
 const row=e.target.closest('.row,.queue-gesture-row');if(!row||!row.dataset.track)return;
 rowGesture={id:e.pointerId,row,x:e.clientX,y:e.clientY,drag:false};
}
$('content').addEventListener('pointerdown',startRowGesture);
$('queueTracks').addEventListener('pointerdown',startRowGesture);
window.addEventListener('pointermove',e=>{
 const g=rowGesture;if(!g||g.id!==e.pointerId)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(!g.drag&&Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){rowGesture=null;return;}
 if(Math.abs(dx)>12&&Math.abs(dx)>Math.abs(dy)*1.4){
  g.drag=true;const hint=g.row.lastChild;hint.hidden=false;hint.textContent=dx>0?'＋ Play next':'Add to queue ＋';hint.classList.toggle('left',dx<0);
  g.row.firstChild.style.transform='translateX('+Math.max(-115,Math.min(115,dx))+'px)';
 }
});
function resetRow(){if(!rowGesture)return;rowGesture.row.firstChild.style.transform='';rowGesture.row.lastChild.hidden=true;rowGesture=null;}
window.addEventListener('pointerup',e=>{
 const g=rowGesture;if(!g||g.id!==e.pointerId)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y,id=g.row.dataset.track;
 if(g.drag||dxEnough(dx,dy))rowClickBlockedUntil=Date.now()+400;
 resetRow();if(dxEnough(dx,dy)){if(dx>0)addPlayNext(id);else addToQueue(id);}
});
window.addEventListener('pointercancel',resetRow);
$('player').addEventListener('pointerdown',e=>{if(!playerOpened&&e.button===0&&!e.target.closest('.controls,.progress'))miniGesture={id:e.pointerId,x:e.clientX,y:e.clientY};});
window.addEventListener('pointermove',e=>{
 const g=miniGesture;if(!g||g.id!==e.pointerId)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(Math.abs(dx)>12&&Math.abs(dx)>Math.abs(dy)*1.4){$('playing').style.transform='translateX('+Math.max(-100,Math.min(100,dx))+'px)';$('playing').style.opacity=String(Math.max(.25,1-Math.abs(dx)/150));}
});
function resetMiniGesture(){$('playing').style.transform='';$('playing').style.opacity='';miniGesture=null;}
window.addEventListener('pointerup',e=>{const g=miniGesture;if(!g||g.id!==e.pointerId)return;const dx=e.clientX-g.x,dy=e.clientY-g.y;resetMiniGesture();if(dxEnough(dx,dy)){miniClickBlockedUntil=Date.now()+400;dismissPlayback();}});
$('player').addEventListener('pointerdown',e=>{if(playerOpened&&!e.target.closest('.mini-art,.controls,.progress,.queue-gesture-row,#queueDock,.queue-choices,#close-player'))backGesture={id:e.pointerId,x:e.clientX,y:e.clientY};});
window.addEventListener('pointerup',e=>{const g=backGesture;if(!g||g.id!==e.pointerId)return;backGesture=null;const dx=e.clientX-g.x,dy=e.clientY-g.y;if(dx<-60&&dxEnough(dx,dy))expandPlayer(false);});
window.addEventListener('pointercancel',()=>{resetMiniGesture();backGesture=null;});
const albumSpot=$('playing').firstChild;
let coverGesture=null,lastEdgeTap=null,badgeTimer;
function hideGesture(){clearTimeout(badgeTimer);albumSpot.querySelector('.cover-feedback')?.remove();}
function showGesture(text,delay=650){
 hideGesture();const seek=text!== '2×',right=text.startsWith('+');
 const box=create('span',null,'cover-feedback '+(seek?(right?'seek-right':'seek-left'):'rate'));
 if(seek){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 48 26');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',right?'M6 3L21 13 6 23Z M24 3L39 13 24 23Z':'M42 3L27 13 42 23Z M24 3L9 13 24 23Z');svg.append(path);
  box.append(svg,create('span','10 seconds','seek-label'));
 }else box.append(create('b','2×'));
 box.setAttribute('aria-label',seek?(right?'Forward 10 seconds':'Back 10 seconds'):'Double speed');albumSpot.append(box);
 badgeTimer=setTimeout(hideGesture,delay);
}
function releaseCoverGesture(){const g=coverGesture;if(!g)return;clearTimeout(g.timer);if(g.held){audio.playbackRate=g.rate;hideGesture();}coverGesture=null;}
albumSpot.addEventListener('contextmenu',e=>e.preventDefault());
albumSpot.addEventListener('dragstart',e=>e.preventDefault());
albumSpot.addEventListener('pointerdown',e=>{
 if(!playerOpened||e.button!==0||e.target.closest('.lyrics-toggle'))return;
 releaseCoverGesture();const g={id:e.pointerId,x:e.clientX,y:e.clientY,rate:audio.playbackRate,held:false,moved:false,lyrics:!!e.target.closest('.lyrics-panel')};coverGesture=g;
 if(e.pointerType==='mouse'&&!g.lyrics)albumSpot.setPointerCapture?.(e.pointerId);
 g.timer=setTimeout(()=>{if(coverGesture===g&&!g.moved&&!audio.paused){g.held=true;lastEdgeTap=null;audio.playbackRate=2;showGesture('2×',100000);}},450);
});
albumSpot.addEventListener('pointermove',e=>{const g=coverGesture;if(!g||g.id!==e.pointerId)return;if(Math.hypot(e.clientX-g.x,e.clientY-g.y)>15){g.moved=true;lastEdgeTap=null;clearTimeout(g.timer);if(g.held){audio.playbackRate=g.rate;g.held=false;hideGesture();}}});
albumSpot.addEventListener('pointerup',e=>{
 const g=coverGesture;if(!g||g.id!==e.pointerId)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(g.held||g.moved)lyricsGestureAt=Date.now();
 if(g.moved&&!g.lyrics&&dx<-60&&dxEnough(dx,dy)){releaseCoverGesture();expandPlayer(false);return;}
 if(!g.held&&!g.moved){const rect=albumSpot.getBoundingClientRect(),x=(e.clientX-rect.left)/rect.width,edge=x<.34?'left':x>.66?'right':null;
  if(edge&&lastEdgeTap?.edge===edge&&Date.now()-lastEdgeTap.time<360){const delta=edge==='left'?-10:10;if(Number.isFinite(audio.duration)){audio.currentTime=Math.max(0,Math.min(audio.duration,audio.currentTime+delta));showGesture(delta>0?'+10 s':'−10 s');lyricsGestureAt=Date.now();lyricsUserAt=0;}lastEdgeTap=null;}
  else lastEdgeTap=edge?{edge,time:Date.now()}:null;
 }
 releaseCoverGesture();
});
albumSpot.addEventListener('pointercancel',()=>{lastEdgeTap=null;releaseCoverGesture();});albumSpot.addEventListener('lostpointercapture',releaseCoverGesture);
 albumSpot.addEventListener('scroll',()=>{lastEdgeTap=null;releaseCoverGesture();},{capture:true,passive:true});
window.addEventListener('blur',releaseCoverGesture);
document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseCoverGesture();});
$('search').oninput=e=>{selection.query=e.target.value;clearTimeout(searchRenderTimer);searchRenderTimer=setTimeout(()=>{render();prepareSearch();},100);};$('sort').onchange=e=>{selection.sort=e.target.value;render();};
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
 if(!activeListen||!db||resetting)return;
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
window.addEventListener('pagehide',()=>{checkpoint(true);storeListening('page closed');if(db&&!restoring)void op('settings','put',[config(),'player'],true).catch(()=>{});});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){checkpoint(true);storeListening('background');if(db&&!restoring)void op('settings','put',[config(),'player'],true).catch(()=>{});}});
function statsFor(days){
 const since=days?Date.now()-days*86400000:0;
 const records=[...listenRecords.values()].filter(r=>Date.parse(r.startedAt)>=since);
 const tracks=new Map(),plays=new Map();
 for(const r of records){
   const edited=byId(r.trackId),meta=edited?.metadataEdited?edited:r;
   const k=JSON.stringify([meta.title,meta.artist,meta.album]),seconds=Number(r.listenedSeconds)||0;
   const t=tracks.get(k)||{title:meta.title,artist:meta.artist,album:meta.album,seconds:0,plays:0};t.seconds+=seconds;tracks.set(k,t);
   const id=r.playId||r.id,p=plays.get(id)||{key:k,seconds:0,duration:r.trackDurationSeconds};p.seconds+=seconds;plays.set(id,p);
 }
 for(const p of plays.values())if(p.seconds>=Math.min(30,(p.duration||60)/2))tracks.get(p.key).plays++;
 const sorted=[...tracks.values()].sort((a,b)=>b.seconds-a.seconds),artists=new Map();
 for(const t of sorted){
   const a=artists.get(t.artist)||{artist:t.artist,seconds:0,plays:0};
   a.seconds+=t.seconds;a.plays+=t.plays;artists.set(t.artist,a);
 }
 return {records,total:records.reduce((sum,r)=>sum+(Number(r.listenedSeconds)||0),0),tracks:sorted,plays:sorted.reduce((sum,t)=>sum+t.plays,0),artists:[...artists.values()].sort((a,b)=>b.seconds-a.seconds)};
}
function durationLabel(n){return n>=3600?Math.floor(n/3600)+'h '+Math.floor(n%3600/60)+'m':Math.floor(n/60)+'m '+Math.floor(n%60)+'s';}
function playCountLabel(n){return n+' '+(n===1?'play':'plays');}
function statArt(t){const song=songs.find(s=>tagKey(s.title)===tagKey(t.title)&&tagKey(s.artist)===tagKey(t.artist)&&tagKey(s.album)===tagKey(t.album));return art(song,'stat-art');}
function statBar(label,sub,seconds,max,{rank=null,artwork=null,plays=0}={}){
 const row=create('div',null,'stat-bar-row'+(rank==null?' artist':''));
 if(rank!=null)row.append(create('span',String(rank),'rank'),artwork);
 const copy=create('div',null,'stat-bar-label'),meter=create('div',null,'stat-meter'),fill=create('i');
 fill.style.width=(Math.max(0,Math.min(1,seconds/(max||1)))*100)+'%';meter.append(fill);
 copy.append(create('b',label));if(sub)copy.append(create('small',sub));copy.append(meter);
 const values=create('div',null,'stat-values');values.append(create('span',playCountLabel(plays),'stat-plays'),create('span',durationLabel(seconds),'stat-time'));
 row.append(copy,values);return row;
}
function renderStats(box){
 const stats=statsFor(statsDays),head=create('div',null,'stats-head'),filters=create('div',null,'stats-filters');
 for(const [days,label] of [[7,'7 days'],[30,'30 days'],[0,'All time']]){
  const b=button(label,()=>{statsDays=days;render()});b.setAttribute('aria-pressed',String(days===statsDays));filters.append(b);
 }
 head.append(filters);box.append(head);
 const cards=create('div',null,'stats-cards');
 for(const [value,label] of [[durationLabel(stats.total),'listened'],[String(stats.plays),'plays'],[String(stats.tracks.length),'songs']]){
  const x=create('div');x.append(create('strong',value),create('small',label));cards.append(x);
 }box.append(cards);
 const top=create('section',null,'stats-section');top.append(create('h3','most listened'));
 const t=stats.tracks[0];
 if(t){const hero=create('div',null,'stats-hero'),copy=create('div',null,'stats-hero-copy');copy.append(create('span','#1','rank'),create('b',t.title),create('small',t.artist),create('strong',playCountLabel(t.plays)),create('span',durationLabel(t.seconds),'stat-time'));hero.append(statArt(t),copy);top.append(hero);
  for(const [i,row] of stats.tracks.slice(1,20).entries())top.append(statBar(row.title,row.artist,row.seconds,t.seconds,{rank:i+2,artwork:statArt(row),plays:row.plays}));
 }else top.append(create('p','No listening history yet.','empty'));
 box.append(top);
 if(stats.artists.length){const artists=create('section',null,'stats-section');artists.append(create('h3','top artists'));const max=stats.artists[0].seconds;for(const row of stats.artists.slice(0,10))artists.append(statBar(row.artist,null,row.seconds,max,{plays:row.plays}));box.append(artists);}
 box.append(button('↓ Export listening history',exportHistory,'stats-export'));
}
function exportHistory(){
 storeListening('export');const stats=statsFor(0),date=new Date().toISOString().slice(0,10);
 const daily=new Map();for(const r of stats.records){const day=r.startedAt.slice(0,10);daily.set(day,(daily.get(day)||0)+r.listenedSeconds);}
 const lines=['# Music listening history', 'Exported: '+new Date().toISOString(),'Source: local Music PWA; no server tracking',
 'Total listened seconds: '+Math.round(stats.total),'Meaningful plays: '+stats.plays,'Unique tracks: '+stats.tracks.length,
 '', '# Daily listening seconds (UTC)', ...[...daily].sort().map(([day,seconds])=>JSON.stringify({day,seconds:Math.round(seconds)})), '', '# Top artists', ...stats.artists.map(({artist,seconds,plays})=>JSON.stringify({artist,seconds:Math.round(seconds),plays})), '', '# Top tracks by listening seconds', ...stats.tracks.map(t=>JSON.stringify(t)),
 '', '# Individual playback segments (JSON Lines)', ...stats.records.sort((a,b)=>Date.parse(a.startedAt)-Date.parse(b.startedAt)).map(r=>JSON.stringify(r))];
 const blob=new Blob([lines.join('\n')],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),a=create('a');
 a.href=url;a.download='Music-listening-history-'+date+'.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

if(window.history.state?.musicNowPlaying)window.history.replaceState({...window.history.state,musicNowPlaying:false},'');
try{db=await openDB();const [indexed,records,folders,saved]=await Promise.all([op('songs','getAll'),op('listening','getAll'),op('settings','get',['linked-folders']),op('settings','get',['player'])]);replaceSongs(indexed);listenRecords=new Map(records.map(r=>[r.id,r]));linkedFolders=folders||[];if(saved){restoring=true;queue=(saved.queue||[]).filter(id=>byId(id));sourceQueue=(saved.sourceQueue||queue).filter(id=>byId(id));manualNext=(saved.manualNext||[]).filter(id=>queue.includes(id));manualTail=(saved.manualTail||[]).filter(id=>queue.includes(id));continuationTail=(saved.continuationTail||[]).filter(id=>queue.includes(id));queueExcluded=(saved.queueExcluded||[]).filter(id=>byId(id));continuationMode=['source','nearby','random'].includes(saved.continuationMode)?saved.continuationMode:'source';queueOrigin=saved.queueOrigin||'Library';repeat=saved.autoplay===false?3:[0,1,2,3].includes(saved.repeat)?saved.repeat:0;shuffle=!!saved.shuffle;if(byId(saved.current)){current=saved.current;lastKnownPosition=restoreCheckpoint(saved);pendingSeek={id:current,time:lastKnownPosition};normalizeManualQueue(current);render();void play(saved.current,{resume:true,time:lastKnownPosition}).finally(()=>{restoring=false;checkpoint(true);});}else restoring=false;}}catch(e){notice('Local library unavailable: '+e.message);}
render();revealPivot(selection.view);clock();updateLibraryProgress();restoreSleepTimer();
async function upgradeLocalFlac(){
 const old=songs.filter(s=>s.audio&&/\.flac$/i.test(s.name)&&s.tagVersion!==2);
 for(let i=0;i<old.length;i+=6){
  const batch=await Promise.all(old.slice(i,i+6).map(async s=>{try{
    const file=s.audio.name?s.audio:new File([s.audio],s.name),tags=await readTags(file);
    return {...s,...tags,tagVersion:2,cover:tags.cover||s.cover};
  }catch{return null;}}));
  const good=batch.filter(Boolean);if(good.length){await writeBatch(good);const map=new Map(good.map(s=>[s.id,s]));replaceSongs(songs.map(s=>map.get(s.id)||s));render();if(map.has(current))setSession(byId(current));}
 }
}
if(linkedFolders.length)setTimeout(()=>void syncFolders({force:true}),songs.length?1100:0);else if(!localStorage.getItem('music-library-prompted')){localStorage.setItem('music-library-prompted','1');libraryDialog.showModal();}if(db&&!linkedFolders.length)void upgradeLocalFlac().catch(()=>{});if('serviceWorker'in navigator){const previousController=navigator.serviceWorker.controller;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!previousController)return;if(audio.paused&&!wantsPlayback&&!current&&!folderSyncBusy&&!metadataBusy)location.reload();else notice('New version ready. Reload when you finish listening.');},{once:true});navigator.serviceWorker.register('./sw.js?v=1.1-r10',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{});}
