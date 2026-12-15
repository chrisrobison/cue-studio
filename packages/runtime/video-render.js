// Qew Web Runtime: render a timeline to a video file entirely in the browser (no server, no ffmpeg).
// Frames come from the canvas painter (painter.js), are encoded with WebCodecs, and are written by the small WebM/MP4
// muxers in mux/. The soundtrack is mixed offline (core/mixdown.js, same mix as the Node renderer) and encoded as Opus/AAC.
// Everything is deterministic and not tied to playback speed: a render can be faster or slower than real time.
import { createFrameSource } from './painter.js';
import { resolveMediaUrl } from './player.js';
import { mixdown } from './offline-audio.js';
import { WebmMuxer } from './mux/webm.js';
import { Mp4Muxer } from './mux/mp4.js';

const AUDIO = { webm: { codec: 'opus' }, mp4: { codec: 'mp4a.40.2' } };
const SR = 48000;

/** H.264 level that fits the frame size and rate. */
const avcCodec = (w, h, fps) => { const mbps = Math.ceil(w / 16) * Math.ceil(h / 16) * fps; return mbps <= 245760 ? 'avc1.64002A' : mbps <= 589824 ? 'avc1.640032' : 'avc1.640033'; };

/**
 * Which formats this browser can write: { webm: {video, audio} , mp4: {...} } with the chosen codec strings, or null for
 * formats it cannot. Checks WebCodecs `isConfigSupported` for the given frame size and rate.
 */
export async function videoSupport({ width = 1280, height = 720, fps = 30 } = {}) {
  const out = { webm: null, mp4: null };
  if (typeof VideoEncoder === 'undefined') return out;
  const w = width + (width & 1), h = height + (height & 1), ok = async (Enc, cfg) => { try { return (await Enc.isConfigSupported(cfg)).supported; } catch { return false; } };
  const audioOk = async codec => typeof AudioEncoder !== 'undefined' && ok(AudioEncoder, { codec, sampleRate: SR, numberOfChannels: 2, bitrate: 128000 });
  for (const codec of ['vp09.00.41.08', 'vp8']) {
    if (await ok(VideoEncoder, { codec, width: w, height: h, framerate: fps, bitrate: 4e6 })) { out.webm = { video: codec, audio: await audioOk('opus') ? 'opus' : null }; break; }
  }
  const avc = avcCodec(w, h, fps);
  if (await ok(VideoEncoder, { codec: avc, width: w, height: h, framerate: fps, bitrate: 4e6, avc: { format: 'avc' } })) out.mp4 = { video: avc, audio: await audioOk('mp4a.40.2') ? 'mp4a.40.2' : null };
  return out;
}

const dequeued = enc => new Promise(r => { const f = () => { enc.removeEventListener('dequeue', f); r(); }; enc.addEventListener('dequeue', f); });

/**
 * @param {object} timeline
 * @param {object} [o]
 * @param {'webm'|'mp4'} [o.format='webm']
 * @param {number} [o.fps]       default: the timeline's fps
 * @param {number} [o.bitrate]   video bits per second (default: about 0.07 bits per pixel per frame, 1-25 Mbit/s)
 * @param {boolean} [o.audio=true]
 * @param {number} [o.keyInterval=2]  seconds between key frames
 * @param {string} [o.baseUrl]  base for media paths; {assets} maps file names to URLs (e.g. blob: URLs)
 * @param {(p:{phase:'audio'|'video'|'finish', frame:number, frames:number, time:number})=>void} [o.onProgress]
 * @param {AbortSignal} [o.signal]
 * @returns {Promise<{blob: Blob, format: string, frames: number, fps: number, duration: number, width: number, height: number, audio: boolean, warnings: string[]}>}
 */
export async function renderVideo(timeline, { format = 'webm', fps, bitrate, audio = true, keyInterval = 2, baseUrl, assets, onProgress, signal, document: doc = globalThis.document } = {}) {
  const comp = timeline.composition, rate = fps ?? comp.fps, end = Math.min(comp.duration, comp.stopAt ?? Infinity);
  const frames = Math.max(1, Math.round(end * rate)), warnings = [];
  const W = comp.width + (comp.width & 1), H = comp.height + (comp.height & 1); // 4:2:0 needs even sizes
  const support = (await videoSupport({ width: W, height: H, fps: rate }))[format];
  if (!support) throw new Error(`this browser cannot encode ${format === 'mp4' ? 'H.264 MP4' : 'WebM'} video${typeof VideoEncoder === 'undefined' ? ' (WebCodecs is not available)' : ''}`);
  const aborted = () => { if (signal?.aborted) throw Object.assign(new Error('render cancelled'), { name: 'AbortError' }); };

  // 1. soundtrack
  let mix = null, audioCodec = null;
  if (audio) {
    aborted(); onProgress?.({ phase: 'audio', frame: 0, frames, time: 0 });
    mix = await mixdown(timeline, src => resolveMediaUrl(src, { assets, baseUrl, baseURI: doc.baseURI }), { duration: end, signal });
    for (const s of mix?.silent ?? []) warnings.push(`no audio could be decoded from ${s}`);
    if (mix && !support.audio) { warnings.push('this browser cannot encode the audio codec for this format; rendering without sound'); mix = null; }
    if (mix) audioCodec = support.audio;
  }

  // 2. encoders and muxer, wired up once the first chunk tells us the codec's decoder configuration
  const errors = []; let muxer = null, opusHead = null, asc = null, avcC = null, preSkip = 312;
  const mk = () => format === 'mp4'
    ? new Mp4Muxer({ width: W, height: H, avcC, audio: mix ? { sampleRate: SR, channels: 2, asc } : null })
    : new WebmMuxer({ width: W, height: H, codec: support.video === 'vp8' ? 'V_VP8' : 'V_VP9', audio: mix ? { sampleRate: SR, channels: 2, opusHead, preSkip } : null });
  const videoChunks = [], audioChunks = [];
  const take = (chunk, meta, list, cfg) => {
    const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
    list.push({ data, ts: chunk.timestamp, dur: chunk.duration ?? 0, key: chunk.type === 'key' });
    if (meta?.decoderConfig?.description && !cfg.done) { cfg.done = true; cfg.set(new Uint8Array(meta.decoderConfig.description.buffer ?? meta.decoderConfig.description)); }
  };
  const vcfg = { done: false, set: d => { avcC = d; } }, acfg = { done: false, set: d => { if (format === 'mp4') asc = d; else opusHead = d; } };
  const videoEnc = new VideoEncoder({ output: (c, m) => take(c, m, videoChunks, vcfg), error: e => errors.push(e) });
  const pixels = W * H * rate;
  videoEnc.configure({ codec: support.video, width: W, height: H, framerate: rate, bitrate: Math.round(bitrate ?? Math.min(25e6, Math.max(1e6, pixels * 0.07))), latencyMode: 'quality',
    ...(format === 'mp4' ? { avc: { format: 'avc' } } : {}) });
  let audioEnc = null;
  if (mix) {
    audioEnc = new AudioEncoder({ output: (c, m) => take(c, m, audioChunks, acfg), error: e => errors.push(e) });
    audioEnc.configure({ codec: audioCodec, sampleRate: SR, numberOfChannels: 2, bitrate: 160000, ...(format === 'mp4' ? { aac: { format: 'aac' } } : {}) });
  }
  const check = () => { if (errors.length) throw errors[0]; };

  const src = createFrameSource(timeline, { baseUrl, assets, document: doc });
  let pad = null; // odd-sized compositions are drawn onto an even-sized canvas
  if (W !== comp.width || H !== comp.height) { pad = doc.createElement('canvas'); pad.width = W; pad.height = H; }
  try {
    // 3. audio: encode the whole mix in 100 ms blocks
    if (mix) {
      const N = mix.samples.length / 2, BLOCK = 4800;
      for (let i = 0; i < N; i += BLOCK) {
        aborted(); check();
        const n = Math.min(BLOCK, N - i), planar = new Float32Array(n * 2);
        for (let k = 0; k < n; k++) { planar[k] = mix.samples[2 * (i + k)]; planar[n + k] = mix.samples[2 * (i + k) + 1]; }
        const ad = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i / SR * 1e6), data: planar });
        audioEnc.encode(ad); ad.close();
        while (audioEnc.encodeQueueSize > 20) await dequeued(audioEnc);
      }
      await audioEnc.flush(); check();
    }
    // 4. video: paint, encode, repeat
    const keyEvery = Math.max(1, Math.round(keyInterval * rate));
    for (let i = 0; i < frames; i++) {
      aborted(); check();
      const t = i / rate;
      let canvas = await src.frame(t);
      if (pad) { const c = pad.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.drawImage(canvas, 0, 0); canvas = pad; }
      const vf = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / rate), duration: Math.round(1e6 / rate) });
      videoEnc.encode(vf, { keyFrame: i % keyEvery === 0 }); vf.close();
      while (videoEnc.encodeQueueSize > 6) await dequeued(videoEnc);
      onProgress?.({ phase: 'video', frame: i + 1, frames, time: t });
    }
    await videoEnc.flush(); check();
  } finally { src.destroy(); if (videoEnc.state !== 'closed') videoEnc.close(); if (audioEnc && audioEnc.state !== 'closed') audioEnc.close(); }

  // 5. mux
  onProgress?.({ phase: 'finish', frame: frames, frames, time: end });
  if (opusHead && opusHead.length >= 12) preSkip = new DataView(opusHead.buffer, opusHead.byteOffset, opusHead.byteLength).getUint16(10, true);
  muxer = mk();
  for (const c of videoChunks) muxer.addVideo(c.data, c.ts, c.dur, c.key);
  for (const c of audioChunks) muxer.addAudio(c.data, c.ts, c.dur);
  const file = muxer.finalize();
  return { blob: new Blob([file], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' }), format, frames, fps: rate, duration: end, width: W, height: H, audio: !!mix, warnings };
}
