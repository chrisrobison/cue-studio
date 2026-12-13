// Cue render: audio for the Node renderer. Decodes each audio/video file with ffmpeg to 48 kHz stereo float PCM and hands
// it to the shared core mixdown (packages/core/mixdown.js), the same mix the browser render uses.
import { spawn, spawnSync } from 'node:child_process';
import { mixdown as mix, audioSources, SAMPLE_RATE } from '../core/mixdown.js';

export { SAMPLE_RATE };
const bin = name => process.env[`${name.toUpperCase()}_BIN`] || name;

function channelsOf(path) {
  const r = spawnSync(bin('ffprobe'), ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', path], { encoding: 'utf8' });
  return r.status === 0 ? parseInt(r.stdout, 10) || 0 : 0;
}

/** Decode a media file to interleaved stereo float32 at 48 kHz, or null if it has no audio. Mono is duplicated to both sides. */
export function decode(path, ffmpeg = bin('ffmpeg')) {
  return new Promise((ok, no) => {
    const mono = channelsOf(path) === 1; // ffmpeg's own mono->stereo upmix is 3 dB quieter than the browser's; duplicate instead
    const p = spawn(ffmpeg, ['-v', 'error', '-i', path, '-vn', ...(mono ? ['-af', 'pan=stereo|c0=c0|c1=c0'] : ['-ac', '2']), '-f', 'f32le', '-acodec', 'pcm_f32le', '-ar', String(SAMPLE_RATE), '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    p.stdout.on('data', c => chunks.push(c)); p.stderr.on('data', () => {});
    p.on('error', no);
    p.on('close', code => {
      const buf = Buffer.concat(chunks);
      if (code !== 0 || !buf.length) return ok(null);
      const aligned = new Uint8Array(buf.length); aligned.set(buf); // own the memory: Buffer pool slices are not 4-byte aligned
      ok(new Float32Array(aligned.buffer, 0, Math.floor(buf.length / 4) & ~1));
    });
  });
}

/**
 * @param {object} timeline
 * @param {Map<string,string>|Object<string,string>} files  clip.source -> absolute path on disk
 * @returns {Promise<{samples: Float32Array, silent: string[], missing: string[]} | null>}
 */
export async function mixdown(timeline, files, { duration = timeline.composition.duration } = {}) {
  const lookup = s => files instanceof Map ? files.get(s) : files[s];
  const pcm = new Map(), missing = [], cache = new Map();
  for (const source of audioSources(timeline)) {
    const abs = lookup(source);
    if (!abs) { if (/^[a-z][a-z0-9+.-]*:/i.test(source)) missing.push(source); pcm.set(source, null); continue; }
    if (!cache.has(abs)) cache.set(abs, await decode(abs));
    pcm.set(source, cache.get(abs));
  }
  const r = mix(timeline, pcm, { duration });
  return r && { ...r, missing };
}
