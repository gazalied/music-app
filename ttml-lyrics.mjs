// Music lyric-focused TTML parser. No DOM, external resources or dependencies.
// TTML media timing: W3C https://www.w3.org/TR/ttml2/ ; Apple lyric profile
// https://help.apple.com/itc/videoaudioassetguide/en.lproj/itc8c2e23e9a.html
const MAX_XML=2_000_000,MAX_NODES=100_000,MAX_DEPTH=48,MAX_TIME=86400,MAX_LINES=10_000,MAX_WORDS=50_000;
const EPS=0.001; // only tolerate <=1 ms roundoff at known boundaries
const NAME=/^[A-Za-z_][\w.:-]*/;
const local=n=>n.slice(n.lastIndexOf(':')+1);
const fail=msg=>{throw Error('TTML: '+msg)};
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function xmlText(s){
 if(/&(?!(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);)/.test(s))fail('Unknown or malformed XML entity.');
 return s.replace(/&(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/g,e=>{
  const n=e.slice(1,-1);
  if(n==='amp')return '&';if(n==='lt')return '<';if(n==='gt')return '>';if(n==='quot')return '"';if(n==='apos')return "'";
  const cp=n.startsWith('#x')?Number.parseInt(n.slice(2),16):Number(n.slice(1));
  if(!Number.isInteger(cp)||cp===0||cp>0x10ffff||cp>=0xd800&&cp<=0xdfff||cp<32&&![9,10,13].includes(cp))fail('Invalid XML character.');
  return String.fromCodePoint(cp);
 });
}
function parseXML(raw){
 if(typeof raw!=='string'||!raw.length||raw.length>MAX_XML)fail('File is empty or too large.');
 raw=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(raw))fail('DTD and entities are unsupported.');
 if(/\u0000|[\u0001-\u0008\u000b\u000c\u000e-\u001f]/.test(raw))fail('Invalid XML characters.');
 const root={name:'#doc',attrs:Object.create(null),children:[]},stack=[root];
 let i=0,count=0;
 const newlines=[];for(let j=0;j<raw.length;j++)if(raw.charCodeAt(j)===10)newlines.push(j);
 const lineAt=pos=>{let lo=0,hi=newlines.length;while(lo<hi){let m=(lo+hi)>>1;if(newlines[m]<pos)lo=m+1;else hi=m;}return lo+1;};
 const push=node=>{if(++count>MAX_NODES)fail('Too many XML nodes.');stack.at(-1).children.push(node)};
 while(i<raw.length){
  if(raw[i]!=='<'){
   const p=raw.indexOf('<',i),e=p===-1?raw.length:p,t=xmlText(raw.slice(i,e));
   if(stack.length===1&&t.trim())fail('Text outside document root.');
   if(t)push({text:t});i=e;continue;
  }
  if(raw.startsWith('<!--',i)){const e=raw.indexOf('-->',i+4);if(e<0)fail('Unclosed comment.');i=e+3;continue;}
  if(raw.startsWith('<?',i)){
   const e=raw.indexOf('?>',i+2);if(e<0||!/^<\?xml\s/i.test(raw.slice(i,e+2))||stack.length!==1||root.children.some(n=>n.name))fail('Unsupported XML processing instruction.');
   i=e+2;continue;
  }
  if(raw.startsWith('<![CDATA[',i)){
   const e=raw.indexOf(']]>',i+9);if(e<0||stack.length===1)fail('Invalid CDATA.');
   push({text:raw.slice(i+9,e)});i=e+3;continue;
  }
  if(raw.startsWith('<!',i))fail('Unsupported XML markup.');
  let q='',j=i+1;
  for(;j<raw.length;j++){const c=raw[j];if(q){if(c===q)q='';}else if(c==='"'||c==="'")q=c;else if(c==='>')break;}
  if(j===raw.length)fail('Unclosed XML tag.');
  const line=lineAt(i);let s=raw.slice(i+1,j);i=j+1;
  if(s.startsWith('/')){
   const name=s.slice(1).trim();if(stack.length===1||name!==stack.at(-1).name)fail('Mismatched XML tag.');stack.pop();continue;
  }
  let closed=false;
  if(/\/\s*$/.test(s)){s=s.replace(/\/\s*$/,'');closed=true;}
  const m=s.match(NAME);if(!m)fail('Invalid XML element.');
  const name=m[0],attrs=Object.create(null);s=s.slice(name.length);
  while(s.trim()){
   if(!/^\s/.test(s))fail('Invalid XML attribute separation.');
   s=s.trimStart();const k=s.match(NAME);if(!k)fail('Invalid XML attribute.');
   const key=k[0];s=s.slice(key.length).trimStart();if(s[0]!=='=')fail('Invalid XML attribute.');
   s=s.slice(1).trimStart();if(s[0]!=='"'&&s[0]!=="'")fail('XML attributes must be quoted.');
   const quote=s[0],e=s.indexOf(quote,1);if(e<0)fail('Unclosed XML attribute.');
   if(own(attrs,key)||s.slice(1,e).includes('<'))fail('Invalid XML attribute.');
   attrs[key]=xmlText(s.slice(1,e));s=s.slice(e+1);
  }
  const node={name,tag:local(name),attrs,children:[],line};push(node);
  if(!closed){stack.push(node);if(stack.length>MAX_DEPTH)fail('XML nested too deeply.');}
 }
 if(stack.length!==1)fail('Unclosed XML elements.');
 const roots=root.children.filter(n=>n.name);if(roots.length!==1||roots[0].tag!=='tt')fail('Expected a single <tt> root.');
 return roots[0];
}
const attr=(node,k)=>{
 const key=Object.keys(node.attrs).find(a=>!a.startsWith('xmlns')&&local(a)===k);
 return key===undefined?undefined:node.attrs[key];
};
const elem=node=>node.children.filter(n=>n.name);
function parameters(root){
 const rate=Number(attr(root,'frameRate')||30),mul=(attr(root,'frameRateMultiplier')||'1 1').trim().split(/\s+/).map(Number),
  sub=Number(attr(root,'subFrameRate')||1);
 if(!Number.isInteger(rate)||rate<1||rate>1000||mul.length!==2||!mul.every(n=>Number.isSafeInteger(n)&&n>0)||!Number.isSafeInteger(sub)||sub<1||sub>1000)fail('Invalid frame rate.');
 const fps=rate*mul[0]/mul[1],ticks=Number(attr(root,'tickRate')||(attr(root,'frameRate')!==undefined?fps*sub:1));
 if(!Number.isFinite(fps)||fps<=0||!Number.isFinite(ticks)||ticks<=0)fail('Invalid timing rate.');
 const base=attr(root,'timeBase');if(base&&base!=='media')fail('Only media-time TTML is supported.');
 if(attr(root,'dropMode')&&attr(root,'dropMode')!=='nonDrop')fail('Drop-frame timing is unsupported.');
 return {fps,rate,sub,ticks};
}
function mediaTime(s,p){
 s=s.trim();let m,t,clock=false,short=false;
 if((m=s.match(/^(\d{1,}):(\d{2}):(\d{2})(?:\.(\d+))?$/))){
  if(+m[2]>=60||+m[3]>=60)fail('Invalid clock time.');
  t=+m[1]*3600 + +m[2]*60 + +m[3]+Number('0.'+(m[4]||'0'));clock=true;
 }else if((m=s.match(/^(\d{1,}):(\d{2}):(\d{2}):(\d{2,})(?:\.(\d+))?$/))){
  if(+m[2]>=60||+m[3]>=60||+m[4]>=p.rate||m[5]&&+m[5]>=p.sub)fail('Invalid frame clock time.');
  t=+m[1]*3600 + +m[2]*60 + +m[3]+(+m[4]+(+(m[5]||0)/p.sub))/p.fps;clock=true;
 }else if((m=s.match(/^(\d{1,}):(\d{2})(?:\.(\d+))?$/))){
  if(+m[2]>=60)fail('Invalid Apple clock time.');
  t=+m[1]*60 + +m[2]+Number('0.'+(m[3]||'0'));clock=true;short=true;
 }else if((m=s.match(/^(\d+(?:\.\d+)?|\.\d+)(ms|h|m|s|f|t)$/))){
  t=+m[1]*({h:3600,m:60,s:1,ms:.001,f:1/p.fps,t:1/p.ticks}[m[2]]);
 }else fail('Unsupported time expression '+s.slice(0,80)+'.');
 if(!Number.isFinite(t)||t<0||t>MAX_TIME)fail('Time out of range.');
 return {time:t,clock,short};
}
function xmlSpace(node,parent){const v=node.attrs['xml:space'];if(v!==undefined&&v!=='default'&&v!=='preserve')fail('Invalid xml:space.');return v===undefined?parent:v==='preserve';}
function isBg(node){return (attr(node,'role')||'').trim().split(/\s+/).includes('x-bg');}
class CueTimingError extends Error{
 constructor(node,reason,parent,child){super(reason);this.diagnostic={line:node.line||0,element:node.tag,reason,parent:{start:parent.start,end:parent.end},child:child&&{start:child.start,end:child.end}};}
}
function cueError(node,reason,parent,child){throw new CueTimingError(node,reason,parent,child);}
function fmtTime(t){if(t==null||!Number.isFinite(t))return 'unbounded';return t.toFixed(3)+'s';}
function detail(d){const range=r=>r?fmtTime(r.start)+'–'+fmtTime(r.end):'unknown';return 'line '+d.line+' <'+d.element+'>: '+d.reason+' Parent '+range(d.parent)+'; child '+range(d.child)+'.';}
function interval(node,parent,base,cfg,profile){
 const b=attr(node,'begin'),e=attr(node,'end'),d=attr(node,'dur');
 let start=base,end=Infinity;
 try{
  const pos=a=>{const v=mediaTime(a,cfg);return profile==='absolute'||profile==='clock-absolute'&&v.clock?v.time:base+v.time;};
  start=b===undefined?base:pos(b);
  end=e===undefined?Infinity:pos(e);
  if(d!==undefined)end=Math.min(end,start+mediaTime(d,cfg).time);
 }catch(err){cueError(node,err.message.replace(/^TTML: /,''),parent,{start,end});}
 const child={start,end};
 if(start<parent.start-EPS)cueError(node,'Cue begins before its parent.',parent,child);
 if(start>parent.end+EPS||start>MAX_TIME+EPS)cueError(node,'Cue falls outside its parent.',parent,child);
 if(end<start-EPS)cueError(node,'End precedes begin.',parent,child);
 // Omitted end inherits parent end. Explicit overflow beyond tolerance is
 // not silently clipped: the caller can recover this specific cue.
 if(Number.isFinite(end)&&end>parent.end+EPS)cueError(node,'Cue ends outside its parent.',parent,child);
 start=Math.max(parent.start,Math.min(parent.end,start));
 end=Math.min(parent.end,end);
 if(end<start)end=start; // only a sub-ms representational boundary error
 return {start,end,explicitStart:b!==undefined,explicitEnd:e!==undefined||d!==undefined};
}
function boolTimed(node){return ['begin','end','dur'].some(k=>attr(node,k)!==undefined);}
function voiceOf(node,parent={}){const agent=(attr(node,'agent')||parent.agent||'').trim(),role=(attr(node,'role')||parent.role||'').trim();return {...(agent?{agent:agent.slice(0,256)}:{}),...(role?{role:role.split(/\s+/).includes('x-bg')?'x-bg':role.slice(0,256)}:{})};}
function timeChildren(node,parent,cfg,profile,cb,recover){
 const mode=attr(node,'timeContainer')||'par';
 if(mode!=='par'&&mode!=='seq')cueError(node,'Unsupported time container.',parent,parent);
 let cursor=parent.start;
 for(const child of node.children){
  if(!child.name){if(mode==='seq'&&child.text.trim())cueError(node,'Mixed text in sequential container is unsupported.',parent,parent);cb(child,parent);continue;}
  if(!['body','div','p','span','br'].includes(child.tag))continue;
  const base=mode==='seq'?cursor:parent.start;let t,inferred;
  try{
   t=interval(child,parent,base,cfg,profile);
   inferred=cb(child,t);
  }catch(err){
   if(!(err instanceof CueTimingError))throw err;
   recover(err,child,parent);
   // A sequence with an unknown invalid duration cannot establish the start
   // of subsequent relative siblings. Preserve already resolved rows only.
   if(mode==='seq')break;
   continue;
  }
  if(mode==='seq'){
   const end=t.explicitEnd?t.end:(Number.isFinite(inferred)?Math.min(t.end,inferred):t.end);
   if(!Number.isFinite(end)){
    recover(new CueTimingError(child,'Sequential cue has no finite end.',parent,t),child,parent);
    break;
   }
   cursor=end;
  }
 }
 return cursor;
}
export function parseTTML(raw){
 const root=parseXML(raw),cfg=parameters(root);
 let apple=false,explicitStandard=false,nestedClock=false,nestedOffset=false,hasSeq=false;
 function detect(n,depth){
  for(const [k,v] of Object.entries(n.attrs)){
   if(k.startsWith('xmlns')&&['http://itunes.apple.com/lyric-ttml-extensions','http://music.apple.com/lyric-ttml-internal'].includes(v))apple=true;
   if(/(?:^|:)timing$/.test(k)&&k.includes(':')&&/^(Word|Line|None)$/i.test(v)&&k.split(':')[0].toLowerCase()==='itunes')apple=true;
   if(/(?:^|:)(?:profile|contentProfiles|processorProfiles)$/.test(k)&&/w3\.org\/(?:ns|TR)\/ttml/i.test(v))explicitStandard=true;
  }
  if(attr(n,'timeContainer')==='seq')hasSeq=true;
  for(const k of ['begin','end']){
   const v=attr(n,k);if(!v)continue;
   if(/^\d+:\d{2}(?:\.\d+)?$/.test(v))apple=true;
   if(depth>1&&/^\d+:\d{2}:\d{2}/.test(v))nestedClock=true;
   if(depth>1&&/^(?:\d+(?:\.\d+)?|\.\d+)(?:ms|h|m|s|f|t)$/.test(v))nestedOffset=true;
  }
  elem(n).forEach(ch=>detect(ch,depth+1));
 }
 detect(root,0);
 const body=elem(root).find(n=>n.tag==='body');if(!body)fail('The TTML body is missing.');
 function run(profile,publicName){
 const rows=[],diagnostics=[];let wordsCount=0;
 const log=(err,action)=>diagnostics.push({...err.diagnostic,action,message:detail(err.diagnostic)});
 const subtreeText=node=>node.children.map(ch=>!ch.name?ch.text||'':ch.tag==='br'?'\n':ch.tag==='span'?subtreeText(ch):'').join('');
 function addRow(node,t,space,voice={},forceBackground=false){
  voice=voiceOf(node,voice);
  if(forceBackground&&isBg(node))voice={...voice,role:'x-bg'};
  const fragments=[];let hasTiming=false,hasBackground=false;
  // Timed inner spans refine outer-span timing. Plain text nodes stay with
  // the nearest explicitly timed span; formatting-only spans do not add times.
  function collect(n,range,nearest,preserve,splitVoices,localVoice){
   const sp=xmlSpace(n,preserve);
   timeChildren(n,range,cfg,profile,(child,childRange)=>{
    if(!child.name){if(child.text)fragments.push({text:sp?child.text:child.text.replace(/[\t\n\r ]+/g,' '),time:nearest?.start??null,end:nearest?.explicitEnd&&Number.isFinite(nearest.end)?nearest.end:null,preserve:sp});return;}
    const childVoice=voiceOf(child,localVoice);
    if(child.tag==='span'&&splitVoices&&(isBg(child)&&localVoice.role!=='x-bg'||attr(child,'agent')&&childVoice.agent!==localVoice.agent)){
     hasBackground=true;addRow(child,childRange,sp,childVoice,isBg(child));return childRange.end;
    }
    if(child.tag==='br'){fragments.push({text:'\n',time:null,end:null});return childRange.end;}
    if(child.tag!=='span')return childRange.end;
    const ownTime=boolTimed(child);
    if(ownTime)hasTiming=true;
    collect(child,childRange,ownTime?childRange:nearest,sp,splitVoices,childVoice);
    return childRange.end;
   },(err,child)=>{
    // A malformed word does not invalidate surrounding lyrics. Preserve its
    // text untimed; don't manufacture a replacement word boundary.
    const different=child.tag==='span'&&(isBg(child)&&localVoice.role!=='x-bg'||attr(child,'agent')&&voiceOf(child,localVoice).agent!==localVoice.agent);
    if(different){log(err,'skipped-invalid-vocal-cue');return;}
    log(err,'kept-untimed-text');
    const text=subtreeText(child);if(text)fragments.push({text:sp?text:text.replace(/[\t\n\r ]+/g,' '),time:null,end:null,preserve:sp});
   });
  }
  collect(node,t,null,space,!forceBackground,voice);
  // TTML default XML whitespace collapses at element boundaries. Preserve
  // meaningful spaces/punctuation in fragments; never invent CJK spaces.
  const keep=[];let prevSpace=true;
  for(const f of fragments){
   let v=f.text;
   if(!f.preserve){if(prevSpace)v=v.replace(/^[ \t]+/,'');v=v.replace(/ +/g,' ');}
   if(!v)continue;
   const last=keep.at(-1);
   if(last&&last.time===f.time&&last.end===f.end)last.text+=v;
   else keep.push({...f,text:v});
   prevSpace=/[ \t\n]$/.test(v);
  }
  while(keep.length&&!keep[0].text.trim())keep.shift();while(keep.length&&!keep.at(-1).text.trim())keep.pop();
  if(!keep.length)return t.end;
  keep[0].text=keep[0].text.trimStart();keep.at(-1).text=keep.at(-1).text.trimEnd();
  // Whitespace-only fragments can be associated with the preceding word.
  for(let i=1;i<keep.length;i++){
   if(!keep[i].text.trim()&&keep[i].time===null){keep[i-1].text+=keep[i].text;keep.splice(i--,1);}
  }
  const spoken=keep.filter(f=>f.text.trim()),timed=spoken.filter(f=>f.time!==null);
  let start=t.start,end=t.end;
  // If a paragraph/background container has only timed vocal fragments,
  // derive the sung interval from those explicitly supplied boundaries.
  if((forceBackground||!t.explicitStart||hasBackground)&&timed.length===spoken.length&&timed.length)start=Math.min(...timed.map(f=>f.time));
  if((forceBackground||!t.explicitEnd||hasBackground)&&timed.length===spoken.length&&timed.length&&timed.every(f=>f.end!==null))end=Math.min(end,Math.max(...timed.map(f=>f.end)));
  if(!Number.isFinite(start)||start<0||start>MAX_TIME||end<=start)cueError(node,'Invalid lyric interval.',t,{start,end});
  const text=keep.map(f=>f.text).join('').trim();if(!text)return end;
  if(text.length>20000||rows.length>=MAX_LINES)fail('Too many or oversized lyric rows.');
  const row={time:start,...(Number.isFinite(end)?{end}:{}),text,...voice};
  if(hasTiming&&timed.length){
   let prevTime=0;
   row.words=keep.map(f=>{
    if(f.time!==null){if(f.time<prevTime-EPS){log(new CueTimingError(node,'Non-monotonic word timing. Use separate paragraph cues for overlapping singers.',t,{start:f.time,end:f.end}), 'kept-untimed-text');f.time=null;f.end=null;}else{if(f.time<prevTime)f.time=prevTime;prevTime=f.time;}}
    if(++wordsCount>MAX_WORDS)fail('Too many timed fragments.');
    return {time:f.time,end:f.end,text:f.text};
   });
  }
  rows.push(row);
  return end;
 }
 function walk(node,t,preserve,parentVoice={}){
  const space=xmlSpace(node,preserve),voice=voiceOf(node,parentVoice);
  if(node.tag==='p')return addRow(node,t,space,voice);
  let max=t.start;
  timeChildren(node,t,cfg,profile,(child,r)=>{if(!child.name)return;const end=walk(child,r,space,voice);if(Number.isFinite(end))max=Math.max(max,end);else max=Infinity;return end;},(err)=>log(err,'skipped-invalid-cue'));
  return Number.isFinite(t.end)?t.end:max;
 }
 try{
  // Root and body may both contribute timing. Untimed wrappers inherit.
  const rootInt=interval(root,{start:0,end:Infinity},0,cfg,profile);
  const bodyInterval=interval(body,rootInt,rootInt.start,cfg,profile);
  walk(body,bodyInterval,xmlSpace(root,false),voiceOf(root));
 }catch(err){if(!(err instanceof CueTimingError))throw err;log(err,'skipped-invalid-cue');}
 rows.sort((a,b)=>a.time-b.time);
 Object.defineProperties(rows,{diagnostics:{value:diagnostics,enumerable:false},profile:{value:publicName,enumerable:false}});
 return rows;
 }
 const score=r=>[r.reduce((n,row)=>n+(row.words||[]).filter(w=>w.time!==null).length,0),r.length,-r.diagnostics.length];
 const better=(a,b)=>{const aa=score(a),bb=score(b);for(let i=0;i<aa.length;i++){if(aa[i]!==bb[i])return aa[i]>bb[i];}return false;};
 let rows;
 if(apple){
  rows=run('absolute','apple-absolute');
  // Apple clocks are absolute. Some exports mix those clocks with standard
  // parent-relative offset expressions. Resolve one profile for the whole
  // document and never silently switch individual words.
  if(nestedOffset&&rows.diagnostics.length){const mixed=run('clock-absolute','apple-absolute-clock');if(mixed.diagnostics.length<rows.diagnostics.length&&better(mixed,rows))rows=mixed;}
 }else{
  rows=run('relative','standard-relative');
  // An unlabelled file can contain Apple-style absolute nested timestamps.
  // Compare whole-document interpretations only when the standards-based
  // interpretation has containment failures. Do not infer per-word offsets.
  if(!explicitStandard&&!hasSeq&&(nestedClock||nestedOffset)&&rows.diagnostics.some(d=>/outside|before its parent|End precedes/.test(d.reason))){
   const candidates=[rows];
   if(nestedClock)candidates.push(run('clock-absolute','inferred-absolute-clock'));
   if(nestedOffset||nestedClock)candidates.push(run('absolute','inferred-absolute'));
   for(const candidate of candidates.slice(1))if(candidate.diagnostics.length<rows.diagnostics.length&&better(candidate,rows))rows=candidate;
  }
 }
 if(!rows.length&&rows.diagnostics.length){const err=Error('TTML: '+rows.diagnostics[0].message);err.diagnostics=rows.diagnostics;err.profile=rows.profile;throw err;}
 return rows;
}
