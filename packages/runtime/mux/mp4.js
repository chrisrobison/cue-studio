// Qew Web Runtime: a minimal MP4 muxer (ISO BMFF, "faststart": moov before mdat). Zero dependencies, plain Uint8Array in and
// out. One H.264 video track and an optional AAC track, fed with the encoded chunks WebCodecs produces.
//
//   const m = new Mp4Muxer({ width, height, avcC, audio: { sampleRate: 48000, channels: 2, asc } });
//   m.addVideo(bytes, timestampUs, durationUs, isKey); m.addAudio(bytes, timestampUs, durationUs);
//   const file = m.finalize();   // Uint8Array
// `avcC` is the AVCDecoderConfigurationRecord (WebCodecs gives it as decoderConfig.description with `avc: { format: 'avc' }`),
// `asc` the AAC AudioSpecificConfig (decoderConfig.description). Frame reordering (B-frames) is not supported.

const te = new TextEncoder();
const concat = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const u8 = (...v) => Uint8Array.from(v);
const u16 = n => u8(n >> 8 & 255, n & 255);
const u32 = n => u8(n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255);
const zeros = n => new Uint8Array(n);
const box = (type, ...parts) => { const body = concat(parts); return concat([u32(8 + body.length), te.encode(type), body]); };
const full = (type, version, flags, ...parts) => box(type, u8(version, flags >> 16 & 255, flags >> 8 & 255, flags & 255), ...parts);
const MATRIX = concat([0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].map(u32));
const VT = 90000; // video timescale

export class Mp4Muxer {
  /** @param {{width:number,height:number,avcC:Uint8Array,audio?:{sampleRate:number,channels:number,asc:Uint8Array}}} o */
  constructor({ width, height, avcC, audio = null }) {
    if (!avcC?.length) throw new Error('Mp4Muxer needs the avcC decoder configuration');
    Object.assign(this, { width, height, avcC: new Uint8Array(avcC), audio });
    this.samples = []; // { track, ts (us), dur (us), key, data }
  }
  addVideo(data, timestampUs, durationUs, key) { this.samples.push({ track: 1, ts: timestampUs, dur: durationUs, key, data: new Uint8Array(data) }); }
  addAudio(data, timestampUs, durationUs) {
    if (!this.audio) throw new Error('muxer was created without an audio track');
    this.samples.push({ track: 2, ts: timestampUs, dur: durationUs, key: true, data: new Uint8Array(data) });
  }

  finalize() {
    const all = this.samples.slice().sort((a, b) => a.ts - b.ts || a.track - b.track); // interleave by time: decode order for both tracks
    const video = all.filter(s => s.track === 1), audio = all.filter(s => s.track === 2);
    if (!video.length) throw new Error('no video frames were written');
    for (let i = 1; i < video.length; i++) if (video[i].ts < video[i - 1].ts) throw new Error('video frames arrived out of order (encoder B-frames are not supported)');

    const ftyp = box('ftyp', te.encode('isom'), u32(512), te.encode('isom'), te.encode('iso2'), te.encode('avc1'), te.encode('mp41'));
    const build = base => { // base = file offset of the first byte of mdat's payload; offsets are filled in per sample
      let off = base; const offsets = new Map();
      for (const s of all) { offsets.set(s, off); off += s.data.length; }
      const moov = this._moov(video, audio, offsets);
      return { moov, total: off };
    };
    const probe = build(0).moov.length;                       // moov's size does not depend on the offsets' values (fixed-width stco)
    const mdatHeader = 8, payloadStart = ftyp.length + probe + mdatHeader;
    const { moov, total } = build(payloadStart);
    if (total >= 2 ** 32) throw new Error('the file would be larger than 4 GB; use WebM or a shorter render');
    return concat([ftyp, moov, u32(total - payloadStart + mdatHeader), te.encode('mdat'), ...all.map(s => s.data)]);
  }

  _moov(video, audio, offsets) {
    const endUs = Math.max(...this.samples.map(s => s.ts + s.dur));
    const tracks = [this._trak(1, video, offsets, endUs)];
    if (audio.length) tracks.push(this._trak(2, audio, offsets, endUs));
    const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(Math.round(endUs / 1000)), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(tracks.length + 1));
    return box('moov', mvhd, ...tracks);
  }

  _trak(id, samples, offsets, endUs) {
    const isVideo = id === 1, scale = isVideo ? VT : this.audio.sampleRate, ticks = us => Math.round(us * scale / 1e6);
    // decode timestamps -> per-sample durations without drift: differences of rounded cumulative times, last sample uses its own duration
    const dts = samples.map(s => ticks(s.ts)), deltas = samples.map((s, i) => i + 1 < samples.length ? dts[i + 1] - dts[i] : Math.max(1, ticks(s.ts + s.dur) - dts[i]));
    const runs = []; for (const d of deltas) { const r = runs.at(-1); if (r && r[1] === d) r[0]++; else runs.push([1, d]); }
    const stts = full('stts', 0, 0, u32(runs.length), ...runs.map(([n, d]) => concat([u32(n), u32(d)])));
    const stsz = full('stsz', 0, 0, u32(0), u32(samples.length), ...samples.map(s => u32(s.data.length)));
    const stsc = full('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1)); // one sample per chunk (the file is interleaved sample by sample)
    const stco = full('stco', 0, 0, u32(samples.length), ...samples.map(s => u32(offsets.get(s))));
    const syncs = samples.flatMap((s, i) => s.key ? [i + 1] : []);
    const stss = isVideo && syncs.length < samples.length ? full('stss', 0, 0, u32(syncs.length), ...syncs.map(u32)) : null;
    const entry = isVideo
      ? box('avc1', zeros(6), u16(1), zeros(16), u16(this.width), u16(this.height), u32(0x00480000), u32(0x00480000), u32(0), u16(1), zeros(32), u16(0x18), u16(0xFFFF), box('avcC', this.avcC))
      : box('mp4a', zeros(6), u16(1), zeros(8), u16(this.audio.channels), u16(16), u16(0), u16(0), u32(this.audio.sampleRate * 65536 >>> 0), this._esds());
    const stbl = box('stbl', full('stsd', 0, 0, u32(1), entry), stts, ...(stss ? [stss] : []), stsc, stsz, stco);
    const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
    const minf = box('minf', isVideo ? full('vmhd', 0, 1, zeros(8)) : full('smhd', 0, 0, zeros(4)), dinf, stbl);
    const mdurTicks = ticks(endUs), moovTicks = Math.round(endUs / 1000);
    const mdhd = full('mdhd', 0, 0, u32(0), u32(0), u32(scale), u32(mdurTicks), u16(0x55C4), u16(0)); // language 'und'
    const hdlr = full('hdlr', 0, 0, u32(0), te.encode(isVideo ? 'vide' : 'soun'), zeros(12), te.encode(isVideo ? 'VideoHandler\0' : 'SoundHandler\0'));
    const tkhd = full('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(moovTicks), zeros(8), u16(0), u16(0), u16(isVideo ? 0 : 0x0100), u16(0), MATRIX,
      u32(isVideo ? this.width * 65536 >>> 0 : 0), u32(isVideo ? this.height * 65536 >>> 0 : 0));
    return box('trak', tkhd, box('mdia', mdhd, hdlr, minf));
  }

  _esds() {
    const asc = this.audio.asc, len = n => u8(0x80, 0x80, 0x80, n); // 4-byte expandable length
    const dsi = concat([u8(0x05), len(asc.length), asc]);
    const dcd = concat([u8(0x04), len(13 + dsi.length), u8(0x40, 0x15), zeros(3), u32(0), u32(0), dsi]);
    const slc = concat([u8(0x06), len(1), u8(0x02)]);
    const es = concat([u8(0x03), len(3 + dcd.length + slc.length), u16(2), u8(0), dcd, slc]);
    return full('esds', 0, 0, es);
  }
}
