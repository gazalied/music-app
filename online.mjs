// Optional requests concern only the currently selected track's public metadata.
const norm=x=>String(x||'').normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const known=x=>x&&norm(x)!=='unknown artist'&&norm(x)!=='unknown album';
const quoted=x=>'"'+String(x).replace(/([\\"])/g,'\\$1')+'"';
let lastCover=0,lastLyrics=0;
async function get(url,kind){
  const now=Date.now();
  const last=kind==='cover'?lastCover:lastLyrics;
  if(now-last<1100)await new Promise(r=>setTimeout(r,1100-(now-last)));
  if(kind==='cover')lastCover=Date.now();else lastLyrics=Date.now();
  const r=await fetch(url,{signal:AbortSignal.timeout(12000),credentials:'omit',referrerPolicy:'no-referrer'});
  if(r.status===404)return null;
  if(!r.ok)throw Error(r.status===429?'Rate limited; try again later.':'Online service unavailable ('+r.status+').');
  return r;
}
export async function findCover(song){
  if(!known(song.artist)||!known(song.album))throw Error('An artist and album tag are required for a reliable cover match.');
  const q=new URLSearchParams({query:'release:'+quoted(song.album)+' AND artist:'+quoted(song.artist),fmt:'json',limit:'8'});
  const r=await get('https://musicbrainz.org/ws/2/release?'+q,'cover');if(!r)return null;
  const matches=(await r.json()).releases?.filter(x=>norm(x.title)===norm(song.album)&&
    norm(x['artist-credit']?.map(a=>a.name+(a.joinphrase||'')).join(''))===norm(song.artist))||[];
  // Prefer editions with an acknowledged front cover. Do not accept approximate album titles.
  matches.sort((a,b)=>Number(!!b['cover-art-archive']?.front)-Number(!!a['cover-art-archive']?.front));
  for(const item of matches.slice(0,3)){
    if(!/^[0-9a-f-]{36}$/i.test(item.id))continue;
    const image=await get('https://coverartarchive.org/release/'+item.id+'/front-500','cover');
    if(!image)continue;
    const blob=await image.blob();if(blob.type.startsWith('image/')&&blob.size<5*1024*1024&&blob.size)return {blob,release:item.id};
  }
  return null;
}
export async function findLyrics(song,duration){
  if(!known(song.artist))throw Error('An artist tag is required to match the right lyrics.');
  const q=new URLSearchParams({track_name:song.title,artist_name:song.artist});
  if(known(song.album))q.set('album_name',song.album);
  if(Number.isFinite(duration)&&duration>=1&&duration<=3600)q.set('duration',Math.round(duration));
  const r=await get('https://lrclib.net/api/get?'+q,'lyrics');
  if(!r)return null;
  const l=await r.json();
  if(norm(l.trackName)!==norm(song.title)||norm(l.artistName)!==norm(song.artist))return null;
  return l;
}
export function parseLRC(text){
  const lines=[];
  for(const line of String(text||'').split(/\r?\n/)){
    const stamps=[...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const words=line.replace(/\[(\d+):(\d+(?:\.\d+)?)\]/g,'').trim();
    for(const stamp of stamps)lines.push({time:Number(stamp[1])*60+Number(stamp[2]),text:words});
  }
  return lines.sort((a,b)=>a.time-b.time);
}
