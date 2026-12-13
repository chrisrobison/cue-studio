// The shared mixdown (core/mixdown.js): pure maths on PCM, plus Node-vs-browser agreement on a real file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, symlink, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileTimeline, mixdown, audioSources, SAMPLE_RATE } from '../packages/core/index.js';
import { mixdown as nodeMix } from '../packages/render/audio.js';
import { hasFfmpeg } from '../packages/render/render.js';
import { chromePath, serve, launch } from './chrome.mjs';

const stereo = (secs, l, r = l) => { const a = new Float32Array(secs * SAMPLE_RATE * 2); for (let i = 0; i < a.length; i += 2) { a[i] = l; a[i + 1] = r; } return a; };
const at = (s, sec, ch = 0) => s.samples[Math.floor(sec * SAMPLE_RATE) * 2 + ch];
const tl = src => compileTimeline(`duration 6s\n${src}`);

test('mixdown: volume, fade-out, pan, loop and in-point on synthetic PCM', () => {
  const m = mixdown(tl('at 1s\n  audio "a.wav" volume 0.5 loop duration 4s fade out 2s'), { 'a.wav': stereo(1, 0.8) });
  assert.equal(m.samples.length, 6 * SAMPLE_RATE * 2);
  assert.equal(at(m, 0.5), 0);                                   // before the clip
  assert.ok(Math.abs(at(m, 2) - 0.4) < 1e-6);                    // 0.8 * volume 0.5
  assert.ok(Math.abs(at(m, 4) - 0.2) < 1e-3);                    // halfway down the 2 s fade (3..5 s)
  assert.ok(Math.abs(at(m, 2.5) - 0.4) < 1e-6 && Math.abs(at(m, 3.2) - 0.4 * 0.9) < 1e-2); // loops past the 1 s file
  assert.equal(at(m, 5.5), 0);                                   // after the clip
  const pan = mixdown(tl('at 0s\n  audio "a.wav" pan 1'), { 'a.wav': stereo(1, 0.5, 0.5) });
  assert.ok(Math.abs(at(pan, 0.5, 0)) < 1e-6 && Math.abs(at(pan, 0.5, 1) - 0.5) < 1e-6);
  const from = mixdown(tl('at 0s\n  audio "a.wav" from 1s'), { 'a.wav': (() => { const a = stereo(2, 0.1); a.fill(0.9, SAMPLE_RATE * 2); return a; })() });
  assert.ok(Math.abs(at(from, 0.2) - 0.9) < 1e-6, 'starts one second into the file');
});
test('mixdown: sums clips, clamps, reports silent audio files, returns null when nothing is audible', () => {
  const loud = mixdown(tl('at 0s\n  audio "a.wav" on track a\n  audio "a.wav" on track b'), { 'a.wav': stereo(1, 0.8) });
  assert.equal(at(loud, 0.5), 1);                                // 0.8 + 0.8 clamped
  const gone = mixdown(tl('at 0s\n  audio "a.wav" on track a\n  audio "b.wav" on track b'), { 'a.wav': stereo(1, 0.2), 'b.wav': null });
  assert.deepEqual(gone.silent, ['b.wav']);
  assert.equal(mixdown(tl('at 0s\n  audio "a.wav"'), new Map([['a.wav', null]])), null);
  assert.equal(mixdown(tl('at 0s\n  text "x"'), {}), null);
  assert.deepEqual(audioSources(tl('at 0s\n  video "v.mp4"\n  audio "a.mp3" on track m\n  audio "a.mp3" on track n\n  text "x"')), ['v.mp4', 'a.mp3']);
});
test('mixdown: equal-power crossfade keeps constant power through the overlap', () => {
  const m = mixdown(tl('at 0s\n  audio "a.wav" loop duration 6s curve equal-power on track m\nat 2s\n  audio "a.wav" loop on track m crossfade 2s curve equal-power'), { 'a.wav': stereo(1, 0.5) });
  // two identical 0.5 sources at the middle of the fade: amplitude = 0.5 * (sin 45° + cos 45°)
  assert.ok(Math.abs(at(m, 3) - 0.5 * (Math.SQRT1_2 + Math.SQRT1_2)) < 1e-3, `mid-fade amplitude ${at(m, 3)}`);
});

const SKIP = !hasFfmpeg() ? 'ffmpeg not found' : !chromePath() ? 'Chrome not found (set CHROME_BIN)' : false;
test('Node (ffmpeg) and browser (decodeAudioData) produce the same mix from the same file', { skip: SKIP, timeout: 60_000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cue-mixparity-'));
  await symlink(new URL('../packages', import.meta.url).pathname, join(dir, 'packages'));
  const wav = join(dir, 'tone.wav'), mono = join(dir, 'mono.wav');
  const run = a => assert.equal(spawnSync('ffmpeg', ['-y', '-v', 'error', ...a]).status, 0);
  run(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=3:sample_rate=44100', '-f', 'lavfi', '-i', 'sine=frequency=550:duration=3:sample_rate=44100', '-filter_complex', '[0][1]amerge=inputs=2,volume=4', wav]); // stereo, 44.1 kHz: needs resampling
  run(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2:sample_rate=22050', '-af', 'volume=4', mono]);                                                                                              // mono, 22.05 kHz
  const src = 'duration 4s\nat 0s\n  audio "tone.wav" volume 0.6 from 0.25s fade out 1s on track a\n  audio "mono.wav" pan -0.5 loop duration 3s on track b';
  const timeline = compileTimeline(src);
  const node = await nodeMix(timeline, { 'tone.wav': wav, 'mono.wav': mono });
  const server = await serve(dir), chrome = await launch();
  t.after(async () => { await chrome.close(); server.close(); await rm(dir, { recursive: true, force: true }); });
  const page = await chrome.page(`${server.url}/packages/studio/index.html`);
  const b64 = await page.eval(`(async () => {
    const { compileTimeline } = await import('/packages/core/index.js');
    const { mixdown } = await import('/packages/runtime/offline-audio.js');
    const r = await mixdown(compileTimeline(${JSON.stringify(src)}), s => new URL(s, location.origin + '/').href);
    const b = new Uint8Array(r.samples.buffer); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s);
  })()`);
  const buf = Buffer.from(b64, 'base64'), browser = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  assert.equal(browser.length, node.samples.length);
  let max = 0, rms = 0, ref = 0;
  for (let i = 0; i < browser.length; i++) { const d = Math.abs(browser[i] - node.samples[i]); max = Math.max(max, d); rms += d * d; ref += node.samples[i] ** 2; }
  assert.ok(ref > 1, 'the mix is not silent');
  assert.ok(Math.sqrt(rms / ref) < 0.01, `relative error ${Math.sqrt(rms / ref)} (max ${max})`); // two different resamplers: allow 1%
  await page.close();
});
