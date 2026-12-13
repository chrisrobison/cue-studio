// <cue-player controls autohide>: opt-in auto-hiding controls. Without the attribute nothing changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHtml } from '../packages/export/html.js';
import { compileTimeline } from '../packages/core/index.js';
import { chromePath, serve, launch } from './chrome.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const tlJson = compileTimeline('size 320x180\nduration 30s\nat 0s\n  text "x" duration 30s');

test('export flag: autohide is opt-in and only with controls', () => {
  const html = o => buildHtml({ timeline: tlJson, runtime: '/*rt*/', ...o });
  assert.doesNotMatch(html({}), /autohide/);
  assert.match(html({ autohide: true }), /<cue-player[^>]*\bcontrols autohide\b/);
  assert.doesNotMatch(html({ controls: false, autohide: true }), /autohide/);
});

test('autohide behaviour', { skip: !chromePath() && 'Chrome not found', timeout: 60_000 }, async t => {
  const server = await serve(ROOT), chrome = await launch();
  t.after(async () => { await chrome.close(); server.close(); });
  const page = await chrome.page(`${server.url}/examples/embed.html`);
  await page.eval(`(async () => {
    await import('/packages/runtime/cue-player.js');
    const tl = ${JSON.stringify(tlJson)};
    window.mk = async attrs => { const p = document.createElement('cue-player'); p.setAttribute('controls', ''); for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v); p.timeline = tl; document.body.append(p); await new Promise(r => p.addEventListener('ready', r, { once: true })); return p; };
    window.bar = p => getComputedStyle(p.shadowRoot.querySelector('.bar'));
    window.frame = p => p.shadowRoot.querySelector('.frame');
    window.sleep = ms => new Promise(r => setTimeout(r, ms));
    window.move = p => frame(p).dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
  })()`);
  const op = async (js) => page.eval(`(async () => { const p = window.P; await sleep(450); return +bar(p).opacity; })()`);
  const set = js => page.eval(`(async () => { ${js} })()`);

  await t.test('without the attribute, controls are always visible (unchanged default)', async () => {
    assert.equal(await page.eval(`(async () => { const p = await mk({}); const o = +bar(p).opacity; p.remove(); return o; })()`), 1);
  });
  await t.test('hidden at first; pointer movement shows them; they stay while paused', async () => {
    await set(`window.P = await mk({ autohide: '600' });`);
    assert.equal(await op(), 0);
    assert.equal(await page.eval(`getComputedStyle(P.shadowRoot.querySelector('.bar')).pointerEvents`), 'none');
    await set(`move(P);`);
    assert.equal(await op(), 1);
    await set(`await sleep(1200);`);
    assert.equal(await op(), 1, 'paused: no fade');
  });
  await t.test('while playing they fade after the delay and return on movement', async () => {
    await set(`await P.play(); await sleep(100);`);
    assert.equal(await page.eval(`frame(P).classList.contains('show')`), true, 'shown as playback starts');
    await set(`await sleep(1300);`);
    assert.equal(await op(), 0, 'faded after ~600 ms idle');
    assert.equal(await page.eval(`getComputedStyle(P.shadowRoot.querySelector('.bar')).pointerEvents`), 'none');
    await set(`move(P);`);
    assert.equal(await op(), 1);
    await set(`await sleep(1300);`);
    assert.equal(await op(), 0, 'fades again');
  });
  await t.test('keyboard focus on a control keeps them up', async () => {
    await set(`P.shadowRoot.querySelector('.pp').focus();`);
    assert.equal(await op(), 1);
    await set(`await sleep(1500);`);
    assert.equal(await op(), 1, 'focused: never hides');
    await set(`P.shadowRoot.querySelector('.pp').blur(); await sleep(1500);`);
    assert.equal(await op(), 0);
  });
  await t.test('pausing brings them back; the attribute can be removed live', async () => {
    await set(`P.pause();`);
    assert.equal(await op(), 1);
    await set(`P.removeAttribute('autohide');`);
    assert.equal(await op(), 1);
    await set(`P.remove();`);
  });
  await t.test('default delay is 2 s', async () => {
    await set(`window.P = await mk({ autohide: '' }); move(P); await P.play(); await sleep(1000);`);
    assert.equal(await page.eval(`+bar(P).opacity`), 1);
    await set(`await sleep(2200);`);
    assert.equal(await page.eval(`+bar(P).opacity`), 0);
  });
});
