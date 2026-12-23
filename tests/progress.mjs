import assert from 'node:assert/strict';
import {readTags,repairTitle,damagedTitle} from '../tags.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function id3(title,encoding,name){
 const bytes=encoding===3?Buffer.from(title,'utf8'):Buffer.from(title,'latin1');
 const frame=Buffer.alloc(10);frame.write('TIT2');frame.writeUInt32BE(bytes.length+1,4);const payload=Buffer.concat([frame,Buffer.from([encoding]),bytes]);const head=Buffer.from([73,68,51,3,0,0,0,0,0,payload.length]);return new File([head,payload],name,{type:'audio/mpeg'});
}
assert.equal((await readTags(id3('夏の音楽',3,'test.mp3'))).title,'夏の音楽');
const damaged=await readTags(id3('????~?!',0,'09 - 雨の日.mp3'));assert.equal(damaged.title,'09 - 雨の日');assert.equal(damaged.titleDamaged,true);
assert.equal(repairTitle({title:'????',name:'????.mp3',track:3}).title,'Unknown title (track 3)');
assert.equal(damagedTitle('What?'),false);
const src=readFileSync('app.mjs','utf8');
const songs=[{id:'1',title:'Same',artist:'a',album:'b',tagVersion:2},{id:'2',title:'Same',artist:'a',album:'b',tagVersion:2},{id:'3',duplicateOf:'1',tagVersion:2},{id:'4',pendingMetadata:true}];
const el={libraryProgress:{removeAttribute(){delete this.value}},libraryProgressStatus:{},libraryIndexed:{}};
const c={groupsCache:null,songs,byId:id=>songs.find(s=>s.id===id),$:id=>el[id],Set,Map};
vm.createContext(c);vm.runInContext(src.slice(src.indexOf('function libraryGroups(){'),src.indexOf('// v1.0 keeps'))+';this.output=libraryGroups();',c);assert.equal(c.output.representatives.length,3);assert.equal(c.output.versions.get('1').length,2);
vm.runInContext(src.slice(src.indexOf('function updateLibraryProgress('),src.indexOf('function folderUI('))+";updateLibraryProgress('metadata',2,5,1,8);",c);assert.equal(el.libraryProgress.value,2);assert.equal(el.libraryProgress.max,5);assert.match(el.libraryIndexed.textContent,/4 files indexed · 3 metadata ready · 3 songs visible/);assert.match(el.libraryProgressStatus.textContent,/2 \/ 5.*1 unreadable\/skipped/);
const sc={Set,shuffleList:ids=>ids.slice().reverse(),play:id=>sc.played=id,sourceQueue:[],manualNext:['old'],history:['old'],queueOrigin:'',queue:[],shuffle:false,queueShown:0,queuePriorShown:0};
vm.createContext(sc);vm.runInContext(src.slice(src.indexOf('function startGroupShuffle('),src.indexOf('function addPlayNext('))+";startGroupShuffle([{id:'a'},{id:'b'},{id:'a'}],'Album');",sc);assert.equal(sc.queue.join(','),'b,a');assert.equal(sc.queueOrigin,'Album');assert.equal(sc.played,'b');assert.equal(sc.shuffle,true);assert.equal(sc.manualNext.length,0);
console.log('Unicode tags, damaged-title fallback, unique tracks, progress and group shuffle: passed');
