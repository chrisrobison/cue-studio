// Qew Web Runtime: Web Audio mixer for `audio` clips. Decodes each file once and plays it with
// AudioBufferSourceNodes on the audio clock: sample-accurate looping and in-points, smooth gain, stereo pan.
// The timeline clock stays authoritative (see QewPlayer); the mixer restarts a source if it drifts more than `tolerance`.
// Video soundtracks stay on their <video> elements. Depends on core's mediaPosition and the Web Audio API only.
import { mediaPosition } from '../core/evaluator.js';

export class WebAudioMixer {
  /**
   * @param {object} opts
   * @param {(src:string)=>string} opts.resolve  maps a clip's source to a fetchable URL
   * @param {number} [opts.tolerance=0.05]       seconds of drift before a source is restarted
   * @param {AudioContext} [opts.context]
   */
  constructor({ resolve, tolerance = 0.05, context } = {}) {
    const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!context && !Ctx) throw new Error('Web Audio is not available');
    this.ctx = context ?? new Ctx();
    this.resolve = resolve; this.tolerance = tolerance;
    this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
    this.buffers = new Map(); // url -> { state: 'loading'|'ready'|'failed', buffer, promise }
    this.voices = new Map();  // clip id -> playing voice
    this.onerror = null;
  }

  get running() { return this.ctx.state === 'running'; }
  resume() { return this.ctx.resume?.().catch(() => {}); }

  /** 'ready' | 'loading' | 'failed' for the clip's file, starting the download/decode if needed. */
  state(clip) {
    const url = this.resolve(clip.source);
    let b = this.buffers.get(url);
    if (!b) {
      b = { state: 'loading', buffer: null };
      b.promise = fetch(url)
        .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
        .then(data => this.ctx.decodeAudioData(data))
        .then(buf => { b.buffer = buf; b.state = 'ready'; }, err => { b.state = 'failed'; this.onerror?.(clip, err); });
      this.buffers.set(url, b);
    }
    return b.state;
  }
  /** Give up on files that are still loading (they fall back to <audio> elements). */
  failLoading() { for (const b of this.buffers.values()) if (b.state === 'loading') b.state = 'failed'; }

  _stop(voice) {
    try { voice.source.stop(); } catch { /* not started */ }
    voice.source.disconnect(); voice.gain.disconnect(); voice.pan?.disconnect();
  }
  stopAll() { for (const v of this.voices.values()) this._stop(v); this.voices.clear(); }

  /**
   * Bring the sounding voices in line with `layers` (the audio layers from evaluate()).
   * @param {object[]} layers  audio layers; each must be state(clip) === 'ready'
   * @param {{playing:boolean, volume:number, muted:boolean}} s
   */
  update(layers, { playing, volume, muted }) {
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(muted ? 0 : volume, t, 0.01);
    const alive = new Set();
    for (const layer of layers) {
      alive.add(layer.id);
      const b = this.buffers.get(this.resolve(layer.source));
      if (b?.state !== 'ready') continue;
      const buf = b.buffer, p = layer.props;
      const { position, finished } = mediaPosition(p, layer.localTime, buf.duration);
      let v = this.voices.get(layer.id);
      if (v && playing && !finished) { // drift check against where the voice actually is
        const at = this._voicePosition(v, t, buf.duration, p);
        let diff = Math.abs(at - position);
        if (p.loop) { const span = buf.duration - p.from; if (span > 0) diff = Math.min(diff, span - diff); }
        if (diff > this.tolerance) { this._stop(v); this.voices.delete(layer.id); v = null; }
      }
      if (!playing || finished) { if (v) { this._stop(v); this.voices.delete(layer.id); } continue; }
      if (!v) {
        const source = this.ctx.createBufferSource(); source.buffer = buf;
        source.playbackRate.value = p.rate;
        if (p.loop) { source.loop = true; source.loopStart = p.from; source.loopEnd = buf.duration; }
        const gain = this.ctx.createGain(); gain.gain.value = layer.volume;
        let pan = null;
        if (this.ctx.createStereoPanner) { pan = this.ctx.createStereoPanner(); pan.pan.value = p.pan; source.connect(pan).connect(gain); } else source.connect(gain);
        gain.connect(this.master);
        source.start(t, position);
        v = { source, gain, pan, startCtx: t, startPos: position };
        this.voices.set(layer.id, v);
      }
      v.gain.gain.setTargetAtTime(layer.volume, t, 0.01);
    }
    for (const [id, v] of this.voices) if (!alive.has(id)) { this._stop(v); this.voices.delete(id); }
  }

  _voicePosition(v, t, dur, p) {
    const raw = v.startPos + (t - v.startCtx) * p.rate;
    if (p.loop) { const span = dur - p.from; return span > 0 ? p.from + ((raw - p.from) % span) : raw; }
    return Math.min(raw, dur);
  }

  destroy() { this.stopAll(); this.master.disconnect(); if (this.ctx.state !== 'closed') this.ctx.close?.().catch(() => {}); }
}
