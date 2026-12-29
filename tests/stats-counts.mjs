import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const s=fs.readFileSync('app.mjs','utf8');
const now=new Date().toISOString(),old=new Date(Date.now()-40*86400000).toISOString();
function record(id,playId,trackId,title,artist,seconds,startedAt=now,duration=180){return {id,playId,trackId,title,artist,album:'Album',listenedSeconds:seconds,trackDurationSeconds:duration,startedAt}}
const records=[
 record('1','p1','a','Song A','Artist A',16),record('2','p1','a','Song A','Artist A',15),
 record('3','p2','a','Song A','Artist A',60),record('4','p3','b','Song B','Artist A',2),
 record('5','p4','b','Song B','Artist A',45),record('6','p5','c','Song C','Artist B',200),
 record('7','p6','c','Song C','Artist B',40,old),record('8','p7','d','Short song','Artist C',5,now,10)
];
function node(tag,label='',cls=''){return{tag,label,cls,children:[],style:{},append(...a){this.children.push(...a)},setAttribute(){}}}
const c={listenRecords:new Map(records.map(x=>[x.id,x])),byId:()=>null,create:node,button:(label,cb,cls)=>node('button',label,cls),songs:[],art:()=>node('img'),tagKey:s=>s,statsDays:0,render(){},Date,Math};
vm.createContext(c);vm.runInContext(s.slice(s.indexOf('function statsFor('),s.indexOf('function exportHistory('))+'\nfunction exportHistory(){}',c);
const result=c.statsFor(0);assert.equal(result.plays,6);assert.equal(result.tracks.length,4);
assert.equal(result.tracks.find(x=>x.title==='Song A').plays,2);
assert.equal(result.tracks.find(x=>x.title==='Song B').plays,1);
assert.equal(result.artists.find(x=>x.artist==='Artist A').plays,3);
assert.equal(result.artists.find(x=>x.artist==='Artist A').seconds,138);
assert.equal(result.artists.find(x=>x.artist==='Artist B').plays,2);
assert.equal(result.artists[0].artist,'Artist B');assert.equal(c.statsFor(7).plays,5);
assert.equal(result.artists.reduce((n,x)=>n+x.plays,0),result.plays);
assert.equal(c.playCountLabel(1),'1 play');assert.equal(c.playCountLabel(0),'0 plays');
const box=node('main');c.renderStats(box);
function flat(x){return [x,...x.children.flatMap(flat)]}
const nodes=flat(box);
assert(nodes.some(x=>x.cls==='stat-plays'&&x.label==='3 plays'));
assert(nodes.some(x=>x.cls==='stat-plays'&&x.label==='2 plays'));
assert(nodes.some(x=>x.tag==='strong'&&x.label==='2 plays'));
assert(nodes.some(x=>x.cls==='stat-time'&&x.label==='4m 0s'));
assert.match(s,/stats\.artists\.map\(\(\{artist,seconds,plays\}\)/);
console.log('Stats counts sum precisely across artists, segmented play IDs, skips, short tracks and date filters; cards display both values.');
