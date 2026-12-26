// A lyric cue is active in [begin,end). Line-only files without an explicit
// end use the next distinct timestamp, never an estimated singing duration.
export const isGapCue=text=>!String(text??'').trim()||/^(?:…|⋯|[.·•・‧]\s*[.·•・‧]\s*[.·•・‧])$/u.test(String(text).trim());
export function buildLyricTimeline(lines){
 const n=lines.length,ends=new Array(n),prefix=new Array(n),next=new Array(n);
 let following=Infinity;
 for(let i=n-1;i>=0;i--){
  if(i+1<n&&lines[i+1].time>lines[i].time)following=lines[i+1].time;
  next[i]=following;
 }
 let high=-Infinity;
 for(let i=0;i<n;i++){
  const line=lines[i];
  let end=line.end!=null&&Number.isFinite(line.end)?line.end:next[i];
  if(isGapCue(line.text))end=line.time; // legacy ellipsis markers aren't vocals.
  ends[i]=end;high=Math.max(high,end);prefix[i]=high;
 }
 return {lines,ends,prefix};
}
export function lyricStateAt(timeline,t){
 const {lines,ends,prefix}=timeline,n=lines.length;if(!n||!Number.isFinite(t))return {active:[],upcoming:-1,gap:false};
 let lo=0,hi=n-1,at=-1;
 while(lo<=hi){const mid=(lo+hi)>>1;if(lines[mid].time<=t){at=mid;lo=mid+1;}else hi=mid-1;}
 const active=[];
 for(let i=at;i>=0&&prefix[i]>t;i--){
  if(ends[i]>t&&!isGapCue(lines[i].text))active.push(i);
 }
 active.reverse();
 let upcoming=at+1;while(upcoming<n&&isGapCue(lines[upcoming].text))upcoming++;
 let previous=at;while(previous>=0&&isGapCue(lines[previous].text))previous--;
 return {active,upcoming:upcoming<n?upcoming:-1,previous,gap:active.length===0};
}
