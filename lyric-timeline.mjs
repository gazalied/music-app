// Vocal cues are active in [begin,end). For legacy line-only formats the
// next distinct timestamp bounds a cue without an end. An explicit word end
// can extend that inferred boundary, preserving sustained simultaneous vocals.
export const isGapCue=text=>!String(text??'').trim()||/^(?:…|⋯|[.·•・‧]\s*[.·•・‧]\s*[.·•・‧])$/u.test(String(text).trim());
export const MIN_DOT_GAP=2.5;

export function buildLyricTimeline(lines){
 const n=lines.length,ends=new Array(n),prefix=new Array(n),next=new Array(n);
 const vocal=new Array(n),previousVocal=new Array(n),nextVocal=new Array(n);
 let following=Infinity,followingVocal=-1;
 for(let i=n-1;i>=0;i--){
  if(i+1<n&&lines[i+1].time>lines[i].time)following=lines[i+1].time;
  next[i]=following;
  vocal[i]=!isGapCue(lines[i].text);
  if(vocal[i])followingVocal=i;
  nextVocal[i]=followingVocal;
 }
 let high=-Infinity,prior=-1;
 // A range-maximum tree lets us skip entire expired sections during seeks.
 // This matters when an older, long-sustained line overlaps many short cues.
 let size=1;while(size<n)size*=2;
 const maxEnds=new Float64Array(size*2);maxEnds.fill(-Infinity);
 for(let i=0;i<n;i++){
  const line=lines[i];
  let end;
  if(!vocal[i])end=-Infinity;
  else if(line.end!=null&&Number.isFinite(line.end))end=line.end;
  else{
   // Don't infer a final-line end from unknown word timing. But a complete
   // set of explicitly-ended words can establish its actual last boundary.
   const words=(line.words||[]).filter(w=>String(w.text??'').trim());
   let maxWordEnd=-Infinity;
   for(const w of words)if(w.end!=null&&Number.isFinite(w.end))maxWordEnd=Math.max(maxWordEnd,w.end);
   const allWordsBounded=words.length>0&&words.every(w=>w.time!=null&&Number.isFinite(w.time)&&w.end!=null&&Number.isFinite(w.end)&&w.end>=w.time);
   end=allWordsBounded?maxWordEnd:Math.max(next[i],maxWordEnd);
  }
  ends[i]=vocal[i]?end:line.time; // retain metadata marker timestamp as before
  if(vocal[i]){high=Math.max(high,end);prior=i;}
  prefix[i]=high;
  previousVocal[i]=prior;
  maxEnds[size+i]=vocal[i]?end:-Infinity;
 }
 for(let i=size-1;i>=1;i--)maxEnds[i]=Math.max(maxEnds[i*2],maxEnds[i*2+1]);
 return {lines,ends,prefix,vocal,previousVocal,nextVocal,maxEnds,size};
}

export function lyricStateAt(timeline,t,duration){
 const {lines,prefix,previousVocal,nextVocal,maxEnds,size}=timeline,n=lines.length;
 const empty={active:[],upcoming:-1,previous:-1,gap:false,gapStart:null,gapEnd:null,gapDuration:null,gapProgress:0,showDots:false};
 if(!n||!Number.isFinite(t))return empty;
 let lo=0,hi=n-1,at=-1;
 while(lo<=hi){const mid=(lo+hi)>>1;if(lines[mid].time<=t){at=mid;lo=mid+1;}else hi=mid-1;}
 const active=[];
 // Find every row begun by t whose end is strictly later, in lyric order.
 // A different vocalist beginning a line never ends an explicit interval.
 function query(node,left,right){
  if(left>at||maxEnds[node]<=t)return;
  if(left===right){if(left<n)active.push(left);return;}
  const mid=(left+right)>>1;
  query(node*2,left,mid);query(node*2+1,mid+1,right);
 }
 if(at>=0)query(1,0,size-1);
 const upcoming=at+1<n?nextVocal[at+1]:-1;
 const previous=at>=0?previousVocal[at]:-1;
 const state={...empty,active,upcoming,previous,gap:active.length===0};
 if(!state.gap||(previous<0&&upcoming<0))return state;
 // The last active voice may be an earlier-started sustained cue, not simply
 // the immediately preceding row. Ignore manual dot markers as vocal ends.
 const gapStart=previous>=0?Math.max(0,prefix[previous]):0;
 const songEnd=Number.isFinite(duration)&&duration>0?duration:null;
 const gapEnd=upcoming>=0?(songEnd===null?lines[upcoming].time:Math.min(lines[upcoming].time,songEnd)):songEnd;
 state.gapStart=Number.isFinite(gapStart)?gapStart:null;
 state.gapEnd=gapEnd;
 if(state.gapStart===null||gapEnd===null||gapEnd<gapStart)return state;
 const gapDuration=gapEnd-gapStart;
 state.gapDuration=gapDuration;
 state.gapProgress=gapDuration>0?Math.max(0,Math.min(1,(t-gapStart)/gapDuration)):0;
 state.showDots=gapDuration+1e-9>=MIN_DOT_GAP&&t>=gapStart&&t<=gapEnd;
 return state;
}
