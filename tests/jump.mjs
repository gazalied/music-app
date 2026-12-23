import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const s=fs.readFileSync('app.mjs','utf8'),c={};vm.createContext(c);vm.runInContext(s.slice(s.indexOf('function promoteUpcoming('),s.indexOf('async function play(')),c);
const original=[1,2,3,4,5,6,7];const moved=c.promoteUpcoming(original,1,6);assert.equal(moved.join(','),'1,6,2,3,4,5,7');assert.equal(original.join(','),'1,2,3,4,5,6,7');
assert.equal(c.promoteUpcoming(moved,6,4).join(','),'1,6,4,2,3,5,7');assert.equal(c.promoteUpcoming(moved,6,2).join(','),moved.join(','));
assert.equal(c.promoteUpcoming(moved,6,1).join(','),moved.join(','));assert.equal(c.promoteUpcoming(moved,6,99).join(','),moved.join(','));
assert.match(s,/void play\(id,\{jumpAhead:true\}\)/);assert.match(s,/if\(seq!==epoch\)return;pendingTrack=null;delete \$\('player'\).dataset.loading;\s*if\(jumpAhead\)queue=promoteUpcoming\(queue,current,id\);/);
console.log('Queue sequence 1,6,2,3,4,5,7 preserved; repeated jumps and failed read guard passed.');
