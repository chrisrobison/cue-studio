// Offline render: the audio mixdown (needs ffmpeg) and the full frame+audio render (needs Chrome and ffmpeg).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileTimeline } from '../packages/core/index.js';
import { mixdown, SAMPLE_RATE } from '../packages/render/audio.js';
import { renderVideo, renderStill, hasFfmpeg } from '../packages/render/render.js';
import { chromePath } from './chrome.mjs';

const FF = hasFfmpeg() ? false : 'ffmpeg not found';
const BOTH = FF || (chromePath() ? false : 'Chrome not found (set CHROME_BIN)');
const rms = (s, a, b) => { let x = 0, n = 0; for (let i = Math.floor(a * SAMPLE_RATE) * 2; i < Math.floor(b * SAMPLE_RATE) * 2; i++, n++) x += s[i] ** 2; return Math.sqrt(x / n); };
const peak = (s, a, b) => { let m = 0; for (let i = Math.floor(a * SAMPLE_RATE) * 2; i < Math.floor(b * SAMPLE_RATE) * 2; i += 2) m = Math.max(m, Math.abs(s[i])); return m; };

async function tone(dir, name, expr, secs) { // lavfi can't mix two stereo channels freely; a mono sine is enough
  const f = join(dir, name);
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `${expr}:duration=${secs}:sample_rate=48000`, '-af', 'volume=7.9,pan=stereo|c0=c0|c1=c0', f]);
  assert.equal(r.status, 0, String(r.stderr));
  return f;
}

test('mixdown: volume, fade, in-point and loop come from the evaluator', { skip: FF }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qew-mix-'));
  const sine = await tone(dir, 'a.wav', 'sine=frequency=440', 2);
  const tl = compileTimeline('duration 6s\nat 1s\n  audio "a.wav" on track m volume 0.5 loop duration 4s fade out 2s');
  const { samples } = await mixdown(tl, { 'a.wav': sine });
  assert.equal(samples.length, 6 * SAMPLE_RATE * 2);
  assert.ok(rms(samples, 0, 1) === 0, 'silent before the clip');
  const full = peak(samples, 1.1, 2.0);
  assert.ok(full > 0.45 && full <= 0.5001, `peak ${full}`);                 // volume 0.5, source peak ~1
  assert.ok(Math.abs(peak(samples, 3.9, 4.0) / full - 0.5) < 0.1, 'halfway through the fade out');   // gain at 4s = 0.5 (fade 3..5)
  assert.ok(peak(samples, 2.5, 2.9) > 0.45, 'the 2s file loops to fill 4s');   // 2s file, loops from 3s on
  assert.ok(rms(samples, 5.05, 6) === 0, 'silent after the clip');
});
test('mixdown: pan attenuates the far channel; rate changes the pitch', { skip: FF }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qew-mix-'));
  const sine = await tone(dir, 'a.wav', 'sine=frequency=440', 2);
  const { samples } = await mixdown(compileTimeline('duration 2s\nat 0s\n  audio "a.wav" pan 1'), { 'a.wav': sine });
  let l = 0, r = 0; for (let i = 0; i < samples.length; i += 2) { l = Math.max(l, Math.abs(samples[i])); r = Math.max(r, Math.abs(samples[i + 1])); }
  assert.ok(l < 0.01 && r > 0.9, `L ${l} R ${r}`);
  // rate 2 halves the audible length: the 2s file is over after 1s
  const fast = (await mixdown(compileTimeline('duration 2s\nat 0s\n  audio "a.wav" rate 2'), { 'a.wav': sine })).samples;
  assert.ok(rms(fast, 0, 0.9) > 0.3 && rms(fast, 1.1, 2) === 0);
});
test('mixdown: files without audio are reported, nothing audible returns null', { skip: FF }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qew-mix-'));
  await writeFile(join(dir, 'bad.mp3'), 'not audio');
  assert.equal(await mixdown(compileTimeline('duration 2s\nat 0s\n  audio "bad.mp3"'), { 'bad.mp3': join(dir, 'bad.mp3') }), null);
  assert.equal(await mixdown(compileTimeline('duration 2s\nat 0s\n  text "x"'), {}), null);
});

test('render: video with a mixed soundtrack, and a still frame', { skip: BOTH, timeout: 120_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qew-render-'));
  const examples = new URL('../examples/', import.meta.url).pathname;
  await writeFile(join(examples, '.render-test.qew'), 'show "r"\nsize 320x180\nfps 10\nduration 2s\nat 0s\n  video "media/intro.mp4" duration 2s\n  audio "media/music.mp3" volume 0.5\nat 0.5s\n  text "HI" size 40');
  try {
    const out = join(dir, 'o.mp4'), frames = [];
    const r = await renderVideo({ input: join(examples, '.render-test.qew'), output: out, onProgress: p => frames.push(p.frame) });
    assert.deepEqual([r.frames, r.width, r.height, r.audio], [20, 320, 180, true]);
    assert.equal(frames.at(-1), 20);
    const probe = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', out]).stdout).streams;
    const v = probe.find(s => s.codec_type === 'video'), a = probe.find(s => s.codec_type === 'audio');
    assert.deepEqual([v.codec_name, v.width, v.height, v.r_frame_rate], ['h264', 320, 180, '10/1']);
    assert.equal(a.codec_name, 'aac');
    assert.ok(Math.abs(parseFloat(v.duration) - 2) < 0.15, `video ${v.duration}s`);
    const still = join(dir, 's.png');
    const s = await renderStill({ input: join(examples, '.render-test.qew'), output: still, at: 1 });
    assert.deepEqual([s.width, s.height], [320, 180]);
    assert.ok((await stat(still)).size > 1000);
    assert.equal((await readPng(still)).slice(0, 4).toString('hex'), '89504e47');
    await assert.rejects(renderVideo({ input: join(examples, '.render-test.qew'), output: join(dir, 'x.avi') }), /unsupported output/);
    await assert.rejects(renderStill({ input: join(examples, '.render-test.qew'), output: still, at: 5 }), /outside the composition/);
  } finally { (await import('node:fs/promises')).rm(join(examples, '.render-test.qew'), { force: true }); }
});
const readPng = async f => (await import('node:fs/promises')).readFile(f);
