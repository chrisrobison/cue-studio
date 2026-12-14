// Browser integration tests: the <cue-player> element, Studio, and both HTML export modes run in real
// headless Chrome and are compared against the core evaluator. Skipped when Chrome is not installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileTimeline, evaluate } from '../packages/core/index.js';
import { buildPresentation } from '../packages/export/build.js';
import { chromePath, serve, launch } from './chrome.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const SKIP = chromePath() ? false : 'Chrome not found (set CHROME_BIN)';
const timeline = compileTimeline(readFileSync(join(ROOT, 'examples/first-cue.cue'), 'utf8'));
const TIMES = [0, 0.5, 1.5, 6.99, 7, 7.5, 8, 10.25, 12, 17.9, 19, 19.99];

// Page-side helper: seek, let the renderer settle, report visible layers in paint order.
const SNAP = `async (el, t) => {
  el.seek(t); await new Promise(r => setTimeout(r, 120));
  const kids = [...el.shadowRoot.querySelectorAll('.stage > div > div > *')];
  return kids.sort((a, b) => a.style.zIndex - b.style.zIndex).map(e => [e.tagName, +(+e.style.opacity).toFixed(4)]);
}`;
const expected = t => evaluate(timeline, t).layers.filter(l => l.type !== 'audio').map(l => [{ video: 'VIDEO', image: 'IMG', text: 'DIV' }[l.type], +l.opacity.toFixed(4)]);
const ready = sel => `new Promise(ok => { const el = document.querySelector('${sel}'); const go = () => ok(true); el.duration ? go() : el.addEventListener('ready', go, { once: true }); })`;

async function checkStates(page, sel) {
  await page.eval(ready(sel));
  for (const t of TIMES) {
    const got = await page.eval(`(${SNAP})(document.querySelector('${sel}'), ${t})`);
    assert.deepEqual(got, expected(t), `${sel} at ${t}s`);
  }
}

test('browser: component, Studio and both export modes', { skip: SKIP, timeout: 120_000 }, async t => {
  const work = await mkdtemp(join(tmpdir(), 'cue-browser-'));
  await buildPresentation({ input: join(ROOT, 'examples/first-cue.cue'), output: join(work, 'dir') + '/' });
  await buildPresentation({ input: join(ROOT, 'examples/first-cue.cue'), output: join(work, 'embedded.html'), embed: true });
  const project = await serve(ROOT), exported = await serve(work), chrome = await launch();
  t.after(async () => { await chrome.close(); project.close(); exported.close(); });

  await t.test('<cue-player src> matches the core evaluator at every sampled time', async () => {
    const page = await chrome.page(`${project.url}/examples/embed.html`);
    await checkStates(page, '#a');
    await page.close();
  });
  await t.test('inline source, independent instances, errors, cleanup', async () => {
    const page = await chrome.page(`${project.url}/examples/embed.html`);
    await page.eval(ready('#b')); await page.eval(ready('#a'));
    const r = await page.eval(`(async () => {
      const a = document.querySelector('#a'), b = document.querySelector('#b');
      b.seek(2); a.seek(12);
      await b.play(); await new Promise(r => setTimeout(r, 200));
      const out = { bPaused: b.paused, aPaused: a.paused, aTime: a.currentTime, bDur: b.duration, aDur: a.duration };
      b.pause();
      const c = document.createElement('cue-player'); document.body.append(c);
      const errs = []; c.addEventListener('error', e => errs.push(e.detail));
      await c.load({ source: 'duration 5s\\nat 0s\\n  wobble' }).catch(() => {});
      await c.load('missing.cue').catch(() => {});
      out.errs = errs.map(e => [e.fatal, e.line, e.message.slice(0, 40)]);
      c.remove(); out.released = c._player === null;
      return out;
    })()`);
    assert.deepEqual([r.bPaused, r.aPaused, r.aTime, r.bDur, r.aDur], [false, true, 12, 10, 20]);
    assert.deepEqual(r.errs[0], [true, 3, "Line 3: unknown instruction 'wobble'"]);
    assert.equal(r.errs[1][0], true);
    assert.equal(r.released, true);
    await page.close();
  });
  await t.test('directory export matches the evaluator and loads real media', async () => {
    const page = await chrome.page(`${exported.url}/dir/index.html`);
    await checkStates(page, 'cue-player');
    const media = await page.eval(`[...document.querySelector('cue-player').shadowRoot.querySelectorAll('video')].map(v => v.currentSrc.split('/').slice(-2).join('/'))`);
    assert.ok(media.every(m => m.startsWith('assets/')), media.join());
    // real footage can take a moment to buffer on a slow machine: wait for it rather than sampling once
    const rs = await page.eval(`(async () => { const el = document.querySelector('cue-player'); await (${SNAP})(el, 3); const v = el.shadowRoot.querySelector('video');
      for (let i = 0; i < 50 && v.readyState < 2; i++) await new Promise(r => setTimeout(r, 100)); return v.readyState; })()`);
    assert.ok(rs >= 2, `video readyState ${rs}`);
    await page.close();
  });
  await t.test('embedded export works from file:// and matches the evaluator', async () => {
    const page = await chrome.page(pathToFileURL(join(work, 'embedded.html')).href);
    await page.eval(`new Promise(r => setTimeout(r, 1500))`);
    await checkStates(page, 'cue-player');
    const errs = await page.eval(`document.querySelectorAll('script[src], link[href]').length`);
    assert.equal(errs, 0);
    await page.close();
  });
  await t.test('play runs to the end: ended fires once, paused, composition empty', async () => {
    const page = await chrome.page(`${exported.url}/dir/index.html`);
    await page.eval(ready('cue-player'));
    const r = await page.eval(`(async () => {
      const el = document.querySelector('cue-player'); let ended = 0; el.addEventListener('ended', () => ended++);
      el.seek(19.2); await el.play(); await new Promise(r => setTimeout(r, 1500));
      return { ended, paused: el.paused, t: el.currentTime, layers: el.shadowRoot.querySelectorAll('.stage > div > div > *').length };
    })()`);
    assert.deepEqual(r, { ended: 1, paused: true, t: 20, layers: 0 });
    await page.close();
  });
  await t.test('Web Audio mixer: decodes, loops from an in-point, pans, and falls back on failure', async () => {
    const page = await chrome.page(`${project.url}/examples/embed.html`);
    const r = await page.eval(`(async () => {
      const { compileTimeline } = await import('/packages/core/index.js');
      const { CuePlayer } = await import('/packages/runtime/player.js');
      const host = document.createElement('div'); host.style.width = '320px'; document.body.append(host);
      const tl = compileTimeline('duration 30s\\nat 0s\\n  audio "music.mp3" on track m loop from 2s pan -0.5\\nat 0s\\n  audio "nope.mp3" on track n');
      const p = new CuePlayer(host, tl, { webAudio: true, baseUrl: location.origin + '/examples/media/' });
      const errors = []; p.on('mediaerror', e => errors.push(e.source));
      p.seek(1); await p.play();
      for (let i = 0; i < 100 && !p.mixer.voices.size; i++) await new Promise(r => setTimeout(r, 50));
      await new Promise(r => setTimeout(r, 1200));
      const v = [...p.mixer.voices.values()][0];
      const dur = [...p.mixer.buffers.values()].find(b => b.buffer).buffer.duration;
      const out = { voices: p.mixer.voices.size, running: p.mixer.running, pan: v.pan.pan.value, loop: v.source.loop, loopStart: v.source.loopStart,
        dur: +dur.toFixed(2), time: +p.currentTime.toFixed(1), stalled: p.stalled, errors };
      p.destroy();
      return out;
    })()`);
    assert.equal(r.voices, 1);
    assert.equal(r.running, true);
    assert.deepEqual([r.pan, r.loop, r.loopStart], [-0.5, true, 2]);
    assert.ok(r.time >= 2 && r.time < 4, `time ${r.time}`);
    assert.equal(r.stalled, false);
    assert.ok(r.errors.includes('nope.mp3'), r.errors.join());
    await page.close();
  });
  await t.test('Studio compiles, previews, seeks and shows the inspector', async () => {
    const page = await chrome.page(`${project.url}/packages/studio/index.html`);
    await page.eval(`new Promise(r => { const f = () => window.cueStudio?.player.duration ? r() : setTimeout(f, 100); f(); })`);
    const r = await page.eval(`(async () => {
      const s = window.cueStudio; s.player.seek(7.5); await new Promise(r => setTimeout(r, 200));
      return { msg: document.querySelector('#message').textContent, clips: document.querySelectorAll('.clip').length,
        overlaps: document.querySelectorAll('.overlap').length, clock: document.querySelector('#clock').textContent, rows: document.querySelectorAll('.trow').length };
    })()`);
    assert.deepEqual(r, { msg: 'Compiled ✓', clips: 5, overlaps: 1, clock: '0:07.5 / 0:20.0', rows: 4 });
    await page.close();
  });
  await t.test('Studio exports: single HTML (embedded media) and zip (HTML + assets)', async () => {
    const page = await chrome.page(`${project.url}/packages/studio/index.html`);
    await page.eval(`new Promise(r => { const f = () => window.cueStudio?.player.duration ? r() : setTimeout(f, 100); f(); })`);
    const grab = id => page.eval(`(async () => {
      let got; const orig = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { got = { name: this.download, href: this.href }; };
      document.querySelector('${id}').click();
      for (let i = 0; i < 200 && !got; i++) await new Promise(r => setTimeout(r, 50));
      HTMLAnchorElement.prototype.click = orig;
      if (!got) return { error: document.querySelector('#message').textContent };
      const buf = new Uint8Array(await (await fetch(got.href)).arrayBuffer());
      let bin = ''; for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768));
      return { name: got.name, size: buf.length, b64: btoa(bin) };
    })()`);
    const single = await grab('#export-single');
    assert.equal(single.name, 'my-first-cue.html', single.error);
    const html = Buffer.from(single.b64, 'base64').toString('utf8');
    assert.match(html, /data:video\/mp4;base64,/);
    assert.match(html, /data:image\/png;base64,/);
    assert.match(html, /customElements\.define\('cue-player'/);
    const f = join(work, 'studio-single.html'); await writeFile(f, html);
    const p2 = await chrome.page(pathToFileURL(f).href);       // the exported file really plays on its own
    await p2.eval(`new Promise(r => setTimeout(r, 1500))`);
    await checkStates(p2, 'cue-player');
    await p2.close();
    const z = await grab('#export-zip');
    assert.equal(z.name, 'my-first-cue.zip', z.error);
    await writeFile(join(work, 's.zip'), Buffer.from(z.b64, 'base64'));
    const list = spawnSync('unzip', ['-l', join(work, 's.zip')], { encoding: 'utf8' });
    if (!list.error) {
      assert.match(list.stdout, /index\.html/);
      for (const a of ['intro.mp4', 'scene2.mp4', 'music.mp3', 'logo.png']) assert.match(list.stdout, new RegExp(`assets/${a.replace('.', '\\.')}`));
      assert.equal(spawnSync('unzip', ['-t', join(work, 's.zip')]).status, 0);
    }
    await page.close();
  });
  await t.test('Studio reports compile errors with a line number', async () => {
    const page = await chrome.page(`${project.url}/packages/studio/index.html`);
    await page.eval(`new Promise(r => { const f = () => window.cueStudio?.player.duration ? r() : setTimeout(f, 100); f(); })`);
    const r = await page.eval(`(() => { document.querySelector('#editor').value = 'duration 5s\\nat 0s\\n  text "x" colour red'; window.cueStudio.compile();
      return [document.querySelector('#message').textContent, document.querySelector('#problems').textContent]; })()`);
    assert.match(r[0], /^Line 3: unknown option 'colour'/);
    assert.match(r[1], /Line 3/);
    await page.close();
  });
});
