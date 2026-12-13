// Cue Studio server (Node): serves the project (so Studio and the examples load over http) and a small local API that
// the Studio buttons use for things a browser cannot do: thumbnails and offline video renders (headless Chrome + ffmpeg).
//
//   GET  /api/capabilities            -> { thumb, render, chrome, ffmpeg }
//   POST /api/thumb   {source, base, at, format?, seed?}                  -> image/png | image/jpeg
//   POST /api/render  {source, base, format?, fps?, crf?, audio?, seed?}  -> application/x-ndjson progress stream:
//        {type:'progress', frame, frames} ... {type:'done', url, name, size, ...} | {type:'error', message}
//   GET  /api/files/NAME              -> a finished render (Range supported)
// `base` is the URL folder the script's media paths are relative to (e.g. /examples/); it must stay inside the served root.
// Bound to 127.0.0.1 by default: anything that can reach the port can render with the files under the root.
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep, extname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { serve, chromePath } from '../render/chrome.js';
import { renderStill, renderVideo, hasFfmpeg } from '../render/render.js';

const MAX_BODY = 4 * 1024 * 1024;
const FORMATS = { mp4: 'video/mp4', webm: 'video/webm' };
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
async function readJson(req) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > MAX_BODY) throw Object.assign(new Error('request too large'), { status: 413 }); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('invalid JSON'), { status: 400 }); }
}

export async function startStudio({ root = process.cwd(), port = 0, host = '127.0.0.1' } = {}) {
  const base = resolve(root);
  const outDir = await mkdtemp(join(tmpdir(), 'cue-studio-'));
  const files = new Map(); // name -> { path, type }
  let rendering = false;

  /** URL folder -> directory on disk, refusing anything outside the root. */
  const baseDir = b => {
    let p;
    try { p = decodeURIComponent(new URL(String(b ?? '/'), 'http://x').pathname); } catch { throw Object.assign(new Error('bad base'), { status: 400 }); }
    const dir = resolve(join(base, p));
    if (dir !== base && !dir.startsWith(base + sep)) throw Object.assign(new Error('base is outside the served folder'), { status: 400 });
    return dir;
  };
  const num = (v, name, lo, hi) => {
    if (v == null) return undefined;
    if (typeof v !== 'number' || !(v >= lo && v <= hi)) throw Object.assign(new Error(`${name} must be a number between ${lo} and ${hi}`), { status: 400 });
    return v;
  };
  const needSource = b => { if (typeof b.source !== 'string' || !b.source.trim()) throw Object.assign(new Error('source is required'), { status: 400 }); return b.source; };

  async function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/api/')) return false;
    try {
      if (req.method === 'GET' && url.pathname === '/api/capabilities') {
        const chrome = !!chromePath(), ffmpeg = hasFfmpeg();
        return json(res, 200, { thumb: chrome, render: chrome && ffmpeg, chrome, ffmpeg, busy: rendering }), true;
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/files/')) {
        const f = files.get(decodeURIComponent(url.pathname.slice('/api/files/'.length)));
        if (!f) return json(res, 404, { error: 'no such file' }), true;
        const st = await stat(f.path), m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
        if (m) {
          const a = m[1] ? +m[1] : 0, b = m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
          res.writeHead(206, { 'Content-Type': f.type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 });
          createReadStream(f.path, { start: a, end: b }).pipe(res);
        } else {
          res.writeHead(200, { 'Content-Type': f.type, 'Accept-Ranges': 'bytes', 'Content-Length': st.size });
          createReadStream(f.path).pipe(res);
        }
        return true;
      }
      if (req.method === 'POST' && url.pathname === '/api/thumb') {
        const b = await readJson(req), source = needSource(b), dir = baseDir(b.base);
        const format = b.format === 'jpeg' ? 'jpeg' : 'png', at = num(b.at ?? 0, 'at', 0, 1e6);
        const out = join(outDir, `thumb-${randomBytes(4).toString('hex')}.${format === 'jpeg' ? 'jpg' : 'png'}`);
        try {
          await renderStill({ source, baseDir: dir, output: out, at, format, seed: b.seed, allowMissing: true });
          res.writeHead(200, { 'Content-Type': format === 'jpeg' ? 'image/jpeg' : 'image/png', 'Cache-Control': 'no-store' });
          createReadStream(out).on('close', () => rm(out, { force: true })).pipe(res);
        } catch (e) { await rm(out, { force: true }); throw Object.assign(e, { status: e.status ?? 422 }); }
        return true;
      }
      if (req.method === 'POST' && url.pathname === '/api/render') {
        const b = await readJson(req), source = needSource(b), dir = baseDir(b.base);
        const format = b.format ?? 'mp4';
        if (!FORMATS[format]) throw Object.assign(new Error(`format must be one of ${Object.keys(FORMATS).join(', ')}`), { status: 400 });
        const fps = num(b.fps, 'fps', 1, 120), crf = num(b.crf, 'crf', 0, 51);
        if (rendering) return json(res, 409, { error: 'another render is already running' }), true;
        rendering = true;
        const name = `render-${randomBytes(4).toString('hex')}.${format}`, path = join(outDir, name);
        const ctl = new AbortController(); let finished = false;
        res.on('close', () => { if (!finished) ctl.abort(); }); // the client went away or pressed Cancel
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        const send = o => { if (!res.writableEnded) res.write(JSON.stringify(o) + '\n'); };
        try {
          let last = 0;
          const r = await renderVideo({
            source, baseDir: dir, output: path, fps, crf, audio: b.audio !== false, seed: b.seed, allowMissing: false, signal: ctl.signal,
            onProgress: ({ frame, frames, time }) => { const now = Date.now(); if (now - last > 150 || frame === frames) { last = now; send({ type: 'progress', frame, frames, time }); } },
          });
          files.set(name, { path, type: FORMATS[format] });
          send({ type: 'done', url: `/api/files/${name}`, name, size: (await stat(path)).size, frames: r.frames, fps: r.fps, duration: r.duration, width: r.width, height: r.height, audio: r.audio, warnings: r.warnings });
        } catch (e) {
          send({ type: 'error', message: e.name === 'AbortError' ? 'Render cancelled' : e.message });
        } finally { finished = true; rendering = false; res.end(); }
        return true;
      }
      return json(res, 404, { error: 'unknown endpoint' }), true;
    } catch (e) {
      if (!res.headersSent) json(res, e.status ?? 500, { error: e.message }); else res.end();
      return true;
    }
  }

  const server = await serve(base, { handler, host, port });
  return { ...server, root: base, async close() { server.close(); await rm(outDir, { recursive: true, force: true }); } };
}
