// Cue Core: offline audio mixdown. Pure computation on decoded PCM: no DOM, no I/O, no decoding.
// Mixes every audio clip (and every video's soundtrack) of a timeline into one 48 kHz stereo buffer using the
// evaluator's levels, so a rendered soundtrack matches what the player does: in-points, rate, loops, fades,
// crossfades (linear or equal-power), fade automation and pan. Node (ffmpeg decode) and the browser
// (decodeAudioData) both feed it, so the two render paths produce the same mix.
import { clipLevels, mediaPosition } from './evaluator.js';
import { clamp } from './time.js';

export const SAMPLE_RATE = 48000;
const BLOCK = 480; // gain is evaluated every 10 ms and interpolated between

/** Unique sources of the clips that can carry sound (audio clips and videos), in timeline order. */
export function audioSources(timeline) {
  return [...new Set(timeline.clips.filter(c => c.type === 'audio' || c.type === 'video').map(c => c.source))];
}

/**
 * @param {object} timeline
 * @param {Map<string, Float32Array|null>|Object} pcm  source -> interleaved stereo float32 at 48 kHz, or null if the
 *        file has no decodable audio (a video without sound, or an unreadable file)
 * @param {{duration?: number, sampleRate?: number}} [o]
 * @returns {{samples: Float32Array, silent: string[]} | null}  `silent` lists audio clips whose file gave no sound;
 *          null when nothing audible was mixed
 */
export function mixdown(timeline, pcm, { duration = timeline.composition.duration } = {}) {
  const lookup = s => pcm instanceof Map ? pcm.get(s) : pcm[s];
  const N = Math.ceil(duration * SAMPLE_RATE), out = new Float32Array(N * 2), silent = [];
  let any = false;
  for (const clip of timeline.clips) {
    if (clip.type !== 'audio' && clip.type !== 'video') continue;
    const data = lookup(clip.source);
    if (!data) { if (clip.type === 'audio' && !silent.includes(clip.source)) silent.push(clip.source); continue; }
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
  return { samples: out, silent };
}
