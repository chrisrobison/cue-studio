// The examples landing page: every example listed with a thumbnail, filters, click-to-play, Studio deep links.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { chromePath, serve, launch } from './chrome.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const LIST = JSON.parse(readFileSync(`${ROOT}examples/index.json`, 'utf8'));

test('every example has a thumbnail', () => {
  for (const e of LIST) assert.ok(existsSync(`${ROOT}examples/thumbs/${e.file.replace(/\.cue$/, '')}.jpg`), `${e.file} needs thumbs/*.jpg (node examples/make-thumbs.mjs)`);
});

test('gallery page', { skip: !chromePath() && 'Chrome not found', timeout: 60_000 }, async t => {
  const server = await serve(ROOT), chrome = await launch();
  t.after(async () => { await chrome.close(); server.close(); });
  const page = await chrome.page(`${server.url}/examples/index.html`);
  await page.viewport(1300, 900);
  const wait = cond => page.eval(`new Promise(r => { const f = () => (${cond}) ? r(true) : setTimeout(f, 100); f(); })`);
  await wait(`document.querySelectorAll('.card').length`);
  const r = await page.eval(`(async () => {
    await Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
    const cards = [...document.querySelectorAll('.card')];
    return { n: cards.length, titles: cards.map(c => c.querySelector('h2').textContent), broken: [...document.images].filter(i => !i.naturalWidth).length,
      noText: cards.filter(c => !c.querySelector('p').textContent.trim()).length, chips: [...document.querySelectorAll('.chip')].map(c => c.textContent),
      studio: cards[0].querySelector('.links a').getAttribute('href') };
  })()`);
  assert.equal(r.n, LIST.length);
  assert.deepEqual(r.titles, LIST.map(e => e.title));
  assert.equal(r.broken, 0);
  assert.equal(r.noText, 0);
  assert.deepEqual(r.chips, ['All', ...new Set(LIST.map(e => e.category))]);
  assert.equal(r.studio, `../packages/studio/index.html?example=${encodeURIComponent(LIST[0].file)}`);

  const cat = LIST.find(e => e.category !== LIST[0].category).category;
  assert.equal(await page.eval(`(() => { [...document.querySelectorAll('.chip')].find(c => c.textContent === ${JSON.stringify(cat)}).click(); return document.querySelectorAll('.card').length; })()`), LIST.filter(e => e.category === cat).length);
  assert.deepEqual(await page.eval(`(() => { document.querySelector('.chip').click(); const q = document.getElementById('q'); q.value = 'zzzz-nothing'; q.dispatchEvent(new Event('input')); return [document.querySelectorAll('.card').length, !document.getElementById('empty').hidden]; })()`), [0, true]);
  assert.equal(await page.eval(`(() => { const q = document.getElementById('q'); q.value = 'kiosk'; q.dispatchEvent(new Event('input')); return document.querySelectorAll('.card').length > 0; })()`), true);
  await page.eval(`(() => { const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input')); })()`);

  assert.equal(await page.eval(`!!document.querySelector('.shot cue-player')`), false, 'no player (so no controls) before the example is clicked');
  await page.eval(`document.querySelector('.shot').click()`);
  await wait(`document.querySelector('.shot cue-player')?.duration > 0`);
  assert.equal(await page.eval(`document.querySelectorAll('.shot cue-player').length`), 1);

  // controls: hidden before playback starts, visible once playing, faded after ~2 s idle, back on mouse movement
  const ctl = () => page.eval(`(() => { const s = document.querySelector('.shot'); return [s.querySelector('cue-player').shadowRoot.querySelector('.frame').classList.contains('show')]; })()`);
  await page.eval(`document.querySelector('.shot cue-player').pause()`);
  await page.eval(`(() => { const s = document.querySelector('.shot'); s.querySelector('cue-player').play(); })()`);
  await wait(`document.querySelector('.shot cue-player')?.shadowRoot.querySelector('.frame').classList.contains('show')`);
  assert.equal((await ctl())[0], true, 'controls appear when playback starts');
  await wait(`!document.querySelector('.shot cue-player')?.shadowRoot.querySelector('.frame').classList.contains('show')`); // fades away on its own (~2 s)
  assert.equal((await ctl())[0], false);
  await page.eval(`document.querySelector('.shot cue-player').shadowRoot.querySelector('.frame').dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))`);
  assert.equal((await ctl())[0], true, 'mouse movement brings them back');
  await page.eval(`document.querySelector('.shot cue-player').pause()`);
  await new Promise(r => setTimeout(r, 2600));
  assert.equal((await ctl())[0], true, 'controls stay while paused');
});

test('studio opens the example named in ?example=', { skip: !chromePath() && 'Chrome not found', timeout: 60_000 }, async t => {
  const server = await serve(ROOT), chrome = await launch();
  t.after(async () => { await chrome.close(); server.close(); });
  const pick = LIST[LIST.length - 1];
  const page = await chrome.page(`${server.url}/packages/studio/index.html?example=${encodeURIComponent(pick.file)}`);
  await page.eval(`new Promise(r => { const f = () => window.cueStudio?.player.duration ? r() : setTimeout(f, 100); f(); })`);
  assert.equal(await page.eval(`document.querySelector('#examples').value`), pick.file);
  assert.equal(await page.eval(`window.cueStudio.timeline.composition.title`), (await import('../packages/core/index.js')).compileTimeline(readFileSync(`${ROOT}examples/${pick.file}`, 'utf8')).composition.title);
});
