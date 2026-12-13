// Zero-dependency headless Chrome driver (DevTools protocol over Node's built-in WebSocket) + static server.
// Used by the offline renderer (`cue render`, `cue thumb`) and by the browser tests.
import { spawn } from 'node:child_process';
import { existsSync, createReadStream, statSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, extname, resolve, sep } from 'node:path';

const CANDIDATES = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
export const chromePath = () => CANDIDATES.find(p => existsSync(p));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.cue': 'text/plain', '.json': 'application/json',
  '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.webm': 'video/webm', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg' };

/**
 * Static file server with Range support (needed for video seeking).
 * `handler(req, res)` may claim a request first (return true) so callers can add API routes.
 */
export function serve(root, { handler, host = '127.0.0.1', port = 0 } = {}) {
  const base = resolve(root);
  const server = createServer(async (req, res) => {
    if (handler) { try { if (await handler(req, res)) return; } catch (e) { if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end(String(e?.message ?? e)); return; } }
    const path = resolve(join(base, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!path.startsWith(base + sep) && path !== base) { res.writeHead(403).end(); return; }
    let st; try { st = statSync(path); if (st.isDirectory()) st = statSync(join(path, 'index.html')); } catch { res.writeHead(404).end(); return; }
    const file = st.isDirectory?.() ? path : (statSync(path).isDirectory() ? join(path, 'index.html') : path);
    const type = TYPES[extname(file)] ?? 'application/octet-stream', m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
    if (m) {
      const start = m[1] ? +m[1] : 0, end = m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': st.size });
      createReadStream(file).pipe(res);
    }
  });
  return new Promise(ok => server.listen(port, host, () => ok({ url: `http://${host}:${server.address().port}`, port: server.address().port, close: () => { server.close(); server.closeAllConnections?.(); } })));
}

export async function launch() {
  const dir = await mkdtemp(join(tmpdir(), 'cue-chrome-'));
  const proc = spawn(chromePath(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((ok, no) => {
    let buf = ''; const t = setTimeout(() => no(new Error('chrome did not start')), 15000);
    proc.stderr.on('data', d => { buf += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) { clearTimeout(t); ok(m[1]); } });
    proc.on('exit', () => no(new Error('chrome exited')));
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0; const pending = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const { ok, no } = pending.get(m.id); pending.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); } };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const i = ++id; pending.set(i, { ok, no }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  return {
    /** Open url in a new tab; returns { eval(expr), close() }. eval awaits promises and returns JSON values. */
    async page(url) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      await send('Page.enable', {}, sessionId); await send('Runtime.enable', {}, sessionId);
      await send('Page.navigate', { url }, sessionId);
      const evaluate = async expr => {
        const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId);
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value;
      };
      return {
        eval: evaluate,
        /** Fix the viewport to exactly width x height CSS px at 1:1 device scale. */
        viewport: (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId),
        /** PNG (default) or JPEG screenshot of the viewport as a Buffer. */
        async screenshot({ format = 'png', quality = 92 } = {}) {
          const r = await send('Page.captureScreenshot', { format, ...(format === 'jpeg' ? { quality } : {}), captureBeyondViewport: false }, sessionId);
          return Buffer.from(r.data, 'base64');
        },
        close: () => send('Target.closeTarget', { targetId }),
      };
    },
    async close() { try { ws.close(); } catch {} proc.kill(); },
  };
}
