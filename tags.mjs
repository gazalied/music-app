const ascii=(b,a,z)=>String.fromCharCode(...b.subarray(a,z));
function text(b,enc){try{const what=['windows-1252','utf-16','utf-16be','utf-8'][enc]||'utf-8',be=enc===1&&b[0]===254&&b[1]===255;return new TextDecoder(be?'utf-16be':what).decode(b).replace(/^\ufeff|\0.*$/gs,'').trim();}catch{return ''}}
const uint=(b,i,n,shift=8)=>{let v=0;for(let j=0;j<n;j++)v=v*(1<<shift)+(b[i+j]||0);return v};
const clean=b=>b.filter((n,i)=>!(n===0&&i&&b[i-1]===255));
function split(b,start,wide){for(let p=start;p<b.length;p+=wide?2:1)if(!b[p]&&(!wide||!b[p+1]))return p+(wide?2:1);return b.length}
// ID3 strings terminate on character boundaries; UTF-16 BOMs may be inherited
// from the preceding description/fragment when absent on a later fragment.
function lyricFrame(q,synchronized){
 if(q.length<(synchronized?7:5)||q[0]>3)return null;
 const enc=q[0],wide=enc===1||enc===2;
 if(synchronized&&q[4]!==2)return null; // MPEG frame counts cannot be treated as milliseconds.
 const start=synchronized?6:4;
 let be=enc===2;
 const read=(a,b)=>{
   if(enc===1&&b-a>=2){
     if(q[a]===254&&q[a+1]===255)be=true;
     if(q[a]===255&&q[a+1]===254)be=false;
   }
   return new TextDecoder(wide?(be?'utf-16be':'utf-16le'):enc===3?'utf-8':'windows-1252').decode(q.subarray(a,b));
 };
 const scan=(from)=>{for(let p=from;p+(wide?1:0)<q.length;p+=wide?2:1)if(!q[p]&&(!wide||!q[p+1]))return p;return -1;};
 let end=scan(start);if(end<0)return null;
 read(start,end);
 let pos=end+(wide?2:1);
 if(!synchronized){const plain=read(pos,q.length).replace(/\0[\s\S]*$/,'').replace(/\r\n?/g,'\n').trim();return plain||null;}
 const synced=[];
 while(pos<q.length&&synced.length<10000){
   end=scan(pos);if(end<0)break;
   const text=read(pos,end);pos=end+(wide?2:1);if(pos+4>q.length)break;
   const time=uint(q,pos,4)/1000;pos+=4;
   if(text.trim())synced.push({time,text});
 }
 return synced.length?synced.sort((a,b)=>a.time-b.time):null;
}
function keepLyrics(m,type,value){
 if(!value)return;
 m.lyrics??={plain:'',synced:[]};
 if(type==='plain'&&!m.lyrics.plain)m.lyrics.plain=value;
 if(type==='synced'&&!m.lyrics.synced.length)m.lyrics.synced=value;
}
const setText=(m,key,value)=>{if(key&&value)m[key]=value};
const decodeUtf8=b=>new TextDecoder('utf-8').decode(b).trim();
function flacComments(bytes,m){
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let p=0;
 const u=()=>{if(p+4>bytes.length)throw Error('Truncated comment');const n=d.getUint32(p,true);p+=4;return n;};
 const str=n=>{if(n>bytes.length-p)throw Error('Truncated comment');const value=decodeUtf8(bytes.subarray(p,p+n));p+=n;return value;};
 str(u());const count=Math.min(u(),10000);
 for(let i=0;i<count;i++){const v=str(u()),cut=v.indexOf('=');if(cut<0)continue;const key=v.slice(0,cut).toUpperCase(),value=v.slice(cut+1);const k={TITLE:'title',ARTIST:'artist',ALBUM:'album',TRACKNUMBER:'track'}[key];if(k)setText(m,k,k==='track'?parseInt(value,10)||0:value);else if(key==='LYRICS'||key==='UNSYNCEDLYRICS')keepLyrics(m,'plain',value.trim());}
}
function flacPicture(bytes,m){
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let p=0;
 const u=()=>{if(p+4>bytes.length)throw Error('Truncated picture');const n=d.getUint32(p,false);p+=4;return n;};
 const take=n=>{if(n>bytes.length-p)throw Error('Truncated picture');const b=bytes.subarray(p,p+n);p+=n;return b};
 const type=u(),mime=decodeUtf8(take(u()));take(u());u();u();u();u();const data=take(u());
 if(data.length&&data.length<=8*1024*1024&&['image/jpeg','image/png','image/gif','image/webp'].includes(mime)&&(!m.cover||type===3))m.cover=new Blob([data],{type:mime});
}
async function readFLAC(file,m,onlyLyrics){
 let p=4;
 for(let i=0;i<100&&p+4<=file.size&&p<24*1024*1024;i++){
   const h=new Uint8Array(await file.slice(p,p+4).arrayBuffer());if(h.length<4)break;
   const last=!!(h[0]&128),type=h[0]&127,n=uint(h,1,3);p+=4;if(p+n>file.size)break;
   if((type===4||type===6&&!onlyLyrics)&&n<=12*1024*1024)try{
     const b=new Uint8Array(await file.slice(p,p+n).arrayBuffer());if(type===4)flacComments(b,m);else flacPicture(b,m);
   }catch{}
   p+=n;if(last)break;
 }
 return m;
}
// A sequence of replacement/question marks is lost metadata, not a Japanese title.
export function damagedTitle(value){const t=String(value??'').trim();return /\ufffd/.test(t)||(/\?{2,}/.test(t)&&!/[\p{L}\p{N}]/u.test(t));}
export function repairTitle(song,filename=song.name??''){
 if(!damagedTitle(song.title))return song;
 const stem=String(filename).replace(/\.[^.]+$/,'').trim();
 const good=stem&&!damagedTitle(stem)&&/[\p{L}\p{N}]/u.test(stem);
 return {...song,title:good?stem:(song.track?'Unknown title (track '+song.track+')':'Unknown title'),titleDamaged:true};
}
export async function readTags(file){const m=repairTitle(await readMetadata(file,false),file.name);return {...m,titleDamaged:!!m.titleDamaged,titleRepairVersion:1};}
export async function readLyrics(file){return (await readMetadata(file,true)).lyrics;}
async function readMetadata(file,onlyLyrics){
 const name=file.name??'', ext=name.split('.').pop().toLowerCase(),m={title:name.replace(/\.[^.]+$/,''),artist:'Unknown artist',album:'Unknown album',track:0,cover:null,lyrics:null};
 const head=new Uint8Array(await file.slice(0,10).arrayBuffer()),id=ascii(head,0,3);if(ascii(head,0,4)==='fLaC')return readFLAC(file,m,onlyLyrics);const fallback=async()=>{
  if(file.size<128)return;
  const q=new Uint8Array(await file.slice(-128).arrayBuffer());
  if(ascii(q,0,3)!=='TAG')return;
  for(const [k,a,z,unknown] of [['title',3,33,name.replace(/\.[^.]+$/,'')],['artist',33,63,'Unknown artist'],['album',63,93,'Unknown album']])if(m[k]===unknown)setText(m,k,text(q.subarray(a,z),0));
  if(!m.track&&!q[125])m.track=q[126];
 };
 if(id==='ID3'&&[2,3,4].includes(head[3])){
  const v=head[3], limit=Math.min(uint(head,6,4,7),file.size-10,24*1024*1024),fields={TIT2:'title',TT2:'title',TPE1:'artist',TP1:'artist',TALB:'album',TAL:'album',TRCK:'track',TRK:'track'};
  let b=new Uint8Array(await file.slice(10,10+limit).arrayBuffer());if(v<4&&(head[5]&128))b=clean(b);
  let p=(head[5]&64)&&v>2?(v===3?4+uint(b,0,4):uint(b,0,4,7)):0;
  for(let i=0;i<8000&&p+(v===2?6:10)<=b.length;i++){
   const name=ascii(b,p,p+(v===2?3:4)),n=v===2?uint(b,p+3,3):uint(b,p+4,4,v===4?7:8),flags=v===2?0:b[p+9];p+=v===2?6:10;if(!/^[A-Z0-9]{3,4}$/.test(name)||!n||p+n>b.length)break;
   let q=b.subarray(p,p+n);p+=n;if(v===3&&(flags&224)||v===4&&(flags&76))continue;
   if(v===4&&((head[5]&128)||(flags&2)))q=clean(q);if(v===4&&(flags&1))q=q.subarray(4);
   if(name==='USLT'||name==='ULT')keepLyrics(m,'plain',lyricFrame(q,false));
   if(name==='SYLT'||name==='SLT')keepLyrics(m,'synced',lyricFrame(q,true));
   if(!onlyLyrics&&fields[name]){const val=text(q.subarray(1),q[0]);setText(m,fields[name],fields[name]==='track'?parseInt(val,10)||0:val);}
   if(!onlyLyrics&&(name==='APIC'||name==='PIC')){
     const j=name==='PIC'?4:split(q,1,false),kind=q[j],mime=name==='PIC'?({'JPG':'image/jpeg','PNG':'image/png'}[ascii(q,1,4)]||'application/octet-stream'):ascii(q,1,j-1);
     const img=q.subarray(split(q,j+1,q[0]===1||q[0]===2));if(img.length&&['image/jpeg','image/png','image/webp','image/gif'].includes(mime)&&(!m.cover||kind===3))m.cover=new Blob([img],{type:mime});
   }
  }
 }
 if(!onlyLyrics&&ext==='mp3')await fallback();return m;
}