// Cue Core, stage 1: AST -> flat, time-resolved event list (repeats expanded, references resolved,
// pool choices made). Stage 2 (timeline.js) turns events into the normalized timeline.
import { seconds, fail } from './time.js';

export function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
export function pick(items, seed, identity) {
  if (!items?.length) throw new Error('Empty or missing pool');
  return items[hash(`${seed}:${identity}`) % items.length];
}

const VIDEO_EXT = /\.(mp4|m4v|webm|mov|ogv)(?:[?#].*)?$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif)(?:[?#].*)?$/i;
const DEFAULT_TRACK = { video: 'background', audio: 'music', image: 'overlay', text: 'text' };
/** Normalized media type of a clip event: video | audio | image | text | scene. */
export function kindOf(e) {
  if (e.op === 'play' || e.op === 'audio') return 'audio';
  if (e.op === 'text') return 'text';
  if (e.op === 'video') return 'video';
  if (e.op === 'image') return 'image';
  // legacy `background`: a video or image file, or else a named scene preset
  return VIDEO_EXT.test(e.source) ? 'video' : IMAGE_EXT.test(e.source) ? 'image' : 'scene';
}

export function compile(doc, { seed = 'demo', horizon = doc.duration } = {}) {
  const sec = t => seconds(t, doc.bpm), result = [];
  let order = 0;

  // 1. Static index: parent links, enclosing repeats, named events. Then validate.
  const info = new Map(), named = new Map();
  let uid = 0;
  (function index(nodes, parent, repeats) {
    for (const n of nodes) {
      info.set(n, { parent, repeats, uid: uid++ });
      if (n.name) named.set(n.name, n);
      if (n.children) index(n.children, n, n.type === 'every' ? [...repeats, n] : repeats);
    }
  })(doc.nodes, null, []);
  for (const n of info.keys()) {
    if (n.choose && !doc.pools[n.source]?.length) fail(n.line, `unknown or empty pool '${n.source}'`);
    if (n.crossfade !== undefined && n.fadeIn !== undefined) fail(n.line, "'crossfade' and 'fade in' cannot both be set on one clip");
    if (!n.ref) continue;
    const d = named.get(n.ref.name);
    if (!d) fail(n.line, `unknown event '${n.ref.name}'`);
    const mine = info.get(n).repeats;
    for (const r of info.get(d).repeats) {
      if (!mine.includes(r)) fail(n.line, `'${d.name}' is inside the repeat on line ${r.line}; only events in that repeat can refer to it`);
    }
    if (n.ref.edge === 'end' && d.op !== 'fade' && d.span == null) {
      fail(n.line, `'${d.name}' (line ${d.line}) has no duration; add 'duration TIME' to refer to its end`);
    }
  }

  // 2. Lazy resolution. An event's start depends on its parents and on any event it refers to, so we
  // compute starts on demand, memoized per (node, repeat iteration), and detect cycles as we go.
  const memo = new Map(), active = [];
  const label = n => n.name ? `'${n.name}'` : `line ${n.line}`;
  function once(n, iters, compute) {
    const { uid, repeats } = info.get(n);
    const key = `${uid}|${repeats.map(r => `${info.get(r).uid}=${iters.get(r)}`).join(',')}`;
    if (memo.has(key)) return memo.get(key);
    const at = active.findIndex(a => a.key === key);
    if (at >= 0) fail(n.line, `circular timing: ${[...active.slice(at).map(a => label(a.node)), label(n)].join(' → ')}`);
    active.push({ key, node: n });
    let v;
    try { v = compute(); } finally { active.pop(); }
    memo.set(key, v);
    return v;
  }
  function origin(n, iters) {
    const p = info.get(n).parent;
    return p ? start(p, iters) + (p.type === 'every' ? iters.get(p) * sec(p.time) : 0) : 0;
  }
  function start(n, iters) {
    return once(n, iters, () => {
      let t;
      if (n.ref) {
        const d = named.get(n.ref.name), dIters = new Map(info.get(d).repeats.map(r => [r, iters.get(r)]));
        const base = start(d, dIters) + (n.ref.edge === 'end' ? sec(d.op === 'fade' ? d.duration : d.span) : 0);
        t = base + n.ref.sign * (n.ref.offset ? sec(n.ref.offset) : 0);
      } else t = origin(n, iters) + (n.type === 'at' ? sec(n.time) : 0);
      if (t < -1e-9) fail(n.line, `starts before 0 (${t.toFixed(3)}s)`);
      return Math.max(0, t);
    });
  }

  // 3. Expand repeats and emit events.
  function visit(nodes, path, iters) {
    for (const [j, n] of nodes.entries()) {
      const id = `${path}/${j}`;
      if (n.type === 'at') { visit(n.children, id, iters); continue; }
      if (n.type === 'every') {
        const period = sec(n.time);
        if (period <= 0) fail(n.line, 'repeat period must be positive');
        const t0 = start(n, iters);
        for (let k = 0; t0 + k * period < horizon && k < 10000; k++) visit(n.children, `${id}:${k}`, new Map(iters).set(n, k));
        continue;
      }
      const t = start(n, iters);
      const item = { ...n, start: t, order: order++, id };
      if (n.op === 'fade') item.duration = sec(n.duration);
      else {
        if (n.choose) item.source = pick(doc.pools[n.source], seed, id);
        if (n.op === 'text' && n.choose) { item.value = item.source; item.source = null; }
        for (const k of ['span', 'fadeIn', 'fadeOut', 'crossfade']) if (n[k] != null) item[k] = sec(n[k]);
        item.kind = kindOf(item);
        item.track ??= n.op === 'background' ? 'background' : DEFAULT_TRACK[item.kind];
        item.fade = item.fadeIn; // v0.1 name for the fade-in
      }
      if (t < horizon) result.push(item);
    }
  }
  visit(doc.nodes, 'root', new Map());
  Object.defineProperty(result, 'doc', { value: doc }); // lets the v0.1 stateAt(events, t) adapter find the duration
  return result.sort((a, b) => a.start - b.start || a.order - b.order);
}
