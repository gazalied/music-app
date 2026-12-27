import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const src=fs.readFileSync('app.mjs','utf8'),memory=new Map();
let seed=123;const MathSeed=Object.create(Math);MathSeed.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
const ctx={Math:MathSeed,localStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)},sourceQueue:[],queue:[]};vm.createContext(ctx);
vm.runInContext(src.slice(src.indexOf('const shuffleRecencyKey='),src.indexOf('let listLimit=')),ctx);
const ids=Array.from({length:1275},(_,i)=>'song-'+i),first=new Set(),frontSeen=new Set();
for(let n=0;n<40;n++){
 const out=ctx.shuffleList(ids);assert.equal(out.length,1275);assert.equal(new Set(out).size,1275);
 for(const id of out.slice(0,8)){if(n<6)assert(!frontSeen.has(id));frontSeen.add(id)}
 first.add(out[0]);
}
assert(first.size>=36);assert(frontSeen.size>240);
const pool=ids.slice(0,30);let last=[];for(let i=0;i<8;i++){let out=ctx.shuffleList(pool);assert.equal(new Set(out).size,30);assert(!out.slice(0,8).some(id=>last.includes(id)));last=out.slice(0,8)}
ctx.sourceQueue=ids;const near=ctx.nearbyShuffle(ids.filter(x=>x!=='song-500'),'song-500',ids);assert(near.slice(0,30).every(id=>Math.abs(+id.slice(5)-500)<=15));assert.equal(new Set(near).size,1274);
const empty=ctx.shuffleList([]);assert.equal(empty.length,0);assert.equal(ctx.shuffleList(['one'])[0],'one');
assert(memory.has('music-shuffle-recency-v1'));
console.log('Balanced shuffle: 1,275 tracks, unique permutations, rotating early picks, nearby window, tiny pools and local persistence passed.');
