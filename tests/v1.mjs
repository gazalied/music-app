import assert from 'node:assert/strict';import fs from 'node:fs';
const html=fs.readFileSync('index.html','utf8'),app=fs.readFileSync('app.mjs','utf8'),css=fs.readFileSync('style.css','utf8'),sw=fs.readFileSync('sw.js','utf8');
assert.deepEqual([...html.matchAll(/data-view="([^"]+)"/g)].map(x=>x[1]),['songs','artists','albums','stats']);
assert.match(app,/selection=\{view:'songs'/);
assert.doesNotMatch(app,/renderHome|pinButton|pinDescriptor|pin-toggle|selection\.view==='home'/);
assert.doesNotMatch(css,/\.pin-toggle/);
assert.match(app,/localStorage\.removeItem\('music-pins'\)/);
assert.match(app,/openDB\(\)/);assert.match(app,/listenRecords=new Map/);assert.match(app,/linkedFolders=\(await op\('settings','get',\['linked-folders'\]/);
assert.match(html,/v1\.0/);assert.match(sw,/local-music-v1-0/);
assert.match(app,/function groupKey|const groupKey/);assert.match(app,/function renderStats/);assert.match(app,/function startGroupShuffle/);assert.match(app,/function chooseContinuation/);
console.log('v1 navigation, retired pins, existing storage, playback and stats: passed')
