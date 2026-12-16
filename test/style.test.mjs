// `scroll`, `class` and the `css` header line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileTimeline, parse } from '../packages/core/index.js';
import { QewPlayer } from '../packages/runtime/player.js';
import { collectSources, rewriteSources, mimeOf } from '../packages/export/assets.js';
import { makeDom } from './fake-dom.mjs';

const SRC = `show "s"
size 1000x500
duration 10s
css "style/brand.css"
css "style/brand.css"
at 0s
  text "TICKER" on track tk position bottom size 40 scroll 200 duration 8s
  text "Hello" on track h class "headline breaking" color "#f00"
  image "a.png" on track i class logo`;

test('css lines and class/scroll options reach the timeline', () => {
  const tl = compileTimeline(SRC);
  assert.deepEqual(tl.composition.css, [{ path: 'style/brand.css', line: 4 }], 'repeated paths collapse');
  const [tick, hello, img] = tl.clips;
  assert.equal(tick.props.scroll, 200); assert.equal(tick.class, undefined);
  assert.equal(hello.class, 'headline breaking'); assert.deepEqual(hello.set, ['color']);
  assert.equal(img.class, 'logo');
  assert.equal(compileTimeline('duration 5s\nat 0s\n  text "x"').composition.css, undefined);
});

test('bad values are rejected with line numbers', () => {
  const bad = (s, re) => assert.throws(() => parse(s), re);
  bad('at 0s\n  text "x" scroll 0', /Line 2/);
  bad('at 0s\n  image "a.png" scroll 50', /does not apply to image/);
  bad('at 0s\n  text "x" class "a;b"', /CSS class name/);
  bad('css "javascript:alert(1)"\nat 0s\n  text "x"', /Line 1/);
  assert.throws(() => parse('css "a.css"', { module: true }), /main file/);
});

test('the player scrolls the line, applies the class and loads the stylesheet', () => {
  const { container } = makeDom();
  let now = 0;
  const p = new QewPlayer(container, compileTimeline(SRC), { raf: null, now: () => now, baseUrl: 'http://test/' });
  p.seek(0);
  const links = p.viewport.children.filter(e => e.tagName === 'LINK');
  assert.deepEqual(links.map(l => l.href), ['http://test/style/brand.css']);
  const els = Object.fromEntries(p.stage.children.map(e => [e.textContent || e.tagName, e]));
  const x = el => +/translate\((-?[\d.]+)px/.exec(el.style.transform)[1];
  assert.equal(x(els.TICKER), 1000);
  p.seek(2); assert.equal(x(els.TICKER), 600);
  assert.equal(els.TICKER.style.whiteSpace, 'pre');
  assert.equal(els.Hello.className, 'qew-text headline breaking');
  assert.equal(els.Hello.style.color, '#f00', 'what the script sets stays inline');
  assert.equal(els.Hello.style.fontSize, '', 'what it does not set is left to the class');
  assert.equal(els.IMG.className, 'logo');
});

test('export treats the stylesheet like media', () => {
  const tl = compileTimeline(SRC);
  assert.ok(collectSources(tl).some(s => s.source === 'style/brand.css'));
  assert.equal(rewriteSources(tl, { 'style/brand.css': 'assets/brand.css' }).composition.css[0].path, 'assets/brand.css');
  assert.equal(mimeOf('a/brand.css'), 'text/css');
});
