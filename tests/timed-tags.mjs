import assert from 'node:assert/strict';
import {readTags,readLyrics,normalizeSyncedLyrics,TIMED_LYRICS_KEY,readUserTextFrame} from '../tags.mjs';
import {writeEditedTags} from '../tag-write.mjs';
const b=(s,e='utf8')=>Buffer.from(s,e), cat=(...parts)=>Buffer.concat(parts.map(p=>Buffer.from(p)));
const size=(n,digits=4,bits=8)=>{const a=Buffer.alloc(digits);for(let i=digits-1;i>=0;i--){a[i]=n%2**bits;n=Math.floor(n/2**bits)}return a;};
const le=n=>{const a=Buffer.alloc(4);a.writeUInt32LE(n);return a;};
const frame=(id,data,v,flags=[])=>cat(b(id),size(data.length,v===2?3:4,v===4?7:8),v===2?Buffer.alloc(0):Buffer.from(flags.length?flags:[0,0]),data);
const tag=(v,...f)=>{const data=cat(...f);return cat(b('ID3'),[v,0,0],size(data.length,4,7),data);};
const raw=Buffer.alloc(834,27);raw.set([255,251,144,100]);raw.set([255,251,144,100],417);
const payload=Buffer.from([255,248,0x12,0x34,0x56,0x78,0x90]);const vorbis=(vendor,comments)=>cat(le(vendor.length),vendor,le(comments.length),...comments.flatMap(c=>[le(c.length),c]));const block=(type,body,last=false)=>cat([type|(last?128:0)],size(body.length,3),body);
const first={plain:'Good day, dunia\n第二行',synced:[{time:1.0001,text:'Good day, dunia',end:2.7,words:[{time:1.0001,end:1.5,text:'Good '},{time:1.5,end:2.0,text:'day, '},{time:2.0,text:'dunia',end:null}]},{time:3.05,text:'第二行'}]};
const second={plain:'Ruang tenang',synced:[{time:0,text:'Ruang tenang',words:[{time:0,text:'Ruang '},{time:1.02,text:'tenang',end:2.1}]}]};
// Invented lyric-only timing fixture: lead sustains a fragment through the
// backing vocalist's entrance, and two cues share the same start.
const voices={plain:'First river flows\nEcho through air\nQuiet',synced:[
 {time:5.125,text:'First river flows',end:11,agent:'lead',words:[{time:5.125,end:6.2,text:'First '},{time:6.2,end:9.5,text:'river '},{time:9.5,end:11,text:'flows'}]},
 {time:7.3,text:'Echo through air',end:10.7,agent:'backing',role:'x-bg',words:[{time:7.3,end:8,text:'Echo '},{time:8,end:10.1,text:'through '},{time:10.1,end:10.7,text:'air'}]},
 {time:7.3,text:'Quiet',end:8.5,agent:'vocalist_三',role:'x-bg'}
]};
assert.deepEqual(normalizeSyncedLyrics(voices),voices,'normalization retains actor identity, role, overlap and sustain');
const checkVoices=async(file,audio,other)=>{
 const out=await writeEditedTags(file,{syncedLyrics:voices});
 assert.deepEqual(await readLyrics(out),voices);assert.deepEqual((await readTags(out)).lyrics,voices);
 assert.deepEqual(Buffer.from(await out.slice(-audio.length).arrayBuffer()),audio);if(other)assert(Buffer.from(await out.arrayBuffer()).includes(other));
 const renamed=await writeEditedTags(out,{title:'Rename without editing lyrics'});
 assert.deepEqual(await readLyrics(renamed),voices,'ordinary metadata edit preserves all vocals');
 assert.deepEqual(Buffer.from(await renamed.slice(-audio.length).arrayBuffer()),audio);
 const legacy=await writeEditedTags(renamed,{syncedLyrics:first});
 assert.deepEqual(await readLyrics(legacy),normalizeSyncedLyrics(first),'legacy lyric replacement removes obsolete vocalist fields');
 return out;
};
const standardMp3=async(file,v)=>{
 const arr=Buffer.from(await file.arrayBuffer());
 const fhead=v===2?6:10,ilen=v===2?3:4,readSize=(pos,n,bits)=>{let x=0;for(let i=0;i<n;i++)x=x*2**bits+arr[pos+i];return x;};
 const end=10+readSize(6,4,7);let p=10,frames=[];
 while(p<end){
  const n=readSize(p+ilen,v===2?3:4,v===4?7:8),q=p+fhead+n,frameId=arr.subarray(p,p+ilen).toString('ascii');
  const custom=(frameId==='TXX'||frameId==='TXXX')&&readUserTextFrame(arr.subarray(p+fhead,q))?.description===TIMED_LYRICS_KEY;
  if(!custom)frames.push(arr.subarray(p,q));p=q;
 }
 return await readLyrics(new File([tag(v,...frames),raw],'std.mp3'));
};

const check=async(file,audio,other)=>{
 const out=await writeEditedTags(file,{syncedLyrics:first});assert.deepEqual(await readLyrics(out),normalizeSyncedLyrics(first));assert.deepEqual((await readTags(out)).lyrics,normalizeSyncedLyrics(first));assert.deepEqual(Buffer.from(await out.slice(-audio.length).arrayBuffer()),audio);if(other)assert(Buffer.from(await out.arrayBuffer()).includes(other));
 const out2=await writeEditedTags(out,{syncedLyrics:second});assert.deepEqual(await readLyrics(out2),normalizeSyncedLyrics(second));assert.deepEqual(Buffer.from(await out2.slice(-audio.length).arrayBuffer()),audio);if(other)assert(Buffer.from(await out2.arrayBuffer()).includes(other));
 const out3=await writeEditedTags(out2,{title:'Another title',lyrics:'New plain lyric',artist:'New artist'});assert.deepEqual(await readLyrics(out3),{...normalizeSyncedLyrics(second),plain:'New plain lyric'});
 assert.deepEqual(Buffer.from(await out3.slice(-audio.length).arrayBuffer()),audio);
 const cleared=await writeEditedTags(out3,{lyrics:''});assert.deepEqual(await readLyrics(cleared),{plain:'',synced:normalizeSyncedLyrics(second).synced});
 return out;
};
for(const v of [2,3,4]){
 const extra=frame(v===2?'TXX':'TXXX',cat([0],b('OTHER_TAG\0unrelated metadata')),v);
 const out=await check(new File([tag(v,extra),raw],'test.mp3'),raw,extra);
 const arr=Buffer.from(await out.arrayBuffer()),id=v===2?'SLT':'SYLT';
 assert(arr.includes(b(id)),'standards-based SYLT');
 // Remove the companion frame to independently verify that the standard
 // synchronized lyrics remain readable with real millisecond timestamps.
 const standard=await standardMp3(out,v);
 assert.equal(standard.synced[0].time,1);assert.equal(standard.synced[0].text,'Good ');assert.equal(standard.synced[1].time,1.5);assert.equal(standard.synced[3].text,'\n第二行');
 const overlap=await checkVoices(new File([tag(v,extra),raw],'voices.mp3'),raw,extra);
 const standardOverlap=await standardMp3(overlap,v);
 assert.deepEqual(standardOverlap.synced.map(r=>r.time),[5.125,6.2,7.3,7.3,8,9.5,10.1],'SYLT fallback keeps each explicitly timed onset, ordered and without synthetic timestamps');
 assert.deepEqual(standardOverlap.synced.map(r=>r.text),['First ','river ','\nEcho ','\nQuiet','through ','flows','air']);

}
await check(new File([raw],'untagged.mp3'),raw);
const vendor=b('Vendor');const other=b('COMPOSER=Unrelated value');
await check(new File([b('fLaC'),block(0,Buffer.alloc(34)),block(4,vorbis(vendor,[other]),true),payload],'test.flac'),payload,other);
await checkVoices(new File([b('fLaC'),block(0,Buffer.alloc(34)),block(4,vorbis(vendor,[other]),true),payload],'voices.flac'),payload,other);
const invalidVoiceValues=[null,{},3,'','   ','A'.repeat(257),'line\nrole','nul\0token'];
for(const key of ['agent','role'])for(const value of invalidVoiceValues){
 const bad={synced:[{time:0,text:'x',[key]:value}]};
 assert.throws(()=>normalizeSyncedLyrics(bad),/Invalid or oversized/);
 await assert.rejects(writeEditedTags(new File([raw],'bad-voice.mp3'),{syncedLyrics:bad}),/Invalid or oversized/);
}

await check(new File([b('fLaC'),block(0,Buffer.alloc(34),true),payload],'untagged.flac'),payload);
const base=new File([raw],'bad.mp3');
for(const bad of [null,{synced:[]},{synced:[{time:NaN,text:'x'}]},{synced:[{time:-1,text:'x'}]},{synced:[{time:0,text:'x\0x'}]},{synced:[{time:1,text:'x',end:0}]},{synced:[{time:0,text:'x',words:[{time:0,end:-1,text:'x'}]}]},{synced:[{time:0,text:'x'.repeat(600000)}]}]){
 await assert.rejects(writeEditedTags(base,{syncedLyrics:bad}),/Invalid or oversized/);
}
const protectedFrame=frame('SYLT',cat([3],b('eng'),[2,1],b('x\0test\0'),size(1000)),4,[64,0]);
await assert.rejects(writeEditedTags(new File([tag(4,protectedFrame),raw],'protected.mp3'),{syncedLyrics:first}),/protected or encoded/);
console.log('Timed metadata: exact ID3v2.2/2.3/2.4 and FLAC round trips, overlapping vocalist identity/roles and sustained fragments, chronological SYLT fallback, unrelated tags/unchanged audio, replacement, plain edit/clear, invalid inputs and protected-frame rejection passed.');
