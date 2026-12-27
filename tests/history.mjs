import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const s=fs.readFileSync('app.mjs','utf8'),css=fs.readFileSync('style.css','utf8');
function node(tag,label='',cls=''){return{tag,label,cls,dataset:{},children:[],attrs:{},append(...a){this.children.push(...a)},replaceChildren(){this.children=[]},setAttribute(k,v){this.attrs[k]=v},addEventListener(){}}}
const box=node('div'),player={scrollTop:0},songIds=['1','6','2','3','4','5','7'];
const c={playerOpened:true,queue:songIds,current:'6',manualNext:[],manualTail:[],continuationTail:[],continuationMode:'source',queueOrigin:'Search',queueShown:60,queuePriorShown:30,historyFolded:true,queueObserver:null,byId:id=>({id,title:id,artist:'Artist'}),$:id=>id==='queueTracks'?box:player,create:node,button:(label,handler,cls)=>({...node('button',label,cls),handler}),clearQueueArt(){},queueArt:()=>node('art'),equalizer:()=>node('eq'),rowClickBlockedUntil:0,removeFromQueue(){},play(){},chooseContinuation(){}};
vm.createContext(c);vm.runInContext(s.slice(s.indexOf('function renderQueue('),s.indexOf('function startQueue(')),c);
const tracks=()=>box.children.filter(x=>x.dataset.track).map(x=>x.dataset.track).join(',');
c.renderQueue();assert.equal(tracks(),'6,2,3,4,5,7');const fold=()=>box.children.find(x=>x.cls.includes('history-fold'));assert.equal(fold().attrs['aria-expanded'],'false');assert.match(fold().label,/\(1\)/);fold().handler();assert.equal(tracks(),'1,6,2,3,4,5,7');assert.equal(fold().attrs['aria-expanded'],'true');fold().handler();assert.equal(tracks(),'6,2,3,4,5,7');
assert.equal(c.queue.join(','),'1,6,2,3,4,5,7');
assert.doesNotMatch(css,/#player\.expanded\.compact-active \.player-face\{display:none/);
assert.match(css,/#player\.expanded #queueDock:not\(\[hidden\]\)\{display:flex;[^}]*position:sticky;[^}]*height:104px/);
assert.match(s,/\$\('dock-track'\).onclick=returnToCover/);
console.log('Played tracks folded; every queue item preserved; transport sticks without removing cover.');
// Queue rendering is incremental; all 150 IDs stay in the actual queue.
let intersection=null;c.window={IntersectionObserver:true};c.IntersectionObserver=class{constructor(cb,opts){intersection=cb;assert.equal(opts.root,player)}observe(){}disconnect(){}};
c.queue=Array.from({length:150},(_,i)=>String(i));c.current='0';c.queueShown=60;c.historyFolded=true;c.renderQueue();
assert.equal(box.children.filter(x=>x.dataset.track).length,61);
assert(!box.children.some(x=>x.label==='Show more'));assert(box.children.some(x=>x.cls==='list-sentinel'));
intersection([{isIntersecting:true}]);assert.equal(box.children.filter(x=>x.dataset.track).length,121);
intersection([{isIntersecting:true}]);assert.equal(box.children.filter(x=>x.dataset.track).length,150);assert.equal(c.queue.length,150);
assert(!box.children.some(x=>x.cls==='list-sentinel'));
const listBox=node('div');let renderCalls=0,libIntersection=null;const l={listLimit:80,listObserver:null,window:{scrollY:50,scrollTo(){},IntersectionObserver:true},create:node,render(){renderCalls++},IntersectionObserver:class{constructor(cb){libIntersection=cb}observe(){}disconnect(){}}};vm.createContext(l);vm.runInContext(s.slice(s.indexOf('function pageMore('),s.indexOf('function browseContext(')),l);l.pageMore(listBox,1275);assert.equal(listBox.children[0].cls,'list-sentinel');libIntersection([{isIntersecting:true}]);assert.equal(l.listLimit,160);assert.equal(renderCalls,1);
console.log('Automatic library and queue loading without Show more; queue remains complete.');
