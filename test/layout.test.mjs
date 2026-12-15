// The shared layout spec (runtime/layout.js) and the two DOM-player behaviours it pins down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileTimeline } from '../packages/core/index.js';
import { boxSpec, textSpec, wrapPlan } from '../packages/runtime/layout.js';
import { QewPlayer } from '../packages/runtime/player.js';
import { makeDom } from './fake-dom.mjs';

const clip = (src, i = 0) => compileTimeline(src).clips[i];
const comp = { width: 1920, height: 1080 };

test('full-frame media fills the frame; anchors map to object-position', () => {
  const c = clip('duration 5s\nat 0s\n  video "a.mp4" position top-left');
  assert.deepEqual(boxSpec(c, comp), { full: true, rect: { x: 0, y: 0, w: 1920, h: 1080 }, fit: 'cover', objectPosition: [0, 0] });
  assert.equal(boxSpec(clip('duration 5s\nat 0s\n  image "a.png" position 20% 30%'), comp).full, true);   // no width/height: still full-frame
  assert.equal(boxSpec(clip('duration 5s\nat 0s\n  image "a.png" position 20% 30% width 100'), comp).full, false);
  assert.deepEqual(boxSpec(clip('duration 5s\nat 0s\n  image "a.png"'), comp).objectPosition, [50, 50]);          // default: centred
  assert.equal(boxSpec(clip('duration 5s\nat 0s\n  image "a.png" position 20% 30%'), comp).objectPosition, null);  // free position: browser default
});
test('anchored boxes: margin at the edges, percent inside, origin = anchor percent', () => {
  const m = Math.round(1080 * 0.03);
  const a = boxSpec(clip('duration 5s\nat 0s\n  image "a.png" position bottom-right width 200'), comp);
  assert.deepEqual([a.anchor, a.origin, a.width, a.height], [{ x: 1920 - m, y: 1080 - m }, [100, 100], 200, null]);
  const b = boxSpec(clip('duration 5s\nat 0s\n  image "a.png" position 25% 50% width 50% height 10%'), comp);
  assert.deepEqual([b.anchor, b.width, b.height], [{ x: 480, y: 540 }, 960, 108]);
});
test('text spec: styling, shadow only without outline, a width cap of 90% of the frame', () => {
  const plain = textSpec(clip('duration 5s\nat 0s\n  text "Hi" size 40 position right'), comp);
  assert.deepEqual([plain.size, plain.align, plain.weight, plain.italic, plain.shadow, plain.maxWidth, plain.lineHeight], [40, 'right', 700, false, { x: 0, y: 2, blur: 14, color: 'rgba(0,0,0,.55)' }, 1728, 1.1]);
  const fancy = textSpec(clip('duration 5s\nat 0s\n  text "Hi" font "Georgia" weight 300 italic outline red 3'), comp);
  assert.deepEqual([fancy.family, fancy.weight, fancy.italic, fancy.outline, fancy.shadow], ['"Georgia", system-ui, sans-serif', 300, true, { color: 'red', width: 3 }, null]);
});
test('wrapPlan wraps greedily at spaces, keeps explicit newlines, never splits a word', () => {
  const w = s => s.length * 10; // fixed-width stand-in for measureText
  assert.deepEqual(wrapPlan('aaa bbb ccc', 70, w), { lines: ['aaa bbb', 'ccc'], width: 70 });
  assert.deepEqual(wrapPlan('aaa bbb ccc', 500, w), { lines: ['aaa bbb ccc'], width: 110 });
  assert.deepEqual(wrapPlan('one\n\ntwo', 500, w).lines, ['one', '', 'two']);
  assert.deepEqual(wrapPlan('supercalifragilistic x', 50, w).lines, ['supercalifragilistic', 'x']);
});

// --- DOM player behaviours ---------------------------------------------------------------------------------
function player(src) {
  const { container } = makeDom();
  return new QewPlayer(container, compileTimeline(src), { raf: null, baseUrl: 'http://t/' });
}
test('DOM player stacks by track layer, not by clip start order (SPEC 4.3)', () => {
  const p = player('duration 10s\ntrack top layer 9\ntrack low layer 1\nat 0s\n  text "TOP" on track top\nat 1s\n  text "LOW" on track low');
  p.seek(2);
  const z = Object.fromEntries(p.stage.children.map(e => [e.textContent, +e.style.zIndex]));
  assert.ok(z.TOP > z.LOW, JSON.stringify(z));
});
test('same-track clips: the later-starting one is on top (crossfades)', () => {
  const p = player('duration 10s\nat 0s\n  video "a.mp4" on track v\nat 4s\n  video "b.mp4" on track v crossfade 2s');
  p.seek(5);
  const [a, b] = p.stage.children;
  assert.ok(a.src.endsWith('a.mp4') && +b.style.zIndex > +a.style.zIndex);
});
test('DOM text is sized to its content up to 90% of the frame, instead of wrapping at half the frame', () => {
  const p = player('duration 5s\nsize 1000x500\nat 0s\n  text "A fairly long centred line" size 40');
  p.seek(1);
  const s = p.stage.children[0].style;
  assert.deepEqual([s.width, s.maxWidth, s.left, s.top], ['max-content', '900px', '500px', '250px']);
});
