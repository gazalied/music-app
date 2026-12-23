import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {performance} from 'node:perf_hooks';
const src=fs.readFileSync('app.mjs','utf8');const songs=Array.from({length:1267},(_,i)=>({id:String(i),artist:'artist'+i,album:'album'+i,cover:i%3===0?{id:i}:null}));
const c={songs,albumCoverIndex:null,groupsCache:null,Map,Set,byId:id=>songs[+id]};vm.createContext(c);vm.runInContext(src.slice(src.indexOf('function coverFor('),src.indexOf('const paintArtURLs=')),c);vm.runInContext(src.slice(src.indexOf('function libraryGroups('),src.indexOf('// v1.0 keeps')),c);
const first=c.libraryGroups();assert.equal(first.representatives.length,1267);assert.equal(c.libraryGroups(),first);
let t=performance.now();for(let j=0;j<200;j++)for(const s of songs)c.coverFor(s);const indexed=performance.now()-t;
t=performance.now();for(let j=0;j<200;j++)for(const s of songs){const cover=s.cover||songs.find(x=>x.artist===s.artist&&x.album===s.album&&x.cover)?.cover;}const linear=performance.now()-t;
console.log('Synthetic 1,267-track cover lookup:',Math.round(linear),'ms linear vs',Math.round(indexed),'ms indexed; cached group object reused.');
assert(indexed<linear);assert.match(src,/setTimeout\(\(\)=>\{render\(\);prepareSearch\(\);\},100\)/);assert.match(src,/return await fileForSong\(s,false\)/);
