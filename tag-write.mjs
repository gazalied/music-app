// Local, lossless tag writer. Audio is never decoded or recompressed: slices of
// the original File are joined with fresh metadata. Refuse uncommon layouts
// we cannot safely interpret instead of guessing where the audio starts.
import {TIMED_LYRICS_KEY,normalizeSyncedLyrics,readUserTextFrame} from './tags.mjs?v=1.1-r10';
const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const MAX_META=24*1024*1024, MAX_FIELD=512*1024;
const ascii=(b,p,n)=>String.fromCharCode(...b.subarray(p,p+n));
const bytes=async(f,start,end)=>new Uint8Array(await f.slice(start,end).arrayBuffer());
function fail(s){throw new Error(s);}
function concat(parts){let len=0;for(const p of parts)len+=p.length;const out=new Uint8Array(len);let pos=0;for(const p of parts){out.set(p,pos);pos+=p.length;}return out;}
function integer(b,p,n,bits=8){let k=0;for(let i=0;i<n;i++){if(p+i>=b.length||bits===7&&b[p+i]>127)fail('Invalid metadata size');k=k*2**bits+b[p+i];}return k;}
function putInteger(k,n,bits=8){if(!Number.isInteger(k)||k<0||k>=2**(n*bits))fail('Metadata is too large');const out=new Uint8Array(n);for(let i=n-1;i>=0;i--){out[i]=k%(2**bits);k=Math.floor(k/2**bits);}return out;}
function fields(edits){const out={};for(const k of ['title','artist','album','track','lyrics']){if(edits[k]===undefined)continue;const s=String(edits[k]??'').replace(/\r\n?/g,'\n');if(s.includes('\0'))fail('Metadata cannot contain NUL characters');if(enc.encode(s).length>MAX_FIELD)fail('A metadata field is too long');if(k==='track'&&s.trim()&&!/^\d+(?:\/\d+)?$/.test(s.trim()))fail('Track must be a number or a number/total');out[k]=k==='lyrics'?s:s.trim();}
 if(edits.syncedLyrics!==undefined){
  const timed=normalizeSyncedLyrics(edits.syncedLyrics);
  out.lyrics=timed.plain;
  out.syncedLyrics=timed.synced;
 }
 return out;}
export function supportedEditable(file){return /\.(?:mp3|flac)$/i.test(typeof file==='string'?file:file?.name??'');}
function wrap(file,parts,type){return new File(parts,file.name||('edited.'+(type==='audio/flac'?'flac':'mp3')),{type:file.type||type,lastModified:file.lastModified??Date.now()});}
function utf16(s){const b=new Uint8Array(2+s.length*2);b.set([255,254]);for(let i=0;i<s.length;i++){const u=s.charCodeAt(i);b[2+i*2]=u&255;b[3+i*2]=u>>8;}return b;}
function id3Frame(id,content,ver){return concat([enc.encode(id),putInteger(content.length,ver===2?3:4,ver===4?7:8),ver===2?new Uint8Array(0):new Uint8Array(2),content]);}
function makeId3Field(id,k,s,ver){const modern=ver===4,body=modern?enc.encode(s):utf16(s);if(k==='lyrics')return id3Frame(id,concat([new Uint8Array([modern?3:1,0x75,0x6e,0x64]),modern?new Uint8Array([0]):new Uint8Array([255,254,0,0]),body]),ver);return id3Frame(id,concat([new Uint8Array([modern?3:1]),body]),ver);}
function makeTimedFields(rows,ver){
 const modern=ver===4,encoding=modern?3:1,term=new Uint8Array(modern?1:2);
 const encode=modern?s=>enc.encode(s):utf16;
 const fragments=[];
 for(const [i,row] of rows.entries()){
  // SYLT has one flat timeline, but its timestamps can still preserve
  // all explicit fragment starts from simultaneous voices. Keep the full
  // voice structure, durations and exact precision in the companion field.
  // When a line lacks explicit fragment timing, use its whole-line start.
  const timed=row.words?.length&&row.words.every(w=>w.time!==null&&w.time>=row.time);
  const words=timed?row.words.filter(w=>w.text.length):[];
  if(words.length){
   for(const [j,w] of words.entries())fragments.push({time:w.time,text:(i&&j===0?'\n':'')+w.text});
  }else fragments.push({time:row.time,text:(i?'\n':'')+row.text});
 }
 // Sort chronologically (stable for coincident starts); a different
 // vocalist starting does not truncate or discard the previous fragment.
 fragments.sort((a,b)=>a.time-b.time);
 // SYLT timestamps are uint32 milliseconds; the JSON companion preserves
 // exact numeric precision, cue/word ends, fragment text and vocalist roles.
 const body=concat([new Uint8Array([encoding,0x75,0x6e,0x64,2,1]),encode('Music'),term,
   ...fragments.flatMap(f=>[encode(f.text),term,putInteger(Math.round(f.time*1000),4)])]);
 const payload=JSON.stringify({synced:rows});
 const custom=concat([new Uint8Array([encoding]),encode(TIMED_LYRICS_KEY),term,encode(payload)]);
 return [id3Frame(ver===2?'SLT':'SYLT',body,ver),id3Frame(ver===2?'TXX':'TXXX',custom,ver)];
}
function validMp3Head(h){return h.length>=4&&h[0]===255&&(h[1]&224)===224&&((h[1]>>3)&3)!==1&&((h[1]>>1)&3)===1&&((h[2]>>4)&15)!==15&&((h[2]>>2)&3)!==3;}
async function editMp3(file,edit){
 let ver=4,offset=0,preserved=[];
 const h=await bytes(file,0,10);
 if(ascii(h,0,3)==='ID3'){
  if(h.length!==10||![2,3,4].includes(h[3])||h[4]!==0||h[5]!==0)fail('Unsupported ID3 layout (extended, unsynchronized, compressed or footer tags). The original file is unchanged.');
  ver=h[3];const size=integer(h,6,4,7);offset=10+size;if(size>MAX_META||offset>file.size)fail('Invalid or oversized ID3 tag');
  const tag=await bytes(file,10,offset),fhead=ver===2?6:10,idlen=ver===2?3:4;
  const targets=ver===2?{TT2:'title',TP1:'artist',TAL:'album',TRK:'track',ULT:'lyrics'}:{TIT2:'title',TPE1:'artist',TALB:'album',TRCK:'track',USLT:'lyrics'};
  let p=0;
  while(p<tag.length){
   if(tag[p]===0){if(tag.subarray(p).some(b=>b!==0))fail('Invalid ID3 padding');break;}
   if(p+fhead>tag.length)fail('Truncated ID3 frame');
   const id=ascii(tag,p,idlen);if(!(ver===2?/^[A-Z0-9]{3}$/:/^[A-Z0-9]{4}$/).test(id))fail('Unknown ID3 frame format');
   const size=integer(tag,p+idlen,ver===2?3:4,ver===4?7:8),end=p+fhead+size;if(!size||end>tag.length)fail('Invalid ID3 frame size');
   const k=targets[id];
   const syncedTarget=Object.hasOwn(edit,'syncedLyrics')&&
     ((id==='SYLT'||id==='SLT')||((id==='TXXX'||id==='TXX')&&readUserTextFrame(tag.subarray(p+fhead,end))?.description===TIMED_LYRICS_KEY));
   if(k&&Object.hasOwn(edit,k)||syncedTarget){if(ver!==2&&(tag[p+8]!==0||tag[p+9]!==0))fail('Cannot safely edit a protected or encoded ID3 frame');}
   else preserved.push(tag.subarray(p,end));
   p=end;
  }
 }
 if(!validMp3Head(await bytes(file,offset,offset+4)))fail('No recognizable MPEG Layer III audio after the tag. The original file is unchanged.');
 let audioEnd=file.size,legacy=null;
 if(file.size-offset>=128){const end=await bytes(file,file.size-128,file.size);if(ascii(end,0,3)==='TAG'){
  // ID3v1 fields overlap modern tags; remove old versions of edited fields so
  // a deleted title/artist/album/track cannot reappear via legacy fallback.
  legacy=end;audioEnd-=128;for(const [k,p,n] of [['title',3,30],['artist',33,30],['album',63,30]])if(Object.hasOwn(edit,k))legacy.fill(0,p,p+n);
  if(Object.hasOwn(edit,'track')&&legacy[125]===0)legacy[126]=0;
 }}
 const ids=ver===2?{title:'TT2',artist:'TP1',album:'TAL',track:'TRK',lyrics:'ULT'}:{title:'TIT2',artist:'TPE1',album:'TALB',track:'TRCK',lyrics:'USLT'};
 for(const [k,s] of Object.entries(edit))if(k!=='syncedLyrics'&&s)preserved.push(makeId3Field(ids[k],k,s,ver));
 if(Object.hasOwn(edit,'syncedLyrics'))preserved.push(...makeTimedFields(edit.syncedLyrics,ver));
 const length=preserved.reduce((sum,b)=>sum+b.length,0);
 if(length>MAX_META)fail('Edited ID3 tag is too large');
 const header=concat([enc.encode('ID3'),new Uint8Array([ver,0,0]),putInteger(length,4,7)]);
 return wrap(file,[header,...preserved,file.slice(offset,audioEnd),...(legacy?[legacy]:[])],'audio/mpeg');
}
function decodeVorbisComment(data,edit){
 let p=0;
 const getInt=()=>{if(p+4>data.length)fail('Truncated Vorbis comment');const n=new DataView(data.buffer,data.byteOffset+p,4).getUint32(0,true);p+=4;return n;};
 const take=(n)=>{if(n>data.length-p)fail('Invalid Vorbis comment length');const b=data.subarray(p,p+n);p+=n;return b;};
 const vendor=take(getInt()),count=getInt();if(count>10000)fail('Too many Vorbis comments');
 const comments=[],keys={TITLE:'title',ARTIST:'artist',ALBUM:'album',TRACKNUMBER:'track',LYRICS:'lyrics',UNSYNCEDLYRICS:'lyrics',[TIMED_LYRICS_KEY]:'syncedLyrics'};
 for(let i=0;i<count;i++){const raw=take(getInt()),split=raw.indexOf(61);if(split<1)fail('Invalid Vorbis comment');let name;try{name=dec.decode(raw.subarray(0,split)).toUpperCase();}catch{fail('Invalid Vorbis field name');}if(!Object.hasOwn(edit,keys[name]))comments.push(raw);}
 if(p!==data.length)fail('Unexpected bytes after Vorbis comments');
 comments.push(...newComments(edit));
 return buildComments(vendor,comments);
}
function newComments(edit){
 const names={title:'TITLE',artist:'ARTIST',album:'ALBUM',track:'TRACKNUMBER',lyrics:'LYRICS',syncedLyrics:TIMED_LYRICS_KEY};
 return Object.entries(edit).filter(([,s])=>s).map(([k,s])=>enc.encode(names[k]+'='+(k==='syncedLyrics'?JSON.stringify({synced:s}):s)));
}
function buildComments(vendor,comments){if(comments.length>10000)fail('Too many Vorbis comments');const u=n=>putInteger(n,4).reverse();return concat([u(vendor.length),vendor,u(comments.length),...comments.flatMap(b=>[u(b.length),b])]);}
async function editFlac(file,edit){
 if(ascii(await bytes(file,0,4),0,4)!=='fLaC')fail('Only native FLAC files are supported');
 let p=4,blocks=[],ended=false,seenComment=false;
 while(!ended){
  if(blocks.length>=100||p+4>file.size||p>MAX_META)fail('Invalid or oversized FLAC metadata');
  const h=await bytes(file,p,p+4),type=h[0]&127,last=!!(h[0]&128),size=integer(h,1,3);p+=4;
  if(p+size>file.size||p+size>MAX_META||type===127||(!blocks.length&&(type!==0||size!==34))||(blocks.length&&type===0))fail('Invalid FLAC metadata block');
  if(type===4){if(seenComment)fail('Multiple FLAC Vorbis comment blocks are unsupported');seenComment=true;if(size>12*1024*1024)fail('FLAC comment block is too large');blocks.push({type,part:decodeVorbisComment(await bytes(file,p,p+size),edit)});}
  else blocks.push({type,part:file.slice(p,p+size)});
  p+=size;ended=last;
 }
 if(p+2>file.size)fail('FLAC audio is missing');
 const audioHead=await bytes(file,p,p+2);if(audioHead[0]!==255||(audioHead[1]&254)!==248)fail('No recognizable FLAC audio after metadata');
 if(!seenComment){const comment=buildComments(enc.encode('Music'),newComments(edit));blocks.splice(1,0,{type:4,part:comment});}
 const length=4+blocks.reduce((sum,b)=>sum+4+(b.part.size??b.part.length),0);if(length>MAX_META)fail('Edited FLAC metadata is too large');
 const parts=[enc.encode('fLaC')];
 for(const [i,b] of blocks.entries()){const len=b.part.size??b.part.length;if(b.type===4&&len>12*1024*1024)fail('Edited FLAC comment block is too large');parts.push(new Uint8Array([b.type|(i===blocks.length-1?128:0)]),putInteger(len,3),b.part);}
 parts.push(file.slice(p));return wrap(file,parts,'audio/flac');
}
export async function writeEditedTags(file,edits={}){
 if(!supportedEditable(file)||!file?.slice||typeof file.size!=='number')fail('Editing is supported for MP3 and native FLAC files');
 const edit=fields(edits);
 if(!Object.keys(edit).length)return file;
 return /\.flac$/i.test(file.name)?editFlac(file,edit):editMp3(file,edit);
}
