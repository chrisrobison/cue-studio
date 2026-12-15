// Studio's Library: the media shelf and text styles, drag-to-timeline, and the media listing the server provides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { chromePath, serve, launch } from './chrome.mjs';
import { scanMedia } from '../packages/studio/library-scan.js';
import { startStudio } from '../packages/studio/server.js';
import { kindOf } from '../packages/studio/media-kinds.js';

const ROOT = new URL('..', import.meta.url).pathname;
const SKIP = !chromePath() ? 'Chrome not found (set CHROME_BIN)' : false;

test('media kinds are recognised by extension', () => {
  assert.equal(kindOf('a/b.JPG'), 'image'); assert.equal(kindOf('x.mp4'), 'video'); assert.equal(kindOf('x.mp3'), 'audio');
  assert.equal(kindOf('notes.txt'), null); assert.equal(kindOf('x.qew'), null);
});

test('scanMedia lists media only, sorted, shallow-limited, without following symlinks or dot folders', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'qew-lib-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'media/deep/er/est/too'), { recursive: true }); await mkdir(join(dir, '.hidden')); await mkdir(join(dir, 'node_modules'));
  const outside = await mkdtemp(join(tmpdir(), 'qew-out-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, 'secret.jpg'), 'x'); await symlink(outside, join(dir, 'link')); await symlink(join(outside, 'secret.jpg'), join(dir, 'ln.jpg'));
  for (const f of ['b.png', 'a.mp4', 'notes.txt', 'media/c.mp3', 'media/deep/d.webm', 'media/deep/er/est/too/e.jpg', '.hidden/h.jpg', 'node_modules/n.jpg']) await writeFile(join(dir, f), 'data');
  const got = await scanMedia(dir);
  assert.deepEqual(got.map(f => f.path), ['a.mp4', 'b.png', 'media/c.mp3', 'media/deep/d.webm']);
  assert.deepEqual(got.map(f => f.kind), ['video', 'image', 'audio', 'video']);
  assert.equal(got[0].size, 4);
  assert.equal((await scanMedia(dir, { limit: 2 })).length, 2);
});

test('examples/library.json lists exactly the files in examples/media', async () => {
  const want = (await scanMedia(ROOT + 'examples/media', { depth: 1 })).map(f => ({ ...f, path: `media/${f.path}` }));
  assert.deepEqual(JSON.parse(readFileSync(ROOT + 'examples/library.json', 'utf8')).files, want, 'run: node examples/make-library.mjs');
});

test('server: GET /api/library lists a folder and stays inside the root', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'qew-libsrv-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'show/media'), { recursive: true });
  await writeFile(join(dir, 'show/media/a.jpg'), '12345'); await writeFile(join(dir, 'show/x.qew'), 'duration 1s');
  const s = await startStudio({ root: dir });
  t.after(() => s.close());
  const get = p => fetch(`${s.url}${p}`);
  const ok = await get('/api/library?base=/show/');
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).files, [{ path: 'media/a.jpg', kind: 'image', size: 5 }]);
  assert.deepEqual((await (await get('/api/library?base=/../')).json()).files.map(f => f.path), ['show/media/a.jpg'], 'dot segments are normalised, so this is the root');
  assert.equal((await get('/api/library?base=/..%252f..%252f')).status, 400, 'an encoded escape is refused');
  assert.equal((await (await get('/api/capabilities')).json()).library, true);
});

test('library panel', { skip: SKIP, timeout: 120_000 }, async t => {
  const server = await serve(ROOT), chrome = await launch();
  t.after(async () => { await chrome.close(); server.close(); });
  const page = await chrome.page(`${server.url}/packages/studio/index.html?example=first-qew.qew`);
  await page.viewport(1500, 1000);
  await page.eval(`new Promise(r => { const f = () => window.qewStudio?.player.duration && window.qewStudio.library.count ? r() : setTimeout(f, 100); f(); })`);
  await page.eval(`(() => {
    const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
    window.T = {
      $, $$,
      text: () => $('#editor').value,
      load(src) { $('#editor').value = src; window.qewStudio.history.reset(); window.qewStudio.editor.selected = null; window.qewStudio.compile(); },
      tile: id => $$('.ltile').find(t => t.dataset.id === id),
      // synthesize a drag of a library tile onto a track bar at a time (seconds)
      dropOn(id, track, sec, files) {
        const dt = new DataTransfer();
        if (files) for (const f of files) dt.items.add(f); else dt.setData('application/x-qew-asset', JSON.stringify({ id }));
        const bar = $('.bar[data-track=' + track + ']'), r = bar.getBoundingClientRect(), x = r.left + sec / window.qewStudio.timeline.composition.duration * r.width, y = r.top + r.height / 2;
        for (const type of ['dragover', 'drop']) bar.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y, shiftKey: true }));
      },
    };
  })()`);
  const text = () => page.eval('T.text()');

  await t.test('tabs switch between the source and the library', async () => {
    assert.equal(await page.eval(`T.$('#library').hidden`), true);
    await page.eval(`T.$('#tab-library').click()`);
    assert.equal(await page.eval(`T.$('#library').hidden`), false);
    assert.equal(await page.eval(`getComputedStyle(T.$('.edwrap')).display`), 'none');
    assert.equal(await page.eval(`T.$('#tab-library').getAttribute('aria-selected')`), 'true');
  });

  await t.test('lists the example folder media with kinds, and the text styles', async () => {
    const ids = await page.eval(`T.$$('.ltile').map(t => t.dataset.id)`);
    assert.ok(ids.includes('media:media/photo-1.jpg') && ids.includes('media:media/intro.mp4') && ids.includes('media:media/music.mp3'), ids.join());
    assert.ok(ids.includes('preset:lower-third') && ids.includes('preset:title'));
    assert.match(await page.eval(`T.tile('media:media/music.mp3').className`), /audio/);
    assert.match(await page.eval(`T.$('#libcount').textContent`), /\(\d+\)/);
  });

  await t.test('filter chips and search narrow the tiles', async () => {
    await page.eval(`T.$('.chip[data-f=audio]').click()`);
    assert.deepEqual(await page.eval(`T.$$('.ltile:not([hidden])').map(t => t.className.split(' ')[1]).filter((v, i, a) => a.indexOf(v) === i)`), ['audio']);
    await page.eval(`T.$('.chip[data-f=all]').click(); (() => { const s = T.$('.library input[type=search]'); s.value = 'photo-2'; s.dispatchEvent(new Event('input')); })()`);
    assert.deepEqual(await page.eval(`T.$$('.ltile:not([hidden])').map(t => t.dataset.id)`), ['media:media/photo-2.jpg']);
    await page.eval(`(() => { const s = T.$('.library input[type=search]'); s.value = ''; s.dispatchEvent(new Event('input')); })()`);
  });

  await t.test('dropping an image on a visual track writes a clip at that time, on that track', async () => {
    await page.eval(`T.load('show "d"\\nsize 320x180\\nduration 20s\\ntrack bg layer 0\\ntrack fx layer 3\\n\\nat 0s\\n  text "Hello" on track fx duration 2s\\nat 18s\\n  text "End" on track bg duration 1s\\n')`);
    await page.eval(`T.dropOn('media:media/photo-1.jpg', 'bg', 8)`);
    assert.match(await text(), /at (7\.9\d*|8)s\n  image "media\/photo-1.jpg" on track bg duration 4s/); // pointer pixels are whole numbers, so allow a pixel's worth of slop
    assert.ok(await page.eval(`window.qewStudio.timeline.clips.some(c => c.source === 'media/photo-1.jpg' && c.track === 'bg' && Math.abs(c.start - 8) < 0.1)`));
    assert.equal(await page.eval(`T.tile('media:media/photo-1.jpg').classList.contains('inuse')`), true, 'marked as used');
  });

  await t.test('an audio asset dropped on a visual track goes to an audio track, not the visual one', async () => {
    await page.eval(`T.load('show "d"\\nsize 320x180\\nduration 20s\\ntrack bg layer 0\\n\\nat 0s\\n  text "x" on track bg duration 2s\\n  audio "media/beep.mp3" on track music duration 1s\\n')`);
    await page.eval(`T.dropOn('media:media/music.mp3', 'bg', 5)`);
    const c = await page.eval(`JSON.stringify(window.qewStudio.timeline.clips.filter(c => c.source === 'media/music.mp3').map(c => [c.track, Math.round(c.start)]))`);
    assert.deepEqual(JSON.parse(c), [['music', 5]]);
  });

  await t.test('a text style becomes a styled text clip', async () => {
    await page.eval(`T.dropOn('preset:lower-third', 'bg', 3)`);
    assert.match(await text(), /text "Name Surname" on track bg duration 5s position 5% 80% size 56 weight bold outline "#000000" 4 fade in 300ms out 300ms/);
    assert.ok(await page.eval(`window.qewStudio.timeline.clips.some(c => c.text === 'Name Surname')`));
  });

  await t.test('double-click adds at the playhead; undo removes it', async () => {
    const before = await page.eval(`window.qewStudio.timeline.clips.length`);
    await page.eval(`window.qewStudio.player.seek(12)`);
    await page.eval(`T.tile('media:media/photo-2.jpg').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    assert.equal(await page.eval(`window.qewStudio.timeline.clips.length`), before + 1);
    await page.eval(`window.qewStudio.history.undo()`);
    assert.equal(await page.eval(`window.qewStudio.timeline.clips.length`), before);
  });

  await t.test('a foreign drag payload cannot write arbitrary text into the script', async () => {
    const was = await text();
    await page.eval(`(() => { const dt = new DataTransfer(); dt.setData('application/x-qew-asset', JSON.stringify({ id: 'x', kind: 'text', text: 'pwned', source: 'a"\\nat 0s' })); const bar = T.$('.bar'); bar.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); })()`);
    assert.equal(await text(), was);
  });

  await t.test('files dropped from the desktop are added to the library and placed on the timeline', async () => {
    await page.eval(`T.dropOn(null, 'bg', 1, [new File([new Uint8Array([137, 80, 78, 71])], 'mine.png', { type: 'image/png' })])`);
    await page.eval(`new Promise(r => setTimeout(r, 300))`);
    assert.match(await text(), /image "mine.png" on track bg/);
    assert.ok(await page.eval(`!!T.tile('media:mine.png')`));
  });
});
