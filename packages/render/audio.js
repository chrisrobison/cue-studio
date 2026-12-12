// Cue render: offline audio mixdown (Node). Decodes each audio/video file with ffmpeg and mixes the whole
// timeline into one stereo float buffer using the core evaluator's levels, so the sound matches the web player:
// in-points, rate, loops, fades, crossfades (linear or equal-power), automation and pan.
import { spawn } from 'node:child_process';
import { clipLevels, mediaPosition } from '../core/evaluator.js';
import { clamp } from '../core/time.js';

export const SAMPLE_RATE = 48000;
const BLOCK = 480; // gain is evaluated every 10 ms and interpolated between

/** Decode a media file to interleaved stereo float32 at 48 kHz, or null if it has no audio. */
export function decode(path, ffmpeg = process.env.FFMPEG_BIN || 'ffmpeg') {
  return new Promise((ok, no) => {
    const p = spawn(ffmpeg, ['-v', 'error', '-i', path, '-vn', '-f', 'f32le', '-acodec', 'pcm_f32le', '-ac', '2', '-ar', String(SAMPLE_RATE), '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = []; let err = '';
    p.stdout.on('data', c => chunks.push(c)); p.stderr.on('data', c => { err += c; });
    p.on('error', no);
    p.on('close', code => {
      const buf = Buffer.concat(chunks);
      if (code !== 0 || !buf.length) return ok(null);
      ok(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4) & ~1));
    });
  });
}

/**
 * @param {object} timeline
 * @param {Map<string,string>|Object<string,string>} files  clip.source -> absolute path on disk
 * @returns {Promise<{samples: Float32Array, silent: string[], missing: string[]} | null>} null if nothing audible
 */
export async function mixdown(timeline, files, { duration = timeline.composition.duration } = {}) {
  const lookup = s => files instanceof Map ? files.get(s) : files[s];
  const N = Math.ceil(duration * SAMPLE_RATE), out = new Float32Array(N * 2);
  const cache = new Map(), silent = [], missing = [];
  let any = false;
  for (const clip of timeline.clips) {
    if (clip.type !== 'audio' && clip.type !== 'video') continue;
    const abs = lookup(clip.source);
    if (!abs) { if (/^[a-z][a-z0-9+.-]*:/i.test(clip.source)) missing.push(clip.source); continue; }
    if (!cache.has(abs)) cache.set(abs, await decode(abs));
    const data = cache.get(abs);
    if (!data) { if (clip.type === 'audio') silent.push(clip.source); continue; }
    any = true;
    const frames = data.length / 2, mediaDur = frames / SAMPLE_RATE, p = clip.props;
    const s0 = Math.max(0, Math.floor(clip.start * SAMPLE_RATE)), s1 = Math.min(N, Math.ceil(Math.min(clip.end, duration) * SAMPLE_RATE));
    const pan = p.pan ?? 0, gl = pan > 0 ? Math.cos(pan * Math.PI / 2) : 1, gr = pan < 0 ? Math.cos(-pan * Math.PI / 2) : 1;
    const gainAt = i => clipLevels(clip, clamp(i / SAMPLE_RATE, clip.start, clip.end - 1e-9)).volume;
    for (let b = s0; b < s1; b += BLOCK) {
      const e = Math.min(b + BLOCK, s1), g0 = gainAt(b), g1 = gainAt(e);
      if (g0 === 0 && g1 === 0) continue;
      for (let i = b; i < e; i++) {
        const { position, finished } = mediaPosition(p, i / SAMPLE_RATE - clip.start, mediaDur);
        if (finished) break;
        const f = position * SAMPLE_RATE, i0 = Math.floor(f), fr = f - i0;
        let i1 = i0 + 1;
        if (i1 >= frames) i1 = p.loop ? Math.floor(p.from * SAMPLE_RATE) : i0; // wrap to the loop start
        const g = g0 + (g1 - g0) * ((i - b) / (e - b));
        const l = data[2 * i0] + (data[2 * i1] - data[2 * i0]) * fr, r = data[2 * i0 + 1] + (data[2 * i1 + 1] - data[2 * i0 + 1]) * fr;
        out[2 * i] += l * g * gl; out[2 * i + 1] += r * g * gr;
      }
    }
  }
  if (!any) return null;
  for (let i = 0; i < out.length; i++) out[i] = clamp(out[i], -1, 1);
  return { samples: out, silent, missing };
}
