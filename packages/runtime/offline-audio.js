// Cue Web Runtime: audio for browser-side renders. Fetches and decodes each audio/video file with the Web Audio API
// (resampled to 48 kHz stereo) and hands the PCM to the shared core mixdown, the same mix the Node renderer produces.
import { mixdown as mix, audioSources, SAMPLE_RATE } from '../core/mixdown.js';

/** Decode an encoded file's audio to interleaved stereo float32 at 48 kHz, or null if it has none. Mono is duplicated. */
export async function decodeAudio(url, { signal } = {}) {
  const res = await fetch(url, { signal });
  if (!res.ok) return null;
  const ctx = new OfflineAudioContext(2, 1, SAMPLE_RATE); // decodeAudioData resamples to the context's rate
  let buf;
  try { buf = await ctx.decodeAudioData(await res.arrayBuffer()); } catch { return null; } // no audio track, or an undecodable file
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  const out = new Float32Array(buf.length * 2);
  for (let i = 0; i < buf.length; i++) { out[2 * i] = L[i]; out[2 * i + 1] = R[i]; }
  return out;
}

/**
 * @param {object} timeline
 * @param {(source: string) => string} resolve  clip source -> URL (the player's `_url` logic: assets map, then base URL)
 * @param {{duration?: number, signal?: AbortSignal}} [o]
 */
export async function mixdown(timeline, resolve, { duration, signal } = {}) {
  const pcm = new Map(), cache = new Map();
  for (const source of audioSources(timeline)) {
    const url = resolve(source);
    if (!cache.has(url)) cache.set(url, await decodeAudio(url, { signal }));
    pcm.set(source, cache.get(url));
  }
  return mix(timeline, pcm, { duration });
}
