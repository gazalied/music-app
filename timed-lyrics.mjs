import {parseTTML} from './ttml-lyrics.mjs?v=1.1-r10';
import {isGapCue} from './lyric-timeline.mjs?v=1.1-r10';
export function parseTimedLyrics(raw,name=''){
 if(typeof raw!=='string'||raw.length>2_000_000)throw Error('Lyrics file is too large.');
 raw=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 if(/\.(ttml|dfxp|xml)$/i.test(name)||/^\s*(?:<\?xml[^>]*>\s*)?<(?:[\w.-]+:)?tt(?:\s|>)/i.test(raw)){
  const parsed=parseTTML(raw),clean=parsed.filter(r=>!isGapCue(r.text));
  Object.defineProperties(clean,{diagnostics:{value:parsed.diagnostics||[],enumerable:false},profile:{value:parsed.profile||'ttml',enumerable:false}});
  return clean;
 }
 const rows=[],gapStarts=[],parseTime=s=>s.replace(',','.').split(':').map(Number).reduce((n,x)=>n*60+x,0);
 function segments(content,delta,kind){
   const reg=kind==='vtt'?/<((?:\d+:)?\d{2}:\d{2}[,.]\d{2,3})>/g:/<(\d{1,4}:\d{2}(?:[.:]\d{1,3})?)>/g;
   const list=[...content.matchAll(reg)];if(!list.length)return {text:content.replace(/<[^>]+>/g,'').trim()};
   const norm=x=>kind==='vtt'?parseTime(x):parseTime(x.replace(/:(\d{1,3})$/,(m,d)=>x.split(':').length===3?'.'+d:m));
   let prefix=content.substring(0,list[0].index).replace(/<[^>]+>/g,'');
   const words=[];if(prefix.trim())words.push({time:null,text:prefix});
   for(let j=0;j<list.length;j++){
     const tag=list[j],t=norm(tag[1])+delta,t2=list[j+1]?norm(list[j+1][1])+delta:null;
     const text=content.slice(tag.index+tag[0].length,list[j+1]?.index??content.length).replace(/<[^>]+>/g,'');
     if(text)words.push({time:Math.max(0,t),end:t2!=null?Math.max(0,t2):null,text});
   }
   const text=words.map(w=>w.text).join('').trim();
   return {text,words:words.length?words:undefined};
 }
 if(/\.(srt|vtt)$/i.test(name)||/^(WEBVTT|\s*\d+\s*\n\d\d:\d\d:\d\d[,\.])/.test(raw)){
   for(const block of raw.split(/\n\s*\n/)){
     const a=block.split('\n'),i=a.findIndex(s=>s.includes('-->'));if(i<0)continue;
     const m=a[i].match(/((?:\d+:)?\d{2}:\d{2}[,.]\d{2,3})\s*-->\s*((?:\d+:)?\d{2}:\d{2}[,.]\d{2,3})/);
     if(m){const t=parseTime(m[1]),end=parseTime(m[2]);let l=segments(a.slice(i+1).join('\n'),0,'vtt');if(l.text&&Number.isFinite(t)&&end>t){if(isGapCue(l.text))gapStarts.push(t);else{if(l.words?.length){if(l.words[0].time===null)l.words[0].time=t;const last=l.words.at(-1);if(last.end==null)last.end=end;}rows.push({time:t,end,...l});}}}
   }
 }else{
   const offset=Number(raw.match(/^\[offset\s*:\s*([+-]?\d+)\]/mi)?.[1]||0)/1000;
   const reg=/\[(\d{1,4}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
   const stamp=m=>Number(m[1])*60+Number(m[2])+Number('0.'+(m[3]||'0'))+offset;
   for(const line of raw.split('\n')){
     const matches=[...line.matchAll(reg)];if(!matches.length)continue;
     const first=stamp(matches[0]),content=line.replace(reg,'');
     for(const m of matches){let t=stamp(m);if(Number(m[2])>=60||!Number.isFinite(t))continue;let l=segments(content,offset+t-first,'lrc');if(!l.text||isGapCue(l.text)){gapStarts.push(Math.max(0,t));continue;}
     const lastTag=content.trimEnd().match(/<(\d{1,4}):(\d{2})(?:[.:](\d{1,3}))?>$/);
     const endTag=lastTag?stamp(lastTag)+t-first:null;
     const knownEnd=endTag!=null&&endTag>Math.max(0,t)?endTag:null;
     if(l.words?.length&&l.words[0].time===null)l.words[0].time=Math.max(0,t);
     rows.push({time:Math.max(0,t),...l,...(knownEnd!=null?{end:knownEnd}:{})});}
   }
 }
 const sorted=rows.sort((a,b)=>a.time-b.time).filter((x,i,a)=>!i||x.time!==a[i-1].time||x.text!==a[i-1].text);
 // A timestamp-only LRC row or literal three-dot legacy marker explicitly
 // terminates the preceding *unbounded* cue. Never invent a line ending.
 gapStarts.sort((a,b)=>a-b);
 for(let i=0;i<sorted.length;i++){
  const r=sorted[i];if(r.end!=null)continue;
  let lo=0,hi=gapStarts.length;while(lo<hi){let m=(lo+hi)>>1;if(gapStarts[m]<=r.time)lo=m+1;else hi=m;}
  let j=i+1;while(j<sorted.length&&sorted[j].time===r.time)j++;const gap=gapStarts[lo],next=sorted[j]?.time??Infinity;
  if(gap!=null&&gap<=next)r.end=gap;
 }
 if(sorted.length>10000||sorted.reduce((n,x)=>n+(x.words?.length||0),0)>50000)throw Error('Too many lyric timestamps.');
 for(const r of sorted){
  if(!Number.isFinite(r.time)||r.time<0||r.time>86400||r.text.length>20000)throw Error('Invalid lyric timestamp or line.');
  if(r.end!==undefined&&(!Number.isFinite(r.end)||r.end<=r.time||r.end>86400))throw Error('Invalid lyric end timestamp.');
  if(r.words?.some((w,i,arr)=>w.time!==null&&(!Number.isFinite(w.time)||w.time<0||w.time>86400||w.end!=null&&(!Number.isFinite(w.end)||w.end<w.time||w.end>86400)||i>0&&arr[i-1].time!=null&&w.time<arr[i-1].time)))throw Error('Invalid word timestamp.');
 }
 return sorted;
}
