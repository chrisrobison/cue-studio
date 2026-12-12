import test from 'node:test';import assert from 'node:assert/strict';
import { parse, compile, buildTimeline, evaluate } from '../packages/core/index.js';
// --- Named events and relative timing ---------------------------------------------------------
const P='show "x"\nduration 30s\n';
const starts=(src,opts)=>Object.fromEntries(compile(parse(P+src),opts).map(e=>[e.name||e.value||e.op,e.start]));

test('after / with / at NAME.edge resolve against named events',()=>{
  const s=starts([
    'at 1s','  text "A" as intro duration 4s',
    'after intro','  text "B" as second duration 2s',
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
  const ev=compile(parse(P+'every 10s\n  text "A" as a duration 2s\n  after a\n    audio "bass/x" on track b volume .3 loop'));
  assert.deepEqual(ev.filter(e=>e.op==='audio').map(e=>e.start),[2,12,22]);
});
test('repeat iterations can refer to events outside the repeat',()=>{
  const ev=compile(parse(P+'at 3s\n  text "T" as t duration 1s\nevery 10s\n  after t\n    audio "bass/x" on track b loop'));
  assert.deepEqual(ev.filter(e=>e.op==='audio').map(e=>e.start),[4,4,4]);
});
test('duration expires a layer',()=>{
  const ev=compile(parse(P+'at 1s\n  text "A" duration 2s'));
  assert.equal(evaluate(buildTimeline(ev,ev.doc),2.9).layers.length,1);
  assert.equal(evaluate(buildTimeline(ev,ev.doc),3).layers.length,0);
});
test('circular timing is reported with the cycle',()=>{
  assert.throws(()=>compile(parse(P+'at b.end\n  text "A" as a duration 1s\nat a.end\n  text "B" as b duration 1s')),/Line \d+: circular timing: .*'a'.*'b'.*'a'/);
  assert.throws(()=>compile(parse(P+'after self\n  text "A" as self duration 1s')),/circular timing/);
});
test('reference errors are line-numbered and independent of the horizon',()=>{
  assert.throws(()=>compile(parse(P+'at 1s\n  text "A"\nafter nope\n  text "B"')),/Line 5: unknown event 'nope'/);
  assert.throws(()=>compile(parse(P+'at 1s\n  text "A" as a\nafter a\n  text "B"')),/Line 5: 'a' .* has no duration/);
  assert.throws(()=>compile(parse(P+'every 10s\n  text "A" as a duration 1s\nafter a\n  text "B"')),/Line 5: 'a' is inside the repeat on line 3/);
  assert.throws(()=>compile(parse(P+'at x.start - 5s\n  text "B"\nat 1s\n  text "A" as x')),/Line 3: starts before 0/);
});
test('reference syntax errors',()=>{
  assert.throws(()=>parse(P+'at a\n  text "x"'),/Line 3: 'at a' needs \.start or \.end/);
  assert.throws(()=>parse(P+'after a.end\n  text "x"'),/Line 3: 'after' takes a bare event name/);
  assert.throws(()=>parse(P+'text "x" as a\ntext "y" as a'),/Line 4: duplicate event name 'a' \(first used on line 3\)/);
  assert.throws(()=>parse(P+'text "x" duration'),/Line 3: expected a duration after 'duration'/);
  assert.throws(()=>parse(P+'fade a to 0 over 1s for 2s'),/Line 3: fade takes 'over TIME'/);
});
