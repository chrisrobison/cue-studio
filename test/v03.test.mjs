import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, compileTimeline, evaluate, mediaPosition } from '../packages/core/index.js';
import { CuePlayer } from '../packages/runtime/player.js';
import { makeDom } from './fake-dom.mjs';

const tl = src => compileTimeline(`duration 20s\n${src}`);
const bad = (src, re) => assert.throws(() => parse(`duration 20s\n${src}`), re);

test('from / rate / pan / curve land in clip props', () => {
  const t = tl('at 0s\n  video "a.mp4" from 2s rate 1.5\n  audio "m.mp3" from 500ms pan -0.5 curve equal-power');
  const [v, a] = t.clips;
  assert.deepEqual([v.props.from, v.props.rate], [2, 1.5]);
  assert.deepEqual([a.props.from, a.props.pan, a.props.curve], [0.5, -0.5, 'equal-power']);
  assert.deepEqual([a.props.rate, v.props.curve], [1, 'linear']);
});
test('new media options are validated', () => {
  bad('at 0s\n  text "x" from 1s', /Line 3: 'from' does not apply to text/);
  bad('at 0s\n  video "a.mp4" pan 0.5', /Line 3: 'pan' does not apply to video/);
  bad('at 0s\n  video "a.mp4" rate 9', /Line 3: rate must be between/);
  bad('at 0s\n  audio "a.mp3" pan 2', /Line 3: pan must be between/);
  bad('at 0s\n  audio "a.mp3" curve cubic', /Line 3: expected linear or equal-power/);
  bad('at 0s\n  audio "a.mp3" from', /Line 3: expected a duration after 'from'/);
});
test('text styling options', () => {
  const t = tl('at 0s\n  text "Hi" font "Georgia" weight bold italic outline "#000" 3\n  text "Yo" on track b weight 300 outline red');
  assert.deepEqual([t.clips[0].props.font, t.clips[0].props.weight, t.clips[0].props.italic], ['Georgia', 700, true]);
  assert.deepEqual(t.clips[0].props.outline, { color: '#000', width: 3 });
  assert.deepEqual([t.clips[1].props.weight, t.clips[1].props.outline.width, t.clips[1].props.font], [300, 2, null]);
  bad('at 0s\n  text "x" weight heavy', /Line 3: expected normal, bold or 100-900/);
  bad('at 0s\n  text "x" font "a;b"', /Line 3: expected a font family/);
  bad('at 0s\n  video "a.mp4" font "Arial"', /Line 3: 'font' does not apply to video/);
});
test('mediaPosition: in-point, rate, loop, end', () => {
  const p = (o, t, d) => mediaPosition({ from: 0, rate: 1, loop: false, ...o }, t, d);
  assert.deepEqual(p({ from: 2 }, 3, 10), { position: 5, finished: false });
  assert.deepEqual(p({ rate: 2 }, 3, 10), { position: 6, finished: false });
  assert.deepEqual(p({ from: 2 }, 9, 10), { position: 10, finished: true });
  assert.deepEqual(p({ from: 2, loop: true }, 9, 10), { position: 3, finished: false }); // loops [2,10)
  assert.deepEqual(p({ from: 1 }, 3, undefined), { position: 4, finished: false });
});
test('equal-power crossfade keeps constant power; linear dips', () => {
  const src = e => `at 0s\n  audio "a.mp3" on track m duration 10s\nat 8s\n  audio "b.mp3" on track m crossfade 2s ${e}`;
  const power = (t, time) => evaluate(t, time).layers.reduce((s, l) => s + l.volume ** 2, 0);
  const ep = tl(src('curve equal-power')), lin = tl(src(''));
  // equal-power needs `curve` on both clips to be symmetric; the outgoing clip is the first one
  const epBoth = tl(`at 0s\n  audio "a.mp3" on track m duration 10s curve equal-power\nat 8s\n  audio "b.mp3" on track m crossfade 2s curve equal-power`);
  assert.ok(Math.abs(power(epBoth, 9) - 1) < 1e-9);
  assert.ok(Math.abs(power(lin, 9) - 0.5) < 1e-9);
  assert.ok(ep.clips.length === 2);
});

// --- stall handling ---------------------------------------------------------------------------------
function stallSetup() {
  const { doc, container } = makeDom(30);
  let now = 0;
  const player = new CuePlayer(container, compileTimeline('duration 20s\nat 0s\n  video "a.mp4" on track v'), { raf: null, now: () => now, baseUrl: 'http://t/', stallTimeout: 5 });
  const events = []; player.on('stalled', () => events.push('stalled')); player.on('resumed', () => events.push('resumed'));
  const video = doc.created.find(e => e.tagName === 'VIDEO');
  return { player, video, events, tick: ms => { now += ms; player.update(); } };
}
test('the clock holds while media buffers and resumes afterwards', async () => {
  const { player, video, events, tick } = stallSetup();
  video.readyState = 4;
  await player.play(); tick(1000);
  assert.equal(player.currentTime, 1);
  video.readyState = 1; tick(500); tick(1000); // buffering: clock holds
  assert.equal(player.stalled, true);
  const held = player.currentTime; tick(2000);
  assert.equal(player.currentTime, held);
  video.readyState = 4; tick(100); tick(1000);
  assert.equal(player.stalled, false);
  assert.ok(player.currentTime > held && player.currentTime < held + 1.5);
  assert.deepEqual(events, ['stalled', 'resumed']);
});
test('a media file that never loads does not freeze the timeline forever', async () => {
  const { player, video, events, tick } = stallSetup();
  video.readyState = 0;
  await player.play(); tick(100);
  assert.equal(player.stalled, true);
  tick(6000); tick(100); tick(100);
  assert.equal(player.stalled, false);
  const t = player.currentTime; tick(1000);
  assert.ok(player.currentTime > t);
  assert.deepEqual(events, ['stalled', 'resumed']);
});
test('player applies in-point and rate to media elements', async () => {
  const { doc, container } = makeDom(30);
  let now = 0;
  const player = new CuePlayer(container, compileTimeline('duration 20s\nat 0s\n  video "a.mp4" from 4s rate 2'), { raf: null, now: () => now, baseUrl: 'http://t/' });
  const video = doc.created.find(e => e.tagName === 'VIDEO');
  player.seek(3);
  assert.equal(video.currentTime, 10);
  assert.equal(video.playbackRate, 2);
});
test('text styling reaches the DOM', () => {
  const { doc, container } = makeDom();
  new CuePlayer(container, compileTimeline('duration 5s\nat 0s\n  text "Hi" font "Georgia" weight 300 italic outline "#000" 2'), { raf: null, baseUrl: 'http://t/' });
  const div = doc.created.find(e => e.tagName === 'DIV' && e.textContent === 'Hi');
  assert.match(div.style.fontFamily, /"Georgia"/);
  assert.deepEqual([div.style.fontWeight, div.style.fontStyle, div.style.webkitTextStroke], ['300', 'italic', '4px #000']);
});
