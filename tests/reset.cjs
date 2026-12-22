const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=fs.readFileSync('app.mjs','utf8').split("const libraryDialog=$('libraryDialog');")[1].split("$('libraryAccess').onclick")[0];
async function run(answer){
 const reset={},keys={'music-theme':'light','music-pins':'[]','music-picker-id':'old','not-music':'keep'},session={'music-test':'1','other':'keep'};
 const makeStorage=bag=>Object.defineProperty(bag,'removeItem',{enumerable:false,value:k=>delete bag[k]});
 const events=[];let req;
 const ctx={$:()=>reset,db:{close(){events.push('close')}},resetting:false,stateTimer:1,activeListen:{},confirm:()=>answer,dismissPlayback:()=>events.push('dismiss'),clearTimeout:()=>{},notice:()=>{},localStorage:makeStorage(keys),sessionStorage:makeStorage(session),location:{reload(){events.push('reload')}},indexedDB:{deleteDatabase(n){events.push(n);req={};queueMicrotask(()=>req.onsuccess());return req}}};
 vm.createContext(ctx);vm.runInContext(src,ctx);await reset.onclick();return {events,keys,session,ctx,reset};
}
(async()=>{const cancel=await run(false);assert.deepEqual(cancel.events,[]);assert.equal(cancel.keys['music-theme'],'light');const ok=await run(true);assert.deepEqual(ok.events,['dismiss','close','local-music-store','reload']);assert.deepEqual(Object.keys(ok.keys),['not-music']);assert.deepEqual(Object.keys(ok.session),['other']);assert.equal(ok.ctx.db,null);assert.equal(ok.ctx.activeListen,null);console.log('Reset confirmation, database deletion, settings clearing and reload checks passed')})().catch(e=>{console.error(e);process.exit(1)});
