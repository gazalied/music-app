import assert from 'node:assert/strict';
import {parseTimedLyrics} from '../timed-lyrics.mjs';
import {buildLyricTimeline,lyricStateAt,isGapCue} from '../lyric-timeline.mjs';
import {LYRIC_TRANSCRIPTION_PROMPT} from '../lyric-prompt.mjs';
import {normalizeSyncedLyrics} from '../tags.mjs';
const state=(rows,t)=>lyricStateAt(buildLyricTimeline(rows),t);
const lrc=parseTimedLyrics('[00:02.00]<00:02.00>Silver <00:03.00>lanterns<00:04.00>\n[00:10.00]Blue water','x.lrc');
assert.equal(lrc[0].end,4);assert.equal(lrc[0].words.at(-1).end,4);assert.deepEqual(state(lrc,3).active,[0]);assert.equal(state(lrc,5).gap,true);assert.deepEqual(state(lrc,10).active,[1]);
const plain=parseTimedLyrics('[00:02.00]One\n[00:04.00]\n[00:10.00]Two\n[00:12.00]• • •','x.lrc');
assert.equal(plain.length,2);assert.equal(plain[0].end,4);assert.equal(plain[1].end,12);assert.equal(state(plain,5).gap,true);assert.equal(state(plain,14).gap,true);
const legacy=[{time:2,text:'One'},{time:4,text:'…'},{time:10,text:'Two'}];assert.equal(state(legacy,6).gap,true);assert.deepEqual(state(legacy,11).active,[2]);assert(isGapCue('...'));assert(!isGapCue('Hello...'));
const unbounded=parseTimedLyrics('[00:02.00]One\n[00:10.00]Two','x.lrc');assert.deepEqual(state(unbounded,5).active,[0]);assert.deepEqual(state(unbounded,40).active,[1]);
const vtt=parseTimedLyrics('WEBVTT\n\n00:02.000 --> 00:09.000\nSilver <00:03.000>lanterns\n\n00:04.000 --> 00:06.000\nBlue <00:05.000>water','x.vtt');
assert.deepEqual(state(vtt,5).active,[0,1]);assert.deepEqual(state(vtt,7).active,[0]);assert.equal(state(vtt,9).gap,true);assert.equal(vtt[0].words[0].time,2);assert.equal(vtt[0].words.at(-1).end,9);
const example=LYRIC_TRANSCRIPTION_PROMPT.match(/<\?xml[\s\S]*?<\/tt>/)[0],ttml=parseTimedLyrics(example,'prompt.ttml');
assert.equal(ttml[0].time,2);assert.equal(ttml[0].end,4);assert.equal(ttml[0].words[1].time,3);assert.equal(ttml[0].words[1].end,4);assert.equal(ttml[2].time,10);assert.equal(ttml[1].agent,'v2');assert.equal(ttml[1].role,'x-bg');assert.deepEqual(state(ttml,3.75).active,[0,1]);assert.equal(state(ttml,5).gap,true);
assert.equal(normalizeSyncedLyrics({synced:ttml}).synced[2].time,10);
console.log('Enhanced LRC end gaps, bare/legacy marker gaps, line-only compatibility, WebVTT overlap and exact prompt TTML verified.');

// Simultaneous voices are independent, including a sustained earlier voice
// that outlasts the later row. The gap starts after the latest actual end.
const voices=[
 {time:2,end:12,text:'Sustained',agent:'lead',words:[{time:2,end:12,text:'Sustained'}]},
 {time:4,end:5,text:'Response',agent:'back',role:'x-bg'},
 {time:15,end:16,text:'Next'}];
const timeline=buildLyricTimeline(voices);
const at=t=>lyricStateAt(timeline,t,20);
assert.deepEqual(at(4.5).active,[0,1]);
assert.deepEqual(at(7).active,[0]);
assert.deepEqual(at(4).active,[0,1]); // seek backwards
assert.deepEqual(at(5).active,[0]);   // end-exclusive
assert.deepEqual(at(13.5).active,[]);
assert.equal(at(13.5).gapStart,12);
assert.equal(at(13.5).gapEnd,15);
assert.equal(at(13.5).gapDuration,3);
assert.equal(at(13.5).gapProgress,.5);
assert.equal(at(13.5).showDots,true);
assert.equal(at(12).gapProgress,0);
assert.equal(at(15).showDots,false);
assert.equal(at(1).showDots,false); // intro shorter than threshold
assert.equal(at(18).showDots,true); // bounded outro
assert.equal(at(18).gapProgress,.5);
assert.equal(lyricStateAt(timeline,18).showDots,false); // no guessed track end
assert.equal(lyricStateAt(timeline,20.1,20).showDots,false);

const breath=[{time:5,end:8,text:'Alpha'},{time:8.25,end:10,text:'Beta'}];
const breathTL=buildLyricTimeline(breath);
let gap=lyricStateAt(breathTL,2.5,15);
assert.equal(gap.gapDuration,5);assert.equal(gap.gapProgress,.5);assert.equal(gap.showDots,true);
gap=lyricStateAt(breathTL,8.1,15);
assert.equal(gap.gap,true);assert.equal(gap.showDots,false);assert.equal(gap.gapDuration,.25);

const simultaneous=[{time:1,end:4,text:'First'},{time:1,end:6,text:'Second'},{time:2,text:'• • •'},{time:9,end:10,text:'Third'}];
assert.deepEqual(state(simultaneous,1).active,[0,1]);
assert.deepEqual(state(simultaneous,2.5).active,[0,1]); // dots don't override a real vocal
assert.deepEqual(state(simultaneous,5).active,[1]);
assert.equal(state(simultaneous,7).gapStart,6);
assert.equal(state(simultaneous,7).showDots,true);
assert.equal(state(simultaneous,7).previous,1);
assert.equal(state(simultaneous,7).upcoming,3);

const manual=[{time:2,text:'One'},{time:4,text:'...'},{time:8,text:'Two'}];
assert.equal(state(manual,6).showDots,true);assert.equal(state(manual,6).gapProgress,.5);
assert.deepEqual(state(manual,8).active,[2]);
const trailing=[{time:1,text:'One'},{time:5,text:'• • •'}];
assert.equal(lyricStateAt(buildLyricTimeline(trailing),7,9).gapStart,5);
assert.equal(lyricStateAt(buildLyricTimeline(trailing),7,9).gapProgress,.5);

const boundedWords=[
 {time:2,text:'Sustained',words:[{text:'Sus',time:2,end:4},{text:'tained',time:4,end:10}]},
 {time:4,text:'Different voice',end:5},
 {time:14,text:'New',end:16}];
assert.deepEqual(state(boundedWords,8).active,[0]); // known word end extends inferred line boundary
assert.equal(state(boundedWords,12).gapStart,10);
assert.equal(state(boundedWords,12).gapProgress,.5);
assert.equal(state([{time:1,text:'Unknown final'}],500).gap,false); // unbounded final cue
assert.equal(lyricStateAt(buildLyricTimeline([{time:1,text:'Explicit last',words:[{time:1,end:3,text:'Explicit last'}]}]),5,7).showDots,true);

// Compare the tree's active-cue lookup against a reference interval scan.
const denselyOverlapping=Array.from({length:1000},(_,i)=>({time:i/5,end:i/5+(i%7===0?30:.3),text:'Note '+i}));
const denseTL=buildLyricTimeline(denselyOverlapping);
for(const t of [0,.25,8,189.75,40,12,199.9,220])
 assert.deepEqual(lyricStateAt(denseTL,t,240).active,denselyOverlapping.flatMap((r,i)=>r.time<=t&&t<r.end?[i]:[]));
console.log('Independent overlapping/sustained voices, interval tree, bounded intros/outros, meaningful gap thresholds, markers and seek progress verified.');
