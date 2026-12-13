// The published `cue-player` bundle: dist is current, one self-contained file, and works from a plain <script> tag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { chromePath, serve, launch } from './chrome.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const PKG = JSON.parse(await readFile(`${ROOT}packages/player/package.json`, 'utf8'));

test('dist/cue-player.js is up to date with the sources', async () => {
  const before = await readFile(`${ROOT}packages/player/dist/cue-player.js`, 'utf8');
  assert.equal(spawnSync('node', [`${ROOT}packages/player/build.mjs`]).status, 0);
  assert.equal(await readFile(`${ROOT}packages/player/dist/cue-player.js`, 'utf8'), before, 'run `node packages/player/build.mjs` and commit dist/');
  assert.match(before, /^\/\*! @cue-studio\/cue-player \d+\.\d+\.\d+/);
  assert.doesNotMatch(before, /^\s*(import|export)\s/m, 'no module syntax: usable as a classic script');
  assert.ok(before.length < 120_000);
});

test('package metadata is publishable', async () => {
  assert.equal(PKG.name, '@cue-studio/cue-player');
  assert.deepEqual(PKG.files.sort(), ['LICENSE', 'README.md', 'cue-player.d.ts', 'dist/cue-player.js']);
  assert.equal(JSON.parse(await readFile(`${ROOT}package.json`, 'utf8')).version, PKG.version, 'root and package versions match');
  const pack = spawnSync('npm', ['pack', '--dry-run', '--json'], { cwd: `${ROOT}packages/player`, encoding: 'utf8' });
  assert.equal(pack.status, 0, pack.stderr);
  assert.deepEqual(JSON.parse(pack.stdout)[0].files.map(f => f.path).sort(), ['LICENSE', 'README.md', 'cue-player.d.ts', 'dist/cue-player.js', 'package.json']);
});

test('works from a plain script tag: inline script, .cue src, no module imports', { skip: !chromePath() && 'Chrome not found', timeout: 60_000 }, async t => {
  const server = await serve(ROOT), chrome = await launch();
  t.after(async () => { await chrome.close(); server.close(); });
  const page = await chrome.page(`${server.url}/examples/embed.html`);
  const r = await page.eval(`(async () => {
    const s = document.createElement('script'); s.src = '/packages/player/dist/cue-player.js';
    await new Promise((ok, no) => { s.onload = ok; s.onerror = () => no(new Error('load failed')); document.head.append(s); });
    const mk = html => { const d = document.createElement('div'); d.innerHTML = html; document.body.append(d); return d.firstElementChild; };
    const ready = p => new Promise((ok, no) => { p.addEventListener('ready', () => ok(p), { once: true }); p.addEventListener('error', e => no(new Error(e.detail.message)), { once: true }); });
    const a = mk('<cue-player controls autohide><script type="text/cue">show "x"\\nsize 320x180\\nduration 3s\\nat 0s\\n  text "Hi" duration 3s<\\/script></cue-player>');
    const b = mk('<cue-player src="/examples/titles-and-overlays.cue" controls></cue-player>');
    await Promise.all([ready(a), ready(b)]);
    await a.play(); await new Promise(r => setTimeout(r, 400));
    return { defined: !!customElements.get('cue-player'), a: [a.duration, a.paused, a.currentTime > 0], b: b.duration > 0, text: a.shadowRoot.querySelector('.stage').textContent };
  })()`);
  assert.equal(r.defined, true);
  assert.deepEqual(r.a, [3, false, true]);
  assert.equal(r.b, true, 'a .cue file loaded by src compiles (the parser is in the bundle)');
  assert.match(r.text, /Hi/);
});

test('landing page: live demo plays and highlights the active script lines', { skip: !chromePath() && 'Chrome not found', timeout: 60_000 }, async t => {
  const server = await serve(ROOT), chrome = await launch();
  t.after(async () => { await chrome.close(); server.close(); });
  const page = await chrome.page(`${server.url}/index.html`);
  await page.viewport(1300, 900);
  const wait = c => page.eval(`new Promise(r => { let n = 0; const f = () => (${c}) ? r(true) : ++n > 100 ? r(false) : setTimeout(f, 100); f(); })`);
  assert.equal(await wait(`document.getElementById('player')?.timeline`), true);
  assert.equal(await page.eval(`document.querySelectorAll('#script .ln').length`), 23);
  await page.eval(`document.getElementById('player').seek(2)`);
  await wait(`document.querySelectorAll('#script .ln.on').length > 0`);
  assert.deepEqual(await page.eval(`[...document.querySelectorAll('#script .ln.on')].map(n => n.textContent.replace(/^\\d+/, '').trim())`), ['text "Write it as text." as one', 'size 60', 'duration 3s', 'fade in 600ms out 600ms']);
  assert.equal(await page.eval(`[...document.images].filter(i => i.complete && !i.naturalWidth).length`), 0);
  assert.equal(await page.eval(`document.documentElement.scrollWidth <= innerWidth`), true, 'no horizontal overflow');
});
