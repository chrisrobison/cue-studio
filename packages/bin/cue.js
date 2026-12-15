#!/usr/bin/env node
// cue: command line for the Cue DSL.
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { seconds } from '../core/index.js';
import { compileFile } from '../loader/node.js';
import { buildPresentation } from '../export/build.js';
import { renderVideo, renderStill } from '../render/render.js';

const USAGE = `Usage:
  cue build FILE.cue [-o OUT] [--embed-assets | --assets-dir] [options]
  cue compile FILE.cue            print the compiled timeline as JSON
  cue render FILE.cue -o OUT.mp4 [--fps N] [--crf N] [--no-audio]   offline video render (Chrome + ffmpeg)
  cue thumb FILE.cue [-t 5s] [-o frame.png]                          one frame as PNG/JPEG
  cue studio [--port N] [--root DIR] [--open]   serve Cue Studio with render/thumbnail buttons enabled

build output:
  -o out.html                 HTML + media copied to out_assets/
  -o out.html --embed-assets  one self-contained HTML file (media as data URLs)
  -o dist/ [--assets-dir]     dist/index.html + dist/assets/
options:
  --runtime-url URL           reference a hosted cue-player.js instead of inlining the runtime
  --allow-missing             warn instead of failing on missing media files
  --controls=false  --autoplay  --loop  --muted    default attributes of the player
  --autohide                  hide the controls until playback starts and while idle (needs controls)
  --webaudio                  play audio clips through the Web Audio mixer
  --seed S                    pool-selection seed
  --param NAME=VALUE          set a composition param (repeatable; numbers and true/false are typed, JSON allowed)
studio options:
  --port N  --root DIR  --open   port (default 8080), folder to serve (default: this project), open a browser
render/thumb options:
  -o OUT                      render: .mp4 .mov .m4v .webm (default FILE.mp4); thumb: .png .jpg (default FILE.png)
  --fps N  --crf N            frame rate (default: the script's fps) and encoder quality (lower = better)
  --no-audio                  render without a soundtrack
  -t TIME                     thumb: time in seconds or a Cue time such as 1.5s or 2 bars (default 0)`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    o: { type: 'string', short: 'o' }, 'embed-assets': { type: 'boolean' }, 'assets-dir': { type: 'boolean' }, 'runtime-url': { type: 'string' },
    'allow-missing': { type: 'boolean' }, controls: { type: 'string' }, autohide: { type: 'boolean' }, autoplay: { type: 'boolean' }, loop: { type: 'boolean' }, muted: { type: 'boolean' }, webaudio: { type: 'boolean' },
    seed: { type: 'string' }, param: { type: 'string', multiple: true }, fps: { type: 'string' }, crf: { type: 'string' }, 'no-audio': { type: 'boolean' }, t: { type: 'string', short: 't' }, port: { type: 'string' }, root: { type: 'string' }, open: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  },
});
const [cmd, input] = positionals;
const params = Object.fromEntries((values.param ?? []).map(kv => {
  const i = kv.indexOf('=');
  if (i < 1) throw new Error(`--param expects NAME=VALUE, got '${kv}'`);
  const raw = kv.slice(i + 1);
  let v = raw; try { v = JSON.parse(raw); } catch { /* a bare word is a string */ }
  return [kv.slice(0, i), v];
}));
try {
  if (cmd === 'studio' && !values.help) {
    const { startStudio } = await import('../studio/server.js');
    const port = values.port == null ? 8080 : Number(values.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--port must be 0-65535');
    const s = await startStudio({ root: values.root ?? fileURLToPath(new URL('../..', import.meta.url)), port });
    const url = `${s.url}/packages/studio/`;
    console.log(`Cue Studio: ${url}\n  serving ${s.root}\n  render and thumbnail buttons use Chrome + ffmpeg on this machine. Ctrl-C to stop.`);
    if (values.open) {
      const { spawn } = await import('node:child_process');
      const [bin, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', url]] : ['xdg-open', [url]];
      spawn(bin, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    }
    process.on('SIGINT', async () => { await s.close(); process.exit(0); });
    await new Promise(() => {}); // run until interrupted
  }
  if (values.help || !cmd || !input) { console.log(USAGE); process.exit(values.help ? 0 : 2); }
  if (cmd === 'compile') {
    console.log(JSON.stringify((await compileFile(input, { seed: values.seed, params })).timeline, null, 2));
  } else if (cmd === 'build') {
    const r = await buildPresentation({
      input, output: values.o, embed: values['embed-assets'], assetsDir: values['assets-dir'], runtimeUrl: values['runtime-url'],
      allowMissing: values['allow-missing'], seed: values.seed, params, controls: values.controls !== 'false', autohide: values.autohide, autoplay: values.autoplay, loop: values.loop, muted: values.muted, webAudio: values.webaudio,
    });
    for (const w of r.warnings) console.warn(`warning: line ${w.line}: ${w.message}`);
    for (const m of r.missing) console.warn(`warning: missing ${m.source} (line ${m.lines.join(', ')})`);
    console.log(`Built ${r.mode} presentation (${(r.html.length / 1024).toFixed(0)} KB HTML)`);
    for (const f of r.files) console.log(`  ${f}`);
  } else if (cmd === 'render') {
    const out = values.o ?? input.replace(/\.cue$/i, '') + '.mp4';
    const num = (v, name) => { if (v == null) return undefined; const n = Number(v); if (!(n > 0)) throw new Error(`${name} must be a positive number`); return n; };
    let last = 0;
    const r = await renderVideo({
      input, output: out, fps: num(values.fps, '--fps'), crf: num(values.crf, '--crf'), audio: !values['no-audio'], seed: values.seed, params, allowMissing: values['allow-missing'],
      onProgress: ({ frame, frames }) => { const now = Date.now(); if (process.stderr.isTTY && (now - last > 200 || frame === frames)) { last = now; process.stderr.write(`\rrendering frame ${frame}/${frames}`); } },
    });
    if (process.stderr.isTTY) process.stderr.write('\n');
    for (const w of r.warnings) console.warn(`warning: ${w}`);
    console.log(`Rendered ${r.output}\n  ${r.width}x${r.height} @ ${r.fps} fps, ${r.frames} frames (${r.duration}s), ${r.audio ? 'with audio' : 'no audio'}`);
  } else if (cmd === 'thumb') {
    const { parse } = await import('../core/index.js');
    const at = values.t == null ? 0 : (/^\d+(?:\.\d+)?$/.test(values.t) ? Number(values.t) : seconds(values.t, parse(await readFile(input, 'utf8')).bpm));
    const out = values.o ?? input.replace(/\.cue$/i, '') + '.png';
    const r = await renderStill({ input, output: out, at, seed: values.seed, params, allowMissing: values['allow-missing'] });
    console.log(`Wrote ${r.output} (${r.width}x${r.height} at ${r.time}s)`);
  } else { console.error(`Unknown command '${cmd}'\n${USAGE}`); process.exit(2); }
} catch (e) {
  console.error(`cue: ${e.message}`);
  process.exit(1);
}
