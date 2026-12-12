import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse, compileTimeline, evaluate } from '../packages/core/index.js';

const FIRST = readFileSync(new URL('../examples/first-cue.cue', import.meta.url), 'utf8');
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, `${m ?? ''} expected ${b}, got ${a}`);
const tl = src => compileTimeline(`duration 20s\n${src}`);
const layer = (t, time, track) => evaluate(t, time).layers.find(l => l.track === track);

// --- language ----------------------------------------------------------------------------------------
test('composition settings and the v0.2 example parse', () => {
  const doc = parse(FIRST);
  assert.equal(doc.title, 'My First Cue');
  assert.deepEqual([doc.width, doc.height, doc.fps, doc.duration], [1920, 1080, 30, 20]);
});
test('inline options and indented property lines are equivalent', () => {
  const a = tl('at 1s\n  text "Hi" on track t position top-left size 40 color "#f00" duration 2s fade in 1s out 500ms').clips[0];
  const b = tl('at 1s\n  text "Hi" on track t\n    position top-left\n    size 40\n    color "#f00"\n    duration 2s\n    fade in 1s out 500ms').clips[0];
  delete a.id; delete b.id; delete a.line; delete b.line;
  assert.deepEqual(a, b);
  assert.deepEqual(a.transitions, { in: { type: 'fade', duration: 1 }, out: { type: 'fade', duration: 0.5 } });
});
test('comments: full line, trailing, and #hex colors are not comments', () => {
  const t = tl('# top\nat 1s   # trailing\n  text "x" color #fff duration 1s # note');
  assert.equal(t.clips[0].props.color, '#fff');
});
test('strict errors are line-numbered', () => {
  const bad = (src, re) => assert.throws(() => compileTimeline(`duration 5s\n${src}`), re);
  bad('at 0s\n  text "x" colour red', /Line 3: unknown option 'colour'/);
  bad('at 0s\n  text "x"\n    wobble 1', /Line 4: unknown property 'wobble'/);
  bad('at 0s\n  audio "a.mp3" position center', /Line 3: 'position' does not apply to audio/);
  bad('at 0s\n  text "x" size', /Line 3: expected a number after 'size'/);
  bad('at 0s\n  audio "a.mp3" volume 2', /Line 3: volume must be between 0 and 1/);
  bad('at 0s\n  text "x" duration 1s duration 2s', /Line 3: duplicate 'duration'/);
  bad('at 0s\n  text "x"\n    fade in 1s\n    fade in 2s', /Line 5: duplicate 'fade in'/);
  bad('at 0s\n  video "a.mp4" crossfade 1s fade in 1s', /Line 3: 'crossfade' and 'fade in'/);
  bad('at 0s\n  text "x" fade sideways', /Line 3: expected 'fade in TIME/);
  bad('at 0s\n  text "unterminated', /Line 3: (missing text|invalid or unterminated)/);
  bad('at 0s\n  text choose nope', /Line 3: unknown or empty pool 'nope'/);
  bad('at 0s\n  fade music to 3 over 1s', /Line 3: to must be between/);
  assert.throws(() => parse('size 100\nat 0s\n  stop'), /Line 1: expected size WIDTHxHEIGHT/);
  assert.throws(() => parse('at 0s\n  size 1920x1080'), /Line 2: size must be top level/);
  assert.throws(() => parse('fps 0\nat 0s\n  stop'), /Line 1: fps must be between/);
});
test('default tracks by media type', () => {
  const t = tl('at 0s\n  video "a.mp4"\n  audio "a.mp3"\n  image "a.png"\n  text "x"');
  assert.deepEqual(t.clips.map(c => c.track).sort(), ['background', 'music', 'overlay', 'text']);
});

// --- normalized timeline -----------------------------------------------------------------------------------
test('timeline IR: explicit start, end, track, source, props, transitions, automation; plain JSON', () => {
  const t = compileTimeline(FIRST);
  assert.equal(t.format, 'cue-timeline');
  assert.equal(t.version, '0.2');
  assert.deepEqual(t.composition, { title: 'My First Cue', width: 1920, height: 1080, fps: 30, duration: 20, bpm: 85, key: 'Am', stopAt: null });
  assert.deepEqual(JSON.parse(JSON.stringify(t)), t);
  assert.equal(t.clips.length, 5);
  for (const c of t.clips) for (const k of ['id', 'track', 'type', 'start', 'end', 'props', 'transitions', 'automation']) assert.ok(k in c, `${c.id} lacks ${k}`);
  const byTrack = Object.fromEntries(t.clips.map(c => [c.source ?? c.text, c]));
  assert.deepEqual([byTrack['media/intro.mp4'].start, byTrack['media/intro.mp4'].end], [0, 8]);
  assert.deepEqual([byTrack['media/scene2.mp4'].start, byTrack['media/scene2.mp4'].end], [7, 20]);
  assert.deepEqual([byTrack['HELLO WORLD'].start, byTrack['HELLO WORLD'].end], [1, 6]);
  assert.deepEqual([byTrack['media/logo.png'].start, byTrack['media/logo.png'].end], [10, 18]);
  assert.equal(byTrack['media/music.mp3'].end, 20); // open-ended: lives to the end of the composition
  assert.deepEqual(byTrack['media/music.mp3'].automation, [{ property: 'volume', to: 0, start: 18, end: 20, line: 32 }]);
  assert.deepEqual(t.tracks.map(x => x.id), ['background', 'music', 'title', 'overlay']);
});
test('track layering: first appearance, overridable with `track NAME layer N`', () => {
  const a = tl('at 0s\n  text "a" on track hi\n  text "b" on track lo');
  assert.deepEqual(a.tracks.map(x => x.id), ['hi', 'lo']);
  const b = tl('track hi layer 9\ntrack lo layer 1\nat 0s\n  text "a" on track hi\n  text "b" on track lo');
  assert.deepEqual(b.tracks.map(x => x.id), ['lo', 'hi']);
  assert.deepEqual(evaluate(b, 0).layers.map(l => l.track), ['lo', 'hi']); // paint order, lowest first
});

// --- lifetimes, replacement, overlap --------------------------------------------------------------------
test('media lifetime: half-open [start, end) at exact boundaries', () => {
  const t = tl('at 2s\n  text "x" duration 3s');
  assert.equal(layer(t, 1.999999, 'text'), undefined);
  assert.ok(layer(t, 2, 'text'));
  assert.ok(layer(t, 4.999999, 'text'));
  assert.equal(layer(t, 5, 'text'), undefined);
});
test('replacement: a new clip on a track ends the previous one at the instant it starts', () => {
  const t = tl('at 0s\n  video "a.mp4"\nat 5s\n  video "b.mp4"');
  assert.deepEqual(t.clips.map(c => [c.source, c.start, c.end]), [['a.mp4', 0, 5], ['b.mp4', 5, 20]]);
  assert.equal(layer(t, 4.999, 'background').source, 'a.mp4');
  assert.equal(layer(t, 5, 'background').source, 'b.mp4');
  assert.equal(evaluate(t, 5).layers.filter(l => l.track === 'background').length, 1);
});
test('explicit duration shorter than replacement leaves a gap; longer is cut by the replacement', () => {
  const gap = tl('at 0s\n  image "a.png" duration 2s\nat 5s\n  image "b.png"');
  assert.deepEqual(gap.clips.map(c => [c.start, c.end]), [[0, 2], [5, 20]]);
  const cut = tl('at 0s\n  image "a.png" duration 9s\nat 5s\n  image "b.png"');
  assert.deepEqual(cut.clips.map(c => [c.start, c.end]), [[0, 5], [5, 20]]);
});
test('different tracks overlap freely and are layered', () => {
  const t = tl('at 0s\n  video "a.mp4"\n  text "x"\n  image "l.png"');
  assert.deepEqual(evaluate(t, 1).layers.map(l => l.track), ['background', 'text', 'overlay']);
});
test('clips are clipped to the composition duration; clips starting after it are dropped', () => {
  const t = compileTimeline('duration 10s\nat 8s\n  text "a" duration 9s\nat 10s\n  text "late"');
  assert.equal(t.clips.length, 1);
  assert.equal(t.clips[0].end, 10);
});
test('same-instant replacement drops the shadowed clip with a warning', () => {
  const t = tl('at 3s\n  text "first"\n  text "second"');
  assert.deepEqual(t.clips.map(c => c.text), ['second']);
  assert.match(t.warnings[0].message, /zero length/);
});
test('stop ends all clips and ignores later ones', () => {
  const t = tl('at 0s\n  audio "a.mp3"\n  text "t"\nat 4s\n  stop\nat 6s\n  text "never"');
  assert.deepEqual(t.clips.map(c => c.end), [4, 4]);
  assert.equal(t.composition.stopAt, 4);
  assert.ok(t.warnings.some(w => /after 'stop'/.test(w.message) || /stop/.test(w.message)));
  assert.equal(evaluate(t, 4).layers.length, 0);
});

// --- fades and transitions ----------------------------------------------------------------------------------
test('fade in / fade out are linear ramps anchored to the clip edges', () => {
  const t = tl('at 2s\n  text "x" duration 4s fade in 1s out 2s');
  near(layer(t, 2, 'text').opacity, 0);
  near(layer(t, 2.5, 'text').opacity, 0.5);
  near(layer(t, 3, 'text').opacity, 1);
  near(layer(t, 3.9, 'text').opacity, 1);
  near(layer(t, 4, 'text').opacity, 1);       // out ramp starts at end - 2s = 4s
  near(layer(t, 5, 'text').opacity, 0.5);
  near(layer(t, 5.999, 'text').opacity, 0.0005);
});
test('fade on audio ramps volume, never opacity', () => {
  const t = tl('at 0s\n  audio "a.mp3" volume 0.8 duration 10s fade in 2s out 2s');
  near(layer(t, 1, 'music').volume, 0.4);
  near(layer(t, 5, 'music').volume, 0.8);
  near(layer(t, 9, 'music').volume, 0.4);
  assert.equal(layer(t, 5, 'music').opacity, 0);
});
test('crossfade: overlap on one track, outgoing video stays opaque, incoming ramps in; audio ramps both', () => {
  const t = compileTimeline(FIRST);
  const [intro, scene] = t.clips.filter(c => c.track === 'background');
  assert.deepEqual(intro.transitions.out, { type: 'crossfade', duration: 1 });
  assert.deepEqual(scene.transitions.in, { type: 'crossfade', duration: 1 });
  const at = x => evaluate(t, x).layers.filter(l => l.track === 'background');
  assert.equal(at(6.99).length, 1);
  assert.equal(at(7).length, 2);          // overlap begins exactly at the crossfade start
  near(at(7)[1].opacity, 0);              // incoming starts transparent
  near(at(7.25)[1].opacity, 0.25);
  assert.equal(at(7.25)[0].opacity, 1);   // outgoing picture stays opaque beneath (true dissolve)
  near(at(7.25)[0].volume, 0.75); near(at(7.25)[1].volume, 0.25); // audio is equal-gain
  assert.equal(at(8).length, 1);          // outgoing ends exactly when the crossfade completes
  assert.equal(at(8)[0].source, 'media/scene2.mp4');
  near(at(8)[0].opacity, 1);
});
test('crossfade extends an open-ended outgoing clip by the crossfade length', () => {
  const t = tl('at 0s\n  video "a.mp4"\nat 5s\n  video "b.mp4" crossfade 2s');
  assert.deepEqual(t.clips.map(c => [c.start, c.end]), [[0, 7], [5, 20]]);
});
test('crossfade longer than the clip is clamped with a warning; with nothing to cross it is a fade-in', () => {
  const t = tl('at 0s\n  video "a.mp4"\nat 5s\n  video "b.mp4" duration 1s crossfade 3s');
  assert.equal(t.clips[1].transitions.in.duration, 1);
  assert.match(t.warnings[0].message, /clamped/);
  const solo = tl('at 1s\n  video "a.mp4" crossfade 2s');
  assert.deepEqual(solo.clips[0].transitions.in, { type: 'fade', duration: 2 });
});
test('fade automation: ramps from the current value, holds the target, chains', () => {
  const t = tl('at 0s\n  audio "m.mp3" volume 0.4 loop\nat 2s\n  fade music to 0 over 4s\nat 4s\n  fade music to 1 over 2s');
  near(layer(t, 1, 'music').volume, 0.4);
  near(layer(t, 2, 'music').volume, 0.4);
  near(layer(t, 3, 'music').volume, 0.3);
  near(layer(t, 4, 'music').volume, 0.2);        // second fade starts from where the first is
  near(layer(t, 5, 'music').volume, 0.6);
  near(layer(t, 6, 'music').volume, 1);
  near(layer(t, 15, 'music').volume, 1);          // holds
});
test('fade automation binds to the clip alive at its start, and is dropped with a warning if none', () => {
  const t = tl('at 0s\n  audio "a.mp3" duration 5s\nat 6s\n  fade music to 0 over 1s\nat 8s\n  audio "b.mp3"');
  assert.equal(t.clips.every(c => c.automation.length === 0), true);
  assert.match(t.warnings[0].message, /no clip is active/);
  assert.equal(layer(t, 9, 'music').volume, 1); // a fade never leaks onto a later clip
});
test('visual fade automation scales opacity (and video volume)', () => {
  const t = tl('at 0s\n  video "a.mp4" volume 0.5\nat 2s\n  fade background to 0 over 2s');
  near(layer(t, 3, 'background').opacity, 0.5);
  near(layer(t, 3, 'background').volume, 0.25);
});

// --- determinism ----------------------------------------------------------------------------------------------
test('seeking is history-free: any visiting order yields identical state', () => {
  const t = compileTimeline(FIRST);
  const times = Array.from({ length: 81 }, (_, i) => i * 0.25);
  const forward = times.map(x => JSON.stringify(evaluate(t, x)));
  const shuffled = [...times.keys()].sort((a, b) => ((a * 7919) % 81) - ((b * 7919) % 81));
  for (const i of shuffled) assert.equal(JSON.stringify(evaluate(t, times[i])), forward[i]);
  assert.equal(evaluate(t, 20).ended, true);
  assert.equal(evaluate(t, 25).time, 20);   // clamped
  assert.equal(evaluate(t, -3).time, 0);
});
test('same source and seed compile to identical timelines; pools follow the seed', () => {
  const src = 'duration 10s\npool p\n  "a.png"\n  "b.png"\n  "c.png"\nevery 2s\n  image choose p';
  assert.deepEqual(compileTimeline(src, { seed: 's' }), compileTimeline(src, { seed: 's' }));
  assert.notDeepEqual(compileTimeline(src, { seed: 's' }), compileTimeline(src, { seed: 'other-seed-xyz' }));
});
test('relative timing still resolves in the timeline', () => {
  const t = tl('at 1s\n  text "A" as a duration 2s\nafter a\n  text "B" on track b duration 1s');
  assert.deepEqual(t.clips.map(c => [c.text, c.start, c.end]), [['A', 1, 3], ['B', 3, 4]]);
});
test('v0.1 scripts still compile to timelines: scenes, play, repeats', () => {
  const t = compileTimeline(readFileSync(new URL('../examples/midnight-frequencies-v0.1.cue', import.meta.url), 'utf8'), { seed: 'x' });
  assert.ok(t.clips.some(c => c.type === 'scene'));
  assert.ok(t.clips.some(c => c.type === 'audio' && c.track === 'bass'));
  assert.equal(t.composition.duration, 120);
});
