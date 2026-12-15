// Qew Playground: sharing and hand-off helpers. Pure functions (no DOM), so they are unit-tested in Node.
//
// A composition travels in a URL *fragment* (`#qew=...`), which a static host never sees and no backend is needed:
//   qew=z.<base64url of deflate-raw(utf-8 source)>   (browsers with CompressionStream)
//   qew=u.<base64url of utf-8 source>                (fallback)
// Decoded source is untrusted text: it is only ever handed to the Qew parser or shown with textContent.
export const MAX_FRAGMENT = 7000;      // longest encoded payload we put in a link (about 12 KB of typical Qew source)
export const MAX_SOURCE = 256 * 1024;  // refuse to decode anything bigger than this (also guards against decompression bombs)

const toB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64 = s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };

async function pipe(bytes, stream, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { reader.cancel(); throw new Error('Shared source is too large'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size); let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** Source text -> compact URL-safe string. */
export async function encodeSource(text) {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'function') {
    try { return 'z.' + toB64(await pipe(raw, new CompressionStream('deflate-raw'))); } catch { /* fall through */ }
  }
  return 'u.' + toB64(raw);
}

/** Inverse of encodeSource. Throws on malformed or oversized input. */
export async function decodeSource(enc) {
  const m = /^([zu])\.([\w-]*)$/.exec(String(enc ?? ''));
  if (!m) throw new Error('Not a Qew share link');
  if (m[2].length > MAX_SOURCE * 2) throw new Error('Shared source is too large');
  let bytes = fromB64(m[2]);
  if (m[1] === 'z') {
    if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot open compressed share links');
    bytes = await pipe(bytes, new DecompressionStream('deflate-raw'), MAX_SOURCE);
  }
  if (bytes.length > MAX_SOURCE) throw new Error('Shared source is too large');
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/** Build a fragment string (without '#'): `qew=...&base=...&pg=...`. */
export function buildFragment({ enc, base, pg, t }) {
  const p = new URLSearchParams();
  if (pg) p.set('pg', pg);
  p.set('qew', enc);
  if (base) p.set('base', base);
  if (t) p.set('t', String(t));
  return p.toString();
}

/** Read a location.hash. Returns { enc, base, pg, t } with null for anything absent. */
export function parseFragment(hash) {
  const p = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
  const t = parseFloat(p.get('t'));
  return { enc: p.get('qew') ?? p.get('cue'), base: p.get('base'), pg: p.get('pg'), t: Number.isFinite(t) ? t : null };
}

/** Hand-off between pages of the same origin (playground -> Studio) without any size limit. One-shot, expires quickly. */
export const HANDOFF_KEY = 'qew-studio:handoff';
export function putHandoff(storage, { source, base, title }) {
  storage.setItem(HANDOFF_KEY, JSON.stringify({ source, base, title, at: Date.now() }));
}
export function takeHandoff(storage, { maxAgeMs = 120_000, now = Date.now() } = {}) {
  let raw; try { raw = storage.getItem(HANDOFF_KEY); storage.removeItem(HANDOFF_KEY); } catch { return null; }
  if (!raw) return null;
  try { const h = JSON.parse(raw); return typeof h.source === 'string' && now - h.at <= maxAgeMs ? h : null; } catch { return null; }
}

/** Media from another origin is not loaded for source that arrived through a link until the visitor allows it. */
export function externalMedia(timeline, baseHref, pageOrigin) {
  const out = new Set();
  for (const c of timeline.clips) {
    if (!c.source || /^(data|blob):/i.test(c.source)) continue;
    try { if (new URL(c.source, baseHref).origin !== pageOrigin) out.add(c.source); } catch { out.add(c.source); }
  }
  return [...out];
}
