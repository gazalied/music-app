import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=fs.readFileSync('app.mjs','utf8'),html=fs.readFileSync('index.html','utf8');
const timerCode=src.slice(src.indexOf("const sleepKey="),src.indexOf("const libraryDialog="));
let now=1000,timerId=0,pauses=0,saves=0,renders=0,noticeText='';
const storage=new Map(),nodes=new Map(),timers=new Map();
function ctx(){
 const c={$:id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',dataset:{}});return nodes.get(id)},Date:{now:()=>now},pendingTrack:null,epoch:11,audio:{pause(){pauses++}},renderPlayer(){renders++},save(){saves++},cancelRecovery(){},notice(v){noticeText=v},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},setTimeout:(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId},clearTimeout:id=>timers.delete(id),document:{addEventListener(){}},window:{addEventListener(){}}};
 vm.createContext(c);vm.runInContext(timerCode,c);return c;
}
let c=ctx();c.restoreSleepTimer();assert.equal(nodes.get('sleepStatus').textContent,'off');
c.startSleepTimer(7);assert.equal(storage.size,0);
c.startSleepTimer(10);assert.equal(storage.get('music-sleep-deadline'),String(now+600000));assert.equal(nodes.get('sleepStatus').textContent,'pauses in 10:00');
now+=60000;c.scheduleSleepTick();assert.equal(nodes.get('sleepStatus').textContent,'pauses in 9:00');assert.equal(pauses,0);
const deadline=storage.get('music-sleep-deadline');c=ctx();c.restoreSleepTimer();assert.equal(storage.get('music-sleep-deadline'),deadline);
c.pendingTrack='track-2';nodes.get('player')?.dataset && (nodes.get('player').dataset.loading='true');
now=Number(deadline);assert.equal(c.checkSleepTimer(),true);assert.equal(pauses,1);assert.equal(c.pendingTrack,null);assert.equal(c.epoch,12);assert.equal(storage.size,0);assert.equal(saves,1);assert.equal(renders,1);assert.match(noticeText,/Music paused/);assert.equal(nodes.get('sleepStatus').textContent,'finished · music paused');assert.equal(c.checkSleepTimer(),false);assert.equal(pauses,1);
c.startSleepTimer(5);c.startSleepTimer(15);assert.equal(storage.get('music-sleep-deadline'),String(now+900000));c.cancelSleepTimer();assert.equal(storage.size,0);now+=1000000;assert.equal(c.checkSleepTimer(),false);assert.equal(pauses,1);
storage.set('music-sleep-deadline',String(now-1));c=ctx();c.restoreSleepTimer();assert.equal(storage.size,0);assert.equal(nodes.get('sleepStatus').textContent,'off');
assert.match(src,/if\(auto&&\(checkSleepTimer\(\)\|\|sleepStopped\)\)return/);assert.match(src,/checkSleepTimer\(\);if\(seq!==epoch\)return/);assert.match(src,/cancelSleepTimer\(\);resetting=true/);
assert.match(src,/selection=\{view:'songs',detail:null,query:'',sort:'album'\}/);assert.match(html,/<option value="album" selected>Album \/ track<\/option>/);
const sortCtx={selection:{sort:'album'},sort:new Intl.Collator(undefined,{numeric:false,sensitivity:'base'})};vm.createContext(sortCtx);vm.runInContext(src.slice(src.indexOf('function sortSongs('),src.indexOf('const tagKey=')),sortCtx);
const order=sortCtx.sortSongs([{id:'4',album:'A',artist:'a',title:'untagged',track:0},{id:'2',album:'A',artist:'a',title:'2',track:10},{id:'1',album:'A',artist:'a',title:'1',track:2},{id:'5',album:'B',artist:'a',title:'1',track:1},{id:'3',album:'A',artist:'b',title:'1',track:1}]).map(x=>x.id).join(',');
assert.equal(order,'1,2,4,3,5');
const d=new Map(),opened=[];let stop=false;const m={$:id=>{if(!d.has(id))d.set(id,{setAttribute(){}});return d.get(id)},current:'song',playerOpened:true,byId:()=>({name:'test.mp3'}),editableName:()=>true,openMetadataEditor:id=>opened.push(id),document:{addEventListener(){}}};
vm.createContext(m);vm.runInContext(src.slice(src.indexOf('function updateNowEditMenu('),src.indexOf('const queuePaintArt=')),m);m.updateNowEditMenu();d.get('nowEditMenu').onclick({stopPropagation(){stop=true}});assert.equal(stop,true);assert.deepEqual(opened,['song']);assert.doesNotMatch(html,/nowEditActions|nowEditAction/);m.playerOpened=false;m.updateNowEditMenu();assert.equal(d.get('nowEditMenu').hidden,true);
assert.deepEqual([...html.matchAll(/<option value="(\d+)"(?: selected)?>\d+ minutes<\/option>/g)].map(x=>Number(x[1])),[5,10,15,20,25,30,40,50,60,70,80,90,100,110,120]);
console.log('Sleep deadline, reload, restart, cancellation, expiry/pending read, auto-next guard, direct metadata editor and default album/track sorting passed.');
