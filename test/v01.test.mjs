import test from 'node:test';import assert from 'node:assert/strict';
import {parse,compile,stateAt,seconds,pick,example} from '../packages/core/cue.js';
test('musical durations',()=>{assert.equal(seconds('4 bars',120),8);assert.equal(seconds('250ms'),.25)});
test('parse example and repeat events',()=>{const doc=parse(example),events=compile(doc,{seed:'stable'});assert.equal(doc.bpm,85);assert.ok(events.length>10);assert.ok(events.some(e=>e.op==='play'&&e.track==='bass'));assert.ok(events.some(e=>e.start>60));});
test('seek yields same state regardless of evaluation history',()=>{const doc=parse(example),events=compile(doc,{seed:'one'});assert.deepEqual(stateAt(events,34),stateAt(events,34));assert.equal(stateAt(events,0).layers.find(e=>e.track==='keys'),undefined);assert.ok(stateAt(events,30).layers.some(e=>e.track==='keys'))});
test('pools stable for same seed, differ between seeds eventually',()=>{const x=['a','b','c'];assert.equal(pick(x,'a','c'),pick(x,'a','c'));assert.ok(new Set(Array.from({length:30},(_,i)=>pick(x,i,'c'))).size>1)});
test('invalid syntax produces line-numbered errors',()=>{assert.throws(()=>parse('show "x"\nat 4s\n  wobble foo'),/Line 3/);assert.throws(()=>parse('show "x"\npool a\n  foo'),/Line 3/)});
test('fade matches target at end',()=>{const doc=parse('show "x"\nduration 10s\nat 0s\n  play "bass/a" on track bass volume 0.4 loop\nat 2s\n  fade bass to 0 over 3s');const ev=compile(doc);assert.ok(Math.abs(stateAt(ev,3.5).layers[0].volume-.2)<1e-8);assert.equal(stateAt(ev,5).layers[0].volume,0)});

// --- Named events and relative timing ---------------------------------------------------------
const P='show "x"\nduration 30s\n';
const starts=(src,opts)=>Object.fromEntries(compile(parse(P+src),opts).map(e=>[e.name||e.value||e.op,e.start]));

test('after / with / at NAME.edge resolve against named events',()=>{
  const s=starts([
    'at 1s','  text "A" as intro for 4s',
    'after intro','  text "B" as second for 2s',
    'at intro.end + 1s','  text "C"',
    'with second','  text "D"',
    'at second.start - 500ms','  text "E"',
  ].join('\n'));
  assert.deepEqual(s,{intro:1,second:5,C:6,D:5,E:4.5});
});
test('forward references work and bars resolve against bpm',()=>{
  const s=starts('bpm 120\nat late.start - 2 bars\n  text "early"\nat 20s\n  text "x" as late');
  assert.deepEqual(s,{early:20-4,late:20});
});
test('fade events have a duration, so .end works on them',()=>{
  const s=starts('at 2s\n  fade bass to 0 over 3s as f\nafter f\n  text "next"');
  assert.equal(s.next,5);
});
test('references inside a repeat bind to the same iteration',()=>{
  const ev=compile(parse(P+'every 10s\n  text "A" as a for 2s\n  after a\n    play "bass/x" on track b volume .3 loop'));
  assert.deepEqual(ev.filter(e=>e.op==='play').map(e=>e.start),[2,12,22]);
});
test('repeat iterations can refer to events outside the repeat',()=>{
  const ev=compile(parse(P+'at 3s\n  text "T" as t for 1s\nevery 10s\n  after t\n    play "bass/x" on track b loop'));
  assert.deepEqual(ev.filter(e=>e.op==='play').map(e=>e.start),[4,4,4]);
});
test('for TIME expires a layer in stateAt',()=>{
  const ev=compile(parse(P+'at 1s\n  text "A" for 2s'));
  assert.equal(stateAt(ev,2.9).layers.length,1);
  assert.equal(stateAt(ev,3).layers.length,0);
});
test('circular timing is reported with the cycle',()=>{
  assert.throws(()=>compile(parse(P+'at b.end\n  text "A" as a for 1s\nat a.end\n  text "B" as b for 1s')),/Line \d+: circular timing: .*'a'.*'b'.*'a'/);
  assert.throws(()=>compile(parse(P+'after self\n  text "A" as self for 1s')),/circular timing/);
});
test('reference errors are line-numbered and independent of the horizon',()=>{
  assert.throws(()=>compile(parse(P+'at 1s\n  text "A"\nafter nope\n  text "B"')),/Line 5: unknown event 'nope'/);
  assert.throws(()=>compile(parse(P+'at 1s\n  text "A" as a\nafter a\n  text "B"')),/Line 5: 'a' .* has no duration/);
  assert.throws(()=>compile(parse(P+'every 10s\n  text "A" as a for 1s\nafter a\n  text "B"')),/Line 5: 'a' is inside the repeat on line 3/);
  assert.throws(()=>compile(parse(P+'at x.start - 5s\n  text "B"\nat 1s\n  text "A" as x')),/Line 3: starts before 0/);
});
test('reference syntax errors',()=>{
  assert.throws(()=>parse(P+'at a\n  text "x"'),/Line 3: 'at a' needs \.start or \.end/);
  assert.throws(()=>parse(P+'after a.end\n  text "x"'),/Line 3: 'after' takes a bare event name/);
  assert.throws(()=>parse(P+'text "x" as a\ntext "y" as a'),/Line 4: duplicate event name 'a' \(first used on line 3\)/);
  assert.throws(()=>parse(P+'text "x" for'),/Line 3: expected a duration after 'for'/);
  assert.throws(()=>parse(P+'fade a to 0 over 1s for 2s'),/Line 3: fade takes 'over TIME'/);
});
