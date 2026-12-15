// Qew Web Runtime: a minimal WebM (Matroska) muxer. Zero dependencies, plain Uint8Array in and out, so it runs in the
// browser (fed by WebCodecs) and in Node (tests). One video track (VP8/VP9/AV1) and an optional Opus track; everything is
// buffered and written once at the end, with a SeekHead and Cues so players can seek.
//
//   const m = new WebmMuxer({ width, height, codec: 'V_VP9', audio: { sampleRate: 48000, channels: 2, opusHead } });
//   m.addVideo(bytes, timestampUs, durationUs, isKey); m.addAudio(bytes, timestampUs);
//   const file = m.finalize();   // Uint8Array

const te = new TextEncoder();
const concat = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const uintBytes = (n, len) => { // big-endian, minimal length unless `len` is given
  if (!len) { len = 1; while (n >= 2 ** (8 * len)) len++; }
  const b = new Uint8Array(len); for (let i = len - 1; i >= 0; i--) { b[i] = n % 256; n = Math.floor(n / 256); } return b;
};
const vint = n => { // EBML variable-length size
  let len = 1; while (len < 8 && n >= 2 ** (7 * len) - 1) len++;
  const b = uintBytes(n, len); b[0] |= 1 << (8 - len); return b;
};
const el = (id, payload) => concat([Uint8Array.from(id), vint(payload.length), payload]);
const uint = (id, n, len) => el(id, uintBytes(n, len));
const f64 = (id, x) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, x); return el(id, b); };
const str = (id, s) => el(id, te.encode(s));

const ID = {
  EBML: [0x1A, 0x45, 0xDF, 0xA3], Segment: [0x18, 0x53, 0x80, 0x67], SeekHead: [0x11, 0x4D, 0x9B, 0x74], Seek: [0x4D, 0xBB],
  Info: [0x15, 0x49, 0xA9, 0x66], Tracks: [0x16, 0x54, 0xAE, 0x6B], Cluster: [0x1F, 0x43, 0xB6, 0x75], Cues: [0x1C, 0x53, 0xBB, 0x6B],
};

export class WebmMuxer {
  /** @param {{width:number,height:number,codec?:string,audio?:{sampleRate:number,channels:number,opusHead?:Uint8Array,preSkip?:number}}} o */
  constructor({ width, height, codec = 'V_VP9', audio = null }) {
    Object.assign(this, { width, height, codec, audio });
    this.blocks = []; // { track, ts (ms), key, data }
    this.sawKey = false;
  }
  addVideo(data, timestampUs, durationUs = 0, key = true) {
    this.blocks.push({ track: 1, ts: Math.round(timestampUs / 1000), key, data: new Uint8Array(data), end: Math.round((timestampUs + durationUs) / 1000) });
  }
  addAudio(data, timestampUs, durationUs = 0) {
    if (!this.audio) throw new Error('muxer was created without an audio track');
    if (!data?.byteLength) return;   // an empty packet is not a valid Opus frame (some encoders emit one at the end); players reject the file
    this.blocks.push({ track: 2, ts: Math.round(timestampUs / 1000), key: true, data: new Uint8Array(data), end: Math.round((timestampUs + durationUs) / 1000) });
  }

  finalize() {
    const blocks = this.blocks.slice().sort((a, b) => a.ts - b.ts || a.track - b.track);
    if (!blocks.some(b => b.track === 1)) throw new Error('no video frames were written');
    const duration = Math.max(...blocks.map(b => b.end || b.ts));

    // clusters: a new one at every video keyframe (after at least 1 s) or when the 16-bit relative time would overflow
    const clusters = []; let cur = null, lastKeyTs = -Infinity;
    for (const b of blocks) {
      if (!cur || (b.track === 1 && b.key && b.ts - cur.ts >= 1000) || b.ts - cur.ts > 20000) { cur = { ts: b.ts, blocks: [], cue: b.track === 1 && b.key }; clusters.push(cur); }
      cur.blocks.push(b);
    }
    const clusterBytes = clusters.map(c => {
      const parts = [uint([0xE7], c.ts)];
      for (const b of c.blocks) {
        const rel = b.ts - c.ts, head = new Uint8Array([0x80 | b.track, (rel >> 8) & 255, rel & 255, b.key ? 0x80 : 0]);
        parts.push(el([0xA3], concat([head, b.data])));
      }
      return el(ID.Cluster, concat(parts));
    });

    const ebml = el(ID.EBML, concat([uint([0x42, 0x86], 1), uint([0x42, 0xF7], 1), uint([0x42, 0xF2], 4), uint([0x42, 0xF3], 8), str([0x42, 0x82], 'webm'), uint([0x42, 0x87], 4), uint([0x42, 0x85], 2)]));
    const info = el(ID.Info, concat([uint([0x2A, 0xD7, 0xB1], 1000000), f64([0x44, 0x89], duration), str([0x4D, 0x80], 'qew'), str([0x57, 0x41], 'qew')]));
    const tracks = [el([0xAE], concat([uint([0xD7], 1), uint([0x73, 0xC5], 1), uint([0x83], 1), uint([0x9C], 0), str([0x86], this.codec),
      el([0xE0], concat([uint([0xB0], this.width), uint([0xBA], this.height)]))]))];
    if (this.audio) {
      const a = this.audio, preSkip = a.preSkip ?? 312;
      const head = a.opusHead ?? (() => { const h = new Uint8Array(19); h.set(te.encode('OpusHead')); h[8] = 1; h[9] = a.channels; new DataView(h.buffer).setUint16(10, preSkip, true); new DataView(h.buffer).setUint32(12, a.sampleRate, true); return h; })();
      tracks.push(el([0xAE], concat([uint([0xD7], 2), uint([0x73, 0xC5], 2), uint([0x83], 2), uint([0x9C], 0), str([0x86], 'A_OPUS'), el([0x63, 0xA2], head),
        uint([0x56, 0xAA], Math.round(preSkip / 48000 * 1e9)), uint([0x56, 0xBB], 80000000),
        el([0xE1], concat([f64([0xB5], a.sampleRate), uint([0x9F], a.channels), uint([0x62, 0x64], 32)]))])));
    }
    const tracksEl = el(ID.Tracks, concat(tracks));

    // SeekHead has a fixed size (4-byte positions), so positions can be computed before it is written
    const seek = (id, pos) => el(ID.Seek, concat([el([0x53, 0xAB], Uint8Array.from(id)), uint([0x53, 0xAC], pos, 4)]));
    const seekLen = el(ID.SeekHead, concat([seek(ID.Info, 0), seek(ID.Tracks, 0), seek(ID.Cues, 0)])).length;
    const infoPos = seekLen, tracksPos = infoPos + info.length, clustersPos = tracksPos + tracksEl.length;
    let pos = clustersPos; const cues = [];
    clusters.forEach((c, i) => { if (c.cue) cues.push(el([0xBB], concat([uint([0xB3], c.ts), el([0xB7], concat([uint([0xF7], 1), uint([0xF1], pos)]))]))); pos += clusterBytes[i].length; });
    const cuesEl = el(ID.Cues, concat(cues));
    const seekHead = el(ID.SeekHead, concat([seek(ID.Info, infoPos), seek(ID.Tracks, tracksPos), seek(ID.Cues, pos)]));
    return concat([ebml, el(ID.Segment, concat([seekHead, info, tracksEl, ...clusterBytes, cuesEl]))]);
  }
}
