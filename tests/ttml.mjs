import assert from 'node:assert/strict';
import {parseTTML} from '../ttml-lyrics.mjs';
import {normalizeSyncedLyrics} from '../tags.mjs';
const NS='http://www.w3.org/ns/ttml';
const agent='http://www.w3.org/ns/ttml#metadata';
const appleNS='http://itunes.apple.com/lyric-ttml-extensions';
const internal='http://music.apple.com/lyric-ttml-internal';
const tt=(body,attrs='')=>`<?xml version="1.0" encoding="UTF-8"?>\n<tt xmlns="${NS}" ${attrs}><body>${body}</body></tt>`;
const eq=(raw,expected)=>{const got=parseTTML(raw);assert.deepEqual(got,expected);assert.deepEqual(normalizeSyncedLyrics({synced:got}).synced,expected);};
eq(tt('<div><p begin="00:02.000" end="00:04.000"><span begin="00:02.000" end="00:03.000">Silver </span><span begin="00:03.000" end="00:04.000">lanterns</span></p><p begin="00:10.000" end="00:12.000">Blue water</p></div>',`xmlns:itunes="${internal}" itunes:timing="Word"`),[
 {time:2,end:4,text:'Silver lanterns',words:[{time:2,end:3,text:'Silver '},{time:3,end:4,text:'lanterns'}]},
 {time:10,end:12,text:'Blue water'}
]);
eq(tt('<div begin="5s" dur="12s"><p begin="2s" end="5s"><span begin="0s" end="1s">Small </span><span begin="1s" dur="2s">boats</span></p></div>'),[
 {time:7,end:10,text:'Small boats',words:[{time:7,end:8,text:'Small '},{time:8,end:10,text:'boats'}]}
]);
eq(tt('<div begin="00:00:04.000" end="00:00:20.000"><p begin="00:00:01.000" end="00:00:05.000"><span begin="00:00:00.000" end="00:00:01.500">Bright </span><span begin="00:00:01.500" dur="2.5s">sky</span></p></div>'),[
 {time:5,end:9,text:'Bright sky',words:[{time:5,end:6.5,text:'Bright '},{time:6.5,end:9,text:'sky'}]}
]);
eq(tt('<div begin="00:00:02.000" end="00:00:13.000"><p begin="00:00:02.000" end="00:00:09.000"><span begin="00:00:02.000" end="00:00:03.000">Silver </span><span begin="00:00:03.000" end="00:00:09.000">hill</span></p><p begin="00:00:04.000" end="00:00:06.000">Other voice</p></div>',`xmlns:itunes="${appleNS}"`),[
 {time:2,end:9,text:'Silver hill',words:[{time:2,end:3,text:'Silver '},{time:3,end:9,text:'hill'}]}, {time:4,end:6,text:'Other voice'}
]);
eq(tt('<div><p begin="00:02.000" end="00:08.000"><span ttm:role="x-bg"><span begin="00:02.000" end="00:03.000">Back</span> <span begin="00:03.000" end="00:06.000">voice</span></span> <span begin="00:04.000" end="00:06.000">Main </span><span begin="00:06.000" end="00:08.000">voice</span></p></div>',`xmlns:ttm="${agent}"`),[
 {time:2,end:6,text:'Back voice',role:'x-bg',words:[{time:2,end:3,text:'Back '},{time:3,end:6,text:'voice'}]}, {time:4,end:8,text:'Main voice',words:[{time:4,end:6,text:'Main '},{time:6,end:8,text:'voice'}]}
]);
eq(tt('<div><p begin="30f" dur="100t"><span begin="20t" dur="30t">A &amp; B</span></p></div>','xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:frameRate="30" ttp:tickRate="100"'),[
 {time:1,end:2,text:'A & B',words:[{time:1.2,end:1.5,text:'A & B'}]}
]);
eq(tt('<div><p begin="2s" end="3s"><span begin="0s" end=".5s"><span>你好</span></span><span begin=".5s" end="1s">世界</span></p></div>'),[
 {time:2,end:3,text:'你好世界',words:[{time:2,end:2.5,text:'你好'},{time:2.5,end:3,text:'世界'}]}
]);
eq(tt('<div><p begin="2s" end="5s"><span begin="0s">no </span><span begin="2s">end</span></p></div>'),[
 {time:2,end:5,text:'no end',words:[{time:2,end:null,text:'no '},{time:4,end:null,text:'end'}]}
]);
eq(tt('<div timeContainer="seq"><p dur="2s">one</p><p dur="3s">two</p></div>'),[
 {time:0,end:2,text:'one'},{time:2,end:5,text:'two'}
]);
eq(tt('<div><p begin="2s" end="3s"><span begin="0s" end=".5s">Snow &lt; moon </span><span begin=".5s" end="1s">\n&#x1f319;</span></p><p begin="3s" end="5s"></p><p begin="6s" end="7s"><![CDATA[a < b]]></p></div>'),[
 {time:2,end:3,text:'Snow < moon 🌙',words:[{time:2,end:2.5,text:'Snow < moon '},{time:2.5,end:3,text:'🌙'}]},
 {time:6,end:7,text:'a < b'}
]);
eq(tt('<div><p begin="00:02.000" end="00:06.000"><span begin="00:03.000" end="00:04.000">Sung </span><span begin="00:04.000" end="00:05.000">phrase</span></p></div>',`xmlns:itunes="${internal}"`),[
 {time:2,end:6,text:'Sung phrase',words:[{time:3,end:4,text:'Sung '},{time:4,end:5,text:'phrase'}]}
]);
assert.throws(()=>parseTTML('<!DOCTYPE tt [<!ENTITY XXE SYSTEM "file:///etc/passwd">]><tt><body><p>&XXE;</p></body></tt>'),/DTD/);
assert.throws(()=>parseTTML('<tt><body><p>&external;</p></body></tt>'),/Unknown/);
assert.throws(()=>parseTTML('<tt><body><p begin="10s" end="2s">Bad</p></body></tt>'),/End precedes/);
const badWord=parseTTML(tt('<div><p begin="2s" end="3s"><span begin="4s">Bad</span></p><p begin="5s" end="7s">Valid</p></div>'));
assert.deepEqual(badWord.map(r=>r.text),['Bad','Valid']);assert.equal(badWord[0].words,undefined);assert.equal(badWord.diagnostics[0].action,'kept-untimed-text');assert.equal(badWord.diagnostics[0].line,2);assert.deepEqual(badWord.diagnostics[0].parent,{start:2,end:3});assert.deepEqual(badWord.diagnostics[0].child,{start:6,end:Infinity});
const skipped=parseTTML(tt('<div><p begin="8s" end="2s">Bad</p><p begin="9s" end="10s">Valid</p></div>'));assert.equal(skipped.length,1);assert.equal(skipped.diagnostics[0].action,'skipped-invalid-cue');

assert.throws(()=>parseTTML('<tt><body><p>Bad</body></tt>'),/Mismatched/);
assert.throws(()=>parseTTML(tt('<div><p begin="wallclock(2)">Bad</p></div>')),/Unsupported time/);
assert.throws(()=>parseTTML(tt('<div><p begin="2s" end="3s">Bad</p></div>','ttp:timeBase="smpte"')),/media-time/);
console.log('TTML Apple and standard offsets, frame/tick timing, word boundaries, overlapping/background cues, entities and safe XML: passed.');

const unlabelled=tt('<div><p begin="00:00:26.300" end="00:00:31.500" ttm:agent="v1"><span begin="00:00:26.300" end="00:00:27.350">Early </span><span begin="00:00:27.350" end="00:00:31.500">light</span></p><p begin="00:00:28.000" end="00:00:29.500" ttm:agent="v2" ttm:role="x-bg"><span begin="00:00:28.000" end="00:00:29.500">Echo</span></p></div>',`xmlns:ttm="${agent}"`);
const unr= parseTTML(unlabelled);
assert.equal(unr.profile,'inferred-absolute-clock');assert.equal(unr.diagnostics.length,0);
assert.deepEqual(unr,[{time:26.3,end:31.5,text:'Early light',agent:'v1',words:[{time:26.3,end:27.35,text:'Early '},{time:27.35,end:31.5,text:'light'}]},{time:28,end:29.5,text:'Echo',agent:'v2',role:'x-bg',words:[{time:28,end:29.5,text:'Echo'}]}]);
assert.deepEqual(normalizeSyncedLyrics({synced:unr}).synced,unr);
const rel=parseTTML(tt('<div begin="10s" dur="20s"><p begin="1000ms" dur="4s"><span begin="0s" end="1s">Fine </span><span><span begin="1000ms" dur="3s">timing</span></span></p></div>'));
assert.equal(rel.profile,'standard-relative');assert.deepEqual(rel,[{time:11,end:15,text:'Fine timing',words:[{time:11,end:12,text:'Fine '},{time:12,end:15,text:'timing'}]}]);
const inherited=parseTTML(tt('<div ttm:agent="v1"><p><span begin="00:04.000" dur="1s">Sun</span><span begin="00:05.000" end="00:07.000">light</span></p></div>',`xmlns:ttm="${agent}"`));
assert.deepEqual(inherited,[{time:4,end:7,text:'Sunlight',agent:'v1',words:[{time:4,end:5,text:'Sun'},{time:5,end:7,text:'light'}]}]);
const precise=parseTTML(tt('<div><p begin="00:10.000" end="00:12.000"><span begin="00:09.9998" end="00:12.0002">Bound</span></p></div>'));
assert.equal(precise.diagnostics.length,0);assert.equal(precise[0].words[0].time,10);assert.equal(precise[0].words[0].end,12);
const notClamped=parseTTML(tt('<div><p begin="00:10.000" end="00:12.000"><span begin="00:10.000" end="00:13.000">Loose </span><span begin="00:11.000" end="00:12.000">valid</span></p><p begin="00:13.000" end="00:14.000">Other</p></div>'));
assert.equal(notClamped[0].words[0].time,null);assert.equal(notClamped[0].words[1].end,12);assert.equal(notClamped.diagnostics.length,1);assert.equal(notClamped[1].text,'Other');
const appleMixed=parseTTML(tt('<div><p begin="00:05.000" end="00:08.000"><span begin="0s" end="1000ms">One </span><span begin="1s" end="3s">two</span></p></div>'));
assert.equal(appleMixed.profile,'apple-absolute-clock');assert.deepEqual(appleMixed[0].words.map(w=>[w.time,w.end]),[[5,6],[6,8]]);
console.log('Unlabelled absolute full-clock profile, independent vocalists, recoverable intervals, missing wrappers, tolerance and mixed offset regressions: passed.');
