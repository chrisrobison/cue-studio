// Studio server hardening: Host/Origin/Content-Type checks, media paths confined to the root, Range handling, render cleanup.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, symlink, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startStudio } from '../packages/studio/server.js';
import { resolveFromDisk } from '../packages/export/assets.js';
import { parseRange, serve } from '../packages/render/chrome.js';
import { hasFfmpeg } from '../packages/render/render.js';
import { chromePath } from './chrome.mjs';
import { compileTimeline } from '../packages/core/index.js';

const raw = (url, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => {
  const u = new URL(url), req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers }, res => {
    const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  });
  req.on('error', no); if (body) req.write(body); req.end();
});
const TINY = 'show "t"\nsize 320x180\nfps 5\nduration 1s\nat 0s\n  image "media/logo.png" on track a fit contain\n  text "Hi" size 40 duration 1s';
const ROOT = new URL('..', import.meta.url).pathname;

test('parseRange: suffix, open-ended, past-the-end and malformed ranges', () => {
  assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=-500', 1000), { start: 500, end: 999 }, 'a suffix range is the LAST 500 bytes');
  assert.deepEqual(parseRange('bytes=-5000', 1000), { start: 0, end: 999 }, 'a suffix longer than the file is the whole file');
  assert.deepEqual(parseRange('bytes=900-', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange('bytes=900-5000', 1000), { start: 900, end: 999 }, 'end is clamped');
  assert.deepEqual(parseRange('bytes=1000-', 1000), { unsatisfiable: true });
  assert.deepEqual(parseRange('bytes=5000-6000', 1000), { unsatisfiable: true });
  assert.deepEqual(parseRange('bytes=-0', 1000), { unsatisfiable: true });
  assert.deepEqual(parseRange('bytes=0-0', 0), { unsatisfiable: true }, 'nothing to range over in an empty file');
  for (const bad of [undefined, '', 'bytes=', 'bytes=-', 'items=0-5', 'bytes=0-5,10-20', 'bytes=9-3', 'bytes=a-b']) assert.equal(parseRange(bad, 1000), null, String(bad));
});

test('static server: suffix ranges, 416, and a bad URL does not crash it', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cue-range-'));
  await writeFile(join(dir, 'f.bin'), Buffer.from('0123456789'));
  const s = await serve(dir);
  t.after(async () => { s.close(); await rm(dir, { recursive: true, force: true }); });
  const get = r => raw(`${s.url}/f.bin`, { headers: r ? { Range: r } : {} });
  let r = await get('bytes=-4'); assert.equal(r.status, 206); assert.equal(r.body.toString(), '6789'); assert.equal(r.headers['content-range'], 'bytes 6-9/10');
  r = await get('bytes=2-4'); assert.equal(r.body.toString(), '234');
  r = await get('bytes=10-'); assert.equal(r.status, 416); assert.equal(r.headers['content-range'], 'bytes */10');
  r = await get('bytes=50-60'); assert.equal(r.status, 416);
  r = await get(); assert.equal(r.status, 200); assert.equal(r.body.length, 10);
  assert.equal((await raw(`${s.url}/%E0%A4%A`)).status, 400, 'malformed percent-escape');
  assert.equal((await get()).status, 200, 'still serving afterwards');
});

test('resolveFromDisk: with a root, media outside it (even via ../ or a symlink) is refused', async t => {
  const top = await mkdtemp(join(tmpdir(), 'cue-root-')), root = join(top, 'site'), out = join(top, 'outside');
  await mkdir(join(root, 'examples'), { recursive: true }); await mkdir(out);
  await writeFile(join(root, 'examples', 'ok.png'), 'x'); await writeFile(join(out, 'secret.png'), 'x');
  await symlink(out, join(root, 'examples', 'link'));
  t.after(() => rm(top, { recursive: true, force: true }));
  const tl = compileTimeline('size 100x100\nduration 5s\nat 0s\n  image "ok.png" on track a\n  image "../../outside/secret.png" on track b\n  image "link/secret.png" on track c\n  image "..%2f..%2foutside/secret.png" on track d');
  const base = join(root, 'examples');
  const confined = await resolveFromDisk(tl, base, { root });
  assert.deepEqual(confined.found.map(f => f.source), ['ok.png']);
  assert.ok(confined.missing.slice(0, 2).every(m => m.reason === 'outside the served folder'), 'the ../ path and the symlink are both refused');
  const open = await resolveFromDisk(tl, base);      // no root: the CLI keeps working on the user's own files
  assert.ok(open.found.some(f => f.source === '../../outside/secret.png'));
});

test('studio server refuses foreign Host, cross-origin and non-JSON requests', async t => {
  const server = await startStudio({ root: ROOT });
  t.after(() => server.close());
  const U = server.url, port = server.port, body = JSON.stringify({ source: TINY, base: '/examples/' });
  const json = { 'Content-Type': 'application/json' };

  assert.equal((await raw(`${U}/api/capabilities`)).status, 200, 'the normal request works');
  assert.equal((await raw(`${U}/api/capabilities`, { headers: { Host: `localhost:${port}` } })).status, 200, 'localhost is accepted');
  const rebind = await raw(`${U}/api/capabilities`, { headers: { Host: `evil.example:${port}` } });
  assert.equal(rebind.status, 403, 'DNS rebinding: a foreign Host header is refused');
  assert.equal((await raw(`${U}/packages/studio/index.html`, { headers: { Host: `evil.example:${port}` } })).status, 403, 'static files too');
  assert.equal((await raw(`${U}/api/capabilities`, { headers: { Host: `localhost:${port + 1}` } })).status, 403, 'right name, wrong port');

  const cross = await raw(`${U}/api/thumb`, { method: 'POST', headers: { ...json, Origin: 'https://evil.example' }, body });
  assert.equal(cross.status, 403, 'a cross-origin page cannot start a thumbnail');
  assert.equal((await raw(`${U}/api/thumb`, { method: 'POST', headers: { ...json, Origin: 'null' }, body })).status, 403);
  assert.equal((await raw(`${U}/api/thumb`, { method: 'POST', headers: { ...json, 'Sec-Fetch-Site': 'cross-site' }, body })).status, 403);
  assert.equal((await raw(`${U}/api/capabilities`, { headers: { 'Sec-Fetch-Site': 'same-site' } })).status, 403);

  for (const ct of ['text/plain', 'application/x-www-form-urlencoded', undefined]) {
    const r = await raw(`${U}/api/thumb`, { method: 'POST', headers: ct ? { 'Content-Type': ct } : {}, body });
    assert.equal(r.status, 415, `Content-Type ${ct}`);
  }
  const ok = await raw(`${U}/api/thumb`, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', Origin: U }, body: JSON.stringify({ source: 'at 0s\n  wobble', base: '/examples/' }) });
  assert.equal(ok.status, 422, 'same-origin JSON with a charset parameter reaches the handler');
  assert.equal((await raw(`${U}/api/thumb`, { method: 'POST', headers: json, body: JSON.stringify({ source: TINY, base: '/%2e%2e%2f' }) })).status, 400, 'base outside the root');
});

const SKIP = !chromePath() ? 'Chrome not found' : !hasFfmpeg() ? 'ffmpeg not found' : false;
test('studio server: a ../ media path is not read; finished renders are capped', { skip: SKIP, timeout: 120_000 }, async t => {
  const top = await mkdtemp(join(tmpdir(), 'cue-studio-root-')), root = join(top, 'site');
  await mkdir(join(root, 'examples'), { recursive: true });
  await writeFile(join(top, 'secret.png'), 'not really a png');
  await writeFile(join(root, 'examples', 'logo.png'), await (await import('node:fs/promises')).readFile(join(ROOT, 'examples/media/logo.png')));
  const server = await startStudio({ root });
  t.after(async () => { await server.close(); await rm(top, { recursive: true, force: true }); });
  const post = b => raw(`${server.url}/api/render`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base: '/examples/', fps: 5, crf: 35, audio: false, ...b }) });
  const lines = r => r.body.toString().trim().split('\n').map(l => JSON.parse(l));
  const evil = lines(await post({ source: 'size 64x64\nfps 5\nduration 1s\nat 0s\n  image "../../secret.png" on track a' })).at(-1);
  assert.equal(evil.type, 'error'); assert.match(evil.message, /outside the served folder/);

  const good = 'size 64x64\nfps 5\nduration 1s\nat 0s\n  image "logo.png" on track a fit contain';
  const urls = [];
  for (let i = 0; i < 5; i++) { const d = lines(await post({ source: good })).at(-1); assert.equal(d.type, 'done', JSON.stringify(d)); urls.push(d.url); }
  assert.equal((await raw(server.url + urls[0])).status, 404, 'the oldest render is gone');
  assert.equal((await raw(server.url + urls[1])).status, 404);
  assert.equal((await raw(server.url + urls[4])).status, 200, 'the newest is still downloadable');
  const done = lines(await post({ source: good })).at(-1);
  const size = (await raw(server.url + done.url)).body.length;
  assert.equal((await raw(server.url + done.url, { headers: { Range: `bytes=${size}-` } })).status, 416);
  assert.equal((await raw(server.url + done.url, { headers: { Range: 'bytes=-8' } })).body.length, 8);
});

test('WebM muxer drops empty audio packets (players reject them)', async () => {
  const { WebmMuxer } = await import('../packages/runtime/mux/webm.js');
  const m = new WebmMuxer({ width: 16, height: 16, audio: { sampleRate: 48000, channels: 2 } });
  m.addVideo(new Uint8Array([1, 2, 3]), 0, 33000, true);
  m.addAudio(new Uint8Array([0xfc, 1, 2]), 0, 20000);
  m.addAudio(new Uint8Array(0), 20000, 20000);
  m.addAudio(undefined, 40000, 20000);
  assert.equal(m.blocks.filter(b => b.track === 2).length, 1);
  assert.ok(m.finalize().byteLength > 0);
});
