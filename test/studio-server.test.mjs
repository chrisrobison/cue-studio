// `cue studio` server API and the Studio thumbnail / render / mixer buttons, in headless Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { startStudio } from '../packages/studio/server.js';
import { hasFfmpeg } from '../packages/render/render.js';
import { chromePath, launch } from './chrome.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const SKIP = !chromePath() ? 'Chrome not found (set CHROME_BIN)' : !hasFfmpeg() ? 'ffmpeg not found' : false;
const TINY = 'show "t"\nsize 320x180\nfps 5\nduration 1s\nat 0s\n  image "media/logo.png" on track a fit contain\n  audio "media/beep.mp3"\n  text "Hi" size 40 duration 1s';
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const png = b => Buffer.from(b).subarray(0, 4).toString('hex') === '89504e47';
const leftovers = () => readdirSync(`${ROOT}examples`).filter(f => f.startsWith('.cue-render'));

test('studio server: API and Studio buttons', { skip: SKIP, timeout: 180_000 }, async t => {
  const server = await startStudio({ root: ROOT });
  const chrome = await launch();
  t.after(async () => { await chrome.close(); await server.close(); });
  const U = server.url;

  await t.test('capabilities, thumbnails and input validation', async () => {
    const caps = await (await fetch(`${U}/api/capabilities`)).json();
    assert.deepEqual([caps.thumb, caps.render], [true, true]);
    const ok = await post(U, '/api/thumb', { source: TINY, base: '/examples/', at: 0.5 });
    assert.equal(ok.status, 200); assert.equal(ok.headers.get('content-type'), 'image/png');
    assert.ok(png(await ok.arrayBuffer()));
    const jpg = await post(U, '/api/thumb', { source: TINY, base: '/examples/', at: 0.5, format: 'jpeg' });
    assert.equal(jpg.headers.get('content-type'), 'image/jpeg');
    assert.equal((await post(U, '/api/thumb', { source: 'at 0s\n  wobble', base: '/examples/' })).status, 422);
    assert.equal((await post(U, '/api/thumb', { source: TINY, base: '/%2e%2e%2f' })).status, 400);   // outside the served root
    assert.equal((await post(U, '/api/thumb', { base: '/examples/' })).status, 400);                  // no source
    assert.equal((await post(U, '/api/thumb', { source: TINY, base: '/examples/', at: 99 })).status, 422); // outside the composition
    assert.equal((await post(U, '/api/render', { source: TINY, base: '/examples/', format: 'avi' })).status, 400);
    assert.equal((await post(U, '/api/render', { source: TINY, base: '/examples/', fps: 'fast' })).status, 400);
    assert.equal((await fetch(`${U}/api/nope`)).status, 404);
    assert.equal((await fetch(`${U}/api/files/missing.mp4`)).status, 404);
    assert.deepEqual(leftovers(), [], 'temporary script files are cleaned up');
  });

  await t.test('render streams progress, serves the file, and refuses a second concurrent render', async () => {
    const first = post(U, '/api/render', { source: TINY, base: '/examples/', fps: 5, crf: 30 });
    await new Promise(r => setTimeout(r, 300));
    assert.equal((await post(U, '/api/render', { source: TINY, base: '/examples/' })).status, 409);
    const res = await first;
    assert.equal(res.headers.get('content-type'), 'application/x-ndjson');
    const msgs = (await res.text()).trim().split('\n').map(l => JSON.parse(l));
    assert.ok(msgs.some(m => m.type === 'progress'));
    const done = msgs.at(-1);
    assert.deepEqual([done.type, done.frames, done.width, done.height, done.audio], ['done', 5, 320, 180, true]);
    const file = await fetch(U + done.url);
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(bytes.subarray(4, 8).toString(), 'ftyp');
    assert.equal(bytes.length, done.size);
    const part = await fetch(U + done.url, { headers: { Range: 'bytes=0-99' } });
    assert.equal(part.status, 206);
    const bad = await post(U, '/api/render', { source: 'at 0s\n  video "nope.mp4"', base: '/examples/' });
    const last = (await bad.text()).trim().split('\n').map(l => JSON.parse(l)).at(-1);
    assert.equal(last.type, 'error'); assert.match(last.message, /missing assets/);
    assert.deepEqual(leftovers(), []);
  });

  await t.test('cancelling a render stops it and frees the server', async () => {
    const ctl = new AbortController();
    const long = 'show "l"\nsize 640x360\nfps 30\nduration 20s\nat 0s\n  text "x" size 40';
    const res = await fetch(`${U}/api/render`, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: long, base: '/examples/' }) });
    const reader = res.body.getReader();
    const first = JSON.parse(new TextDecoder().decode((await reader.read()).value).split('\n')[0]);
    assert.equal(first.type, 'progress');
    assert.equal((await (await fetch(`${U}/api/capabilities`)).json()).busy, true);
    ctl.abort(); await reader.read().catch(() => {});
    for (let i = 0; i < 100; i++) { await new Promise(r => setTimeout(r, 100)); if (!(await (await fetch(`${U}/api/capabilities`)).json()).busy) break; }
    assert.equal((await (await fetch(`${U}/api/capabilities`)).json()).busy, false);
    assert.deepEqual(leftovers(), []);
  });

  await t.test('Studio: buttons enabled, thumbnail dialog, mixer toggle, render dialog', async () => {
    const page = await chrome.page(`${U}/packages/studio/index.html`);
    await page.eval(`new Promise(r => { const f = () => window.cueStudio?.player.duration && window.cueStudio.server ? r() : setTimeout(f, 100); f(); })`);
    const r = await page.eval(`(async () => {
      const $ = s => document.querySelector(s), wait = ms => new Promise(r => setTimeout(r, ms));
      const out = { disabled: [$('#thumb').disabled, $('#render').disabled], options: $('#examples').options.length, groups: $('#examples').querySelectorAll('optgroup').length };
      $('#mixer').click(); await wait(300);
      out.mixer = [$('#mixer').checked, window.cueStudio.player.hasAttribute('webaudio')];
      $('#mixer').click(); await wait(300);
      out.mixerOff = window.cueStudio.player.hasAttribute('webaudio');
      window.cueStudio.player.seek(3);
      $('#thumb').click();
      for (let i = 0; i < 100 && !$('#thumb-result img'); i++) await wait(100);
      const img = $('#thumb-result img');
      out.thumb = [$('#thumbdlg').open, $('#thumb-engine').value, !!img, +$('#thumb-at').value, !$('#thumb-save').hidden, img && (await fetch(img.src).then(r => r.blob())).type];
      const first = img.src;
      $('#thumb-engine').value = 'server'; $('#thumb-go').click();   // same frame again through the server
      for (let i = 0; i < 100 && !($('#thumb-result img') && $('#thumb-result img').src !== first); i++) await wait(100);
      out.serverThumb = [$('#thumb-engine option[value=server]').disabled, $('#thumb-result img')?.src !== first, (await fetch($('#thumb-result img').src).then(r => r.blob())).type];
      $('#thumbdlg').close();
      $('#editor').value = ${JSON.stringify(TINY)}; window.cueStudio.compile();
      $('#render').click(); await wait(300);
      out.dlg = [$('#renderdlg').open, +$('#render-fps').value, $('#render-engine').value, $('#render-engine option[value=server]').disabled];
      const run = async () => {
        $('#render-quality').value = 'draft'; $('#render-go').click();
        for (let i = 0; i < 400 && !$('#render-result video'); i++) await wait(100);
        const v = $('#render-result video'), info = $('#render-result .hint')?.textContent;
        const res = [!!v, !$('#render-save').hidden, $('#render-save').download, info, v?.src.split(':')[0], $('#render-result .err')?.textContent];
        $('#render-result').replaceChildren(); return res;
      };
      out.browserRender = await run();                       // default engine: this browser
      $('#render-engine').value = 'server'; $('#render-engine').dispatchEvent(new Event('change'));
      out.serverRender = await run();
      return out;
    })()`);
    assert.deepEqual(r.disabled, [false, false]);
    assert.ok(r.options >= 12 && r.groups >= 8, `${r.options} examples in ${r.groups} groups`);
    assert.deepEqual(r.mixer, [true, true]); assert.equal(r.mixerOff, false);
    assert.deepEqual(r.thumb, [true, 'browser', true, 3, true, 'image/png']);
    assert.deepEqual(r.serverThumb, [false, true, 'image/png']);
    assert.deepEqual(r.dlg, [true, 5, 'browser', false]);
    assert.deepEqual([r.browserRender[0], r.browserRender[1], r.browserRender[2], r.browserRender[4], r.browserRender[5]], [true, true, 't.mp4', 'blob', null], JSON.stringify(r.browserRender));
    // headless Chrome on Linux has no AAC encoder: the dialog then says so and renders silently, which is correct behaviour
    assert.match(r.browserRender[3], /^320×180 · 5 frames @ 5 fps · [\d.]+ MB · (with audio|no audio · 1 warning\(s\): this browser cannot encode the audio codec.*)$/);
    assert.deepEqual([r.serverRender[0], r.serverRender[2], r.serverRender[4]], [true, 't.mp4', 'http'], JSON.stringify(r.serverRender));
    assert.match(r.serverRender[3], /^320×180 · 5 frames @ 5 fps · [\d.]+ MB · with audio$/);
    await page.close();
  });

  await t.test('Studio without the server: thumbnails and browser render still work', async () => {
    const { serve } = await import('./chrome.mjs');
    const plain = await serve(ROOT);
    try {
      const page = await chrome.page(`${plain.url}/packages/studio/index.html`);
      await page.eval(`new Promise(r => { const f = () => window.cueStudio?.player.duration ? r() : setTimeout(f, 100); f(); })`);
      await new Promise(r => setTimeout(r, 400));
      assert.deepEqual(await page.eval(`[document.querySelector('#thumb').disabled, document.querySelector('#render').disabled, window.cueStudio.server]`), [false, false, null]);
      // thumbnails still work without a server: the browser paints them itself
      const thumb = await page.eval(`(async () => { const $ = s => document.querySelector(s), wait = ms => new Promise(r => setTimeout(r, ms));
        window.cueStudio.player.seek(3); $('#thumb').click();
        for (let i = 0; i < 100 && !$('#thumb-result img'); i++) await wait(100);
        const b = await fetch($('#thumb-result img').src).then(r => r.blob());
        return [b.type, b.size > 2000, $('#thumb-engine option[value=server]').disabled]; })()`);
      assert.deepEqual(thumb, ['image/png', true, true]);
      // and so does rendering, with this browser's encoder
      const r = await page.eval(`(async () => { const $ = s => document.querySelector(s), wait = ms => new Promise(r => setTimeout(r, ms));
        $('#editor').value = ${JSON.stringify(TINY)}; window.cueStudio.compile();
        $('#render').click(); await wait(300);
        const out = [$('#render-engine').value, $('#render-engine option[value=server]').disabled];
        $('#render-quality').value = 'draft'; $('#render-go').click();
        for (let i = 0; i < 400 && !$('#render-result video'); i++) await wait(100);
        return [...out, !!$('#render-result video'), $('#render-result video')?.src.split(':')[0]]; })()`);
      assert.deepEqual(r, ['browser', true, true, 'blob']);
      await page.close();
    } finally { plain.close(); }
  });
});
