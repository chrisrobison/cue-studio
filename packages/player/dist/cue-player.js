/*! @cue-studio/cue-player 0.3.1 | MIT | https://github.com/chrisrobison/cue-studio */
(() => {
'use strict';
// --- core/time.js
// Cue Core: time parsing and shared error type. No DOM, no I/O.

class CueError extends Error {
  constructor(line, detail) {
    super(line ? `Line ${line}: ${detail}` : detail);
    this.name = 'CueError';
    this.line = line || null;
    this.detail = detail;
  }
}
const fail = (line, msg) => { throw new CueError(line, msg); };

const UNIT = { ms: .001, s: 1, m: 60, h: 3600 };

/** Convert '1.5s', '250ms', '2m', '1h', '4 bars' (4/4) or a number of seconds into seconds. */
function seconds(token, bpm = 85) {
  if (typeof token === 'number') return token;
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h|bars?)$/.exec(String(token ?? '').replace(/\s+/g, ''));
  if (!m) throw new Error(`Invalid duration '${token}'`);
  return +m[1] * (m[2].startsWith('bar') ? 240 / bpm : UNIT[m[2]]);
}

const isTime = t => /^\d+(?:\.\d+)?(?:ms|s|m|h|bars?)$/.test(String(t ?? ''));
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

// --- core/parser.js
// Cue Core: source text -> abstract syntax tree. Indentation-based, strict, line-numbered errors.

// --- Lexer -------------------------------------------------------------------------------------
// Tokens are "quoted strings" or whitespace-separated words. A `#` followed by whitespace (or end of
// line) starts a comment; `#fff` is an ordinary word. `4 bars` / `500 ms` are merged into one token.
const TOKEN = /"(?:\\.|[^"\\])*"|#(?:\s.*)?$|\S+/g;
function lex(s) {
  const out = [];
  for (const [t] of s.matchAll(TOKEN)) {
    if (/^#(\s|$)/.test(t)) break;
    if (/^(ms|s|m|h|bars?)$/.test(t) && /^\d+(?:\.\d+)?$/.test(out.at(-1) || '')) out[out.length - 1] += t;
    else out.push(t);
  }
  return out;
}
/** Like lex(), but each token is { text, start, end } with its position in the line (a merged `4 bars` spans both words). */
function lexSpans(s) {
  const out = [];
  for (const m of s.matchAll(TOKEN)) {
    const t = m[0], start = m.index, end = start + t.length;
    if (/^#(\s|$)/.test(t)) break;
    const prev = out.at(-1);
    if (/^(ms|s|m|h|bars?)$/.test(t) && prev && /^\d+(?:\.\d+)?$/.test(prev.text)) { prev.text += t; prev.end = end; }
    else out.push({ text: t, start, end });
  }
  return out;
}
const isQuoted = t => t?.startsWith('"');
function str(tok, line) {
  if (!isQuoted(tok)) return tok;
  try { const v = JSON.parse(tok); if (typeof v === 'string') return v; } catch { /* fall through */ }
  return fail(line, `invalid or unterminated string ${tok}`);
}
const NAME = /^[A-Za-z_]\w*$/;
const NUM = /^-?(?:\d+\.?\d*|\.\d+)$/;
function num(tok, line, what, lo = -Infinity, hi = Infinity) {
  if (!NUM.test(tok ?? '')) fail(line, `expected a number after '${what}'`);
  const n = Number(tok);
  if (n < lo || n > hi) fail(line, `${what} must be between ${lo} and ${hi}`);
  return n;
}
function time(tok, line, what) {
  if (!isTime(tok)) fail(line, `expected a duration after '${what}'`);
  return tok;
}

// --- Clip commands -----------------------------------------------------------------------------
// op -> class.
const CLASS = { video: 'video', audio: 'audio', image: 'image', text: 'text' };
const POSITIONS = ['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
// option -> classes it applies to (undefined = all)
const APPLIES = {
  volume: ['audio', 'video'], loop: ['audio', 'video'],
  fit: ['video', 'image'], width: ['video', 'image'], height: ['video', 'image'],
  size: ['text'], color: ['text'],
  position: ['video', 'image', 'text'], opacity: ['video', 'image', 'text'],
  from: ['audio', 'video'], rate: ['audio', 'video'], pan: ['audio'], curve: ['audio', 'video'],
  font: ['text'], weight: ['text'], italic: ['text'], outline: ['text'],
};
const OPTIONS = new Set(['on', 'as', 'duration', 'volume', 'loop', 'fade', 'crossfade', 'position', 'size', 'width', 'height', 'color', 'opacity', 'fit', 'from', 'rate', 'pan', 'curve', 'font', 'weight', 'italic', 'outline']);

function parseOptions(node, args, line) {
  const set = (key, v, label = key) => {
    if (node[key] !== undefined) fail(line, `duplicate '${label}'`);
    node[key] = v;
  };
  for (let i = 0; i < args.length;) {
    const w = args[i++];
    if (isQuoted(w) || !OPTIONS.has(w)) fail(line, `unknown option '${str(w, line)}' for '${node.op}'`);
    if (APPLIES[w] && !APPLIES[w].includes(CLASS[node.op])) fail(line, `'${w}' does not apply to ${node.op}`);
    switch (w) {
      case 'on':
        if (args[i++] !== 'track') fail(line, "expected 'on track NAME'");
        if (!args[i]) fail(line, "expected a track name after 'on track'");
        set('track', str(args[i++], line), 'on track');
        break;
      case 'as':
        if (!NAME.test(args[i] || '')) fail(line, "expected a name after 'as'");
        set('name', args[i++], 'as');
        break;
      case 'duration': set('span', time(args[i++], line, w), 'duration'); break;
      case 'volume': set('volume', num(args[i++], line, w, 0, 1)); break;
      case 'opacity': set('opacity', num(args[i++], line, w, 0, 1)); break;
      case 'size': set('size', num(args[i++], line, w, 1)); break;
      case 'loop': set('loop', true); break;
      case 'italic': set('italic', true); break;
      case 'from': set('from', time(args[i++], line, w)); break;
      case 'rate': set('rate', num(args[i++], line, w, 0.25, 4)); break;
      case 'pan': set('pan', num(args[i++], line, w, -1, 1)); break;
      case 'curve':
        if (!['linear', 'equal-power'].includes(args[i])) fail(line, "expected linear or equal-power after 'curve'");
        set('curve', args[i++]);
        break;
      case 'font': {
        const f = str(args[i++], line);
        if (!f || !/^[\w .,'-]+$/.test(f)) fail(line, "expected a font family name after 'font'");
        set('font', f);
        break;
      }
      case 'weight': {
        const v = args[i++];
        if (v === 'normal' || v === 'bold') set('weight', v === 'bold' ? 700 : 400);
        else if (/^[1-9]00$/.test(v ?? '')) set('weight', +v);
        else fail(line, "expected normal, bold or 100-900 after 'weight'");
        break;
      }
      case 'outline': {
        const c = str(args[i++], line);
        if (!c || !/^[#\w(),.%\s-]+$/.test(c)) fail(line, "expected a color after 'outline'");
        let width = 2;
        if (NUM.test(args[i] ?? '')) width = num(args[i++], line, 'outline width', 0);
        set('outline', { color: c, width });
        break;
      }
      case 'crossfade': set('crossfade', time(args[i++], line, w)); break;
      case 'color': {
        const c = str(args[i++], line);
        if (!c || !/^[#\w(),.%\s-]+$/.test(c)) fail(line, "expected a color after 'color'");
        set('color', c);
        break;
      }
      case 'fit':
        if (!['contain', 'cover', 'fill'].includes(args[i])) fail(line, "expected contain, cover or fill after 'fit'");
        set('fit', args[i++]);
        break;
      case 'width': case 'height':
        if (!/^\d+(?:\.\d+)?%?$/.test(args[i] ?? '')) fail(line, `expected a size in pixels or % after '${w}'`);
        set(w, args[i++]);
        break;
      case 'position': {
        const a = args[i];
        if (POSITIONS.includes(a)) { set('position', a); i++; break; }
        const pct = /^(-?\d+(?:\.\d+)?)%$/;
        const x = pct.exec(a ?? ''), y = pct.exec(args[i + 1] ?? '');
        if (!x || !y) fail(line, `expected ${POSITIONS.join('|')} or 'X% Y%' after 'position'`);
        set('position', { x: +x[1], y: +y[1] });
        i += 2;
        break;
      }
      case 'fade': {
        // fade in T out T | fade out T
        let any = false;
        while (args[i] === 'in' || args[i] === 'out') {
          const which = args[i++];
          set(which === 'in' ? 'fadeIn' : 'fadeOut', time(args[i++], line, `fade ${which}`), `fade ${which}`);
          any = true;
        }
        if (!any) fail(line, "expected 'fade in TIME', 'fade out TIME' or 'fade in TIME out TIME'");
        break;
      }
    }
  }
}

function parseClip(words, line) {
  const [op, ...args] = words;
  const node = { op, line };
  const first = args[0];
  if (first === undefined || (!isQuoted(first) && OPTIONS.has(first) && first !== 'choose')) fail(line, `missing ${op === 'text' ? 'text' : 'media source'}`);
  let rest;
  if (first === 'choose') {
    if (!NAME.test(args[1] || '') && !/^[\w-]+$/.test(args[1] || '')) fail(line, "expected a pool name after 'choose'");
    node.choose = true; node.source = args[1]; rest = args.slice(2);
  } else {
    node.choose = false; node.source = str(first, line); rest = args.slice(1);
  }
  if (op === 'text') { node.value = node.choose ? undefined : node.source; if (!node.choose) node.source = null; }
  parseOptions(node, rest, line);
  return node;
}

// Block headers: `every T`, `at T`, `at NAME.start|end [+|- T]`, `after NAME [+|- T]`, `with NAME [+|- T]`.
const REF = /^([A-Za-z_]\w*)(?:\.(start|end))?(?:\s*([+-])\s*(\d+(?:\.\d+)?(?:ms|s|m|h|bars?)))?$/;
function block(op, words, line) {
  const node = { type: op === 'every' ? 'every' : 'at', time: null, ref: null, children: [], line };
  if (op === 'every') {
    if (words.length !== 2 || !isTime(words[1])) fail(line, 'expected every TIME');
    node.time = words[1]; return node;
  }
  const rest = words.slice(1).join(' ');
  if (op === 'at' && /^\d/.test(rest)) {
    if (words.length !== 2 || !isTime(words[1])) fail(line, 'expected at TIME');
    node.time = words[1]; return node;
  }
  const m = REF.exec(rest);
  if (!m) fail(line, op === 'at' ? 'expected at TIME or at NAME.start|end [+|- TIME]' : `expected ${op} NAME [+|- TIME]`);
  const [, name, edge, sign, offset] = m;
  if (op === 'at' && !edge) fail(line, `'at ${name}' needs .start or .end`);
  if (op !== 'at' && edge) fail(line, `'${op}' takes a bare event name (got '${name}.${edge}')`);
  node.ref = { name, edge: op === 'with' ? 'start' : op === 'after' ? 'end' : edge, sign: sign === '-' ? -1 : 1, offset: offset || null };
  return node;
}

function parseFade(args, line) {
  if (args[1] !== 'to') fail(line, 'expected fade TRACK to VALUE over TIME');
  if (args[3] !== 'over') fail(line, args[3] === 'for' ? "fade takes 'over TIME', not 'for'" : 'expected fade TRACK to VALUE over TIME');
  const node = { op: 'fade', track: str(args[0], line), to: num(args[2], line, 'to', 0, 1), duration: time(args[4], line, 'over'), line };
  const rest = args.slice(5);
  if (rest[0] === 'as') {
    if (!NAME.test(rest[1] || '')) fail(line, "expected a name after 'as'");
    node.name = rest[1]; rest.splice(0, 2);
  }
  if (rest.length) fail(line, rest[0] === 'for' ? "fade takes 'over TIME', not 'for'" : `unexpected '${rest[0]}' after fade`);
  return node;
}

// --- Parser ------------------------------------------------------------------------------------
const TOP = ['show', 'bpm', 'key', 'seed', 'duration', 'size', 'fps'];

function parse(source) {
  const doc = {
    title: 'Untitled', bpm: 85, key: 'Am', seed: 'fixed', duration: 120,
    width: 1920, height: 1080, fps: 30, pools: {}, tracks: {}, names: {}, nodes: [],
  };
  const stack = [{ indent: -1, type: 'root', nodes: doc.nodes }];
  const register = (node, line) => {
    if (!node.name) return;
    if (doc.names[node.name]) fail(line, `duplicate event name '${node.name}' (first used on line ${doc.names[node.name]})`);
    doc.names[node.name] = node.line;
  };
  for (const [i, raw] of source.split(/\r?\n/).entries()) {
    const line = i + 1;
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    if (/\t/.test(raw)) fail(line, 'use spaces, not tabs');
    const indent = raw.match(/^ */)[0].length;
    const words = lex(raw.trim());
    if (!words.length) continue;
    const op = words[0];
    while (stack.length > 1 && indent <= stack.at(-1).indent) stack.pop();
    const parent = stack.at(-1);

    if (parent.type === 'pool') {
      if (words.length !== 1 || !isQuoted(words[0])) fail(line, 'pool entries must be quoted strings');
      parent.items.push(str(words[0], line));
      continue;
    }
    if (parent.type === 'clip') { // property line: one or more options for the clip above
      if (!OPTIONS.has(op)) fail(line, `unknown property '${op}' for ${parent.node.op} (line ${parent.node.line})`);
      const had = parent.node.name;
      parseOptions(parent.node, words, line);
      if (parent.node.name && !had) register(parent.node, line);
      continue;
    }
    if (TOP.includes(op)) {
      if (parent.type !== 'root') fail(line, `${op} must be top level`);
      const v = words[1];
      if (v === undefined) fail(line, `missing ${op} value`);
      if (words.length > 2) fail(line, `unexpected '${words[2]}' after ${op}`);
      if (op === 'show') doc.title = str(v, line);
      else if (op === 'bpm') { doc.bpm = Number(v); if (!(doc.bpm > 0 && doc.bpm <= 300)) fail(line, 'BPM out of range'); }
      else if (op === 'key') doc.key = str(v, line);
      else if (op === 'seed') { if (!['fixed', 'daily', 'per-airing', 'session'].includes(v)) fail(line, 'unknown seed mode'); doc.seed = v; }
      else if (op === 'duration') { if (!isTime(v)) fail(line, "expected a duration after 'duration'"); doc.duration = seconds(v, doc.bpm); }
      else if (op === 'size') {
        const m = /^(\d+)x(\d+)$/.exec(v);
        if (!m || +m[1] < 1 || +m[2] < 1) fail(line, "expected size WIDTHxHEIGHT, e.g. 'size 1920x1080'");
        doc.width = +m[1]; doc.height = +m[2];
      } else if (op === 'fps') doc.fps = num(v, line, 'fps', 1, 240);
    } else if (op === 'track') {
      if (parent.type !== 'root') fail(line, 'track must be top level');
      if (!words[1] || words[2] !== 'layer' || words.length !== 4) fail(line, 'expected track NAME layer N');
      const name = str(words[1], line);
      if (name in doc.tracks) fail(line, `duplicate track declaration '${name}'`);
      doc.tracks[name] = { layer: num(words[3], line, 'layer'), line };
    } else if (op === 'pool') {
      const name = words[1];
      if (!/^[\w-]+$/.test(name || '')) fail(line, 'invalid pool name');
      if (doc.pools[name]) fail(line, 'duplicate pool');
      doc.pools[name] = [];
      stack.push({ type: 'pool', indent, items: doc.pools[name] });
    } else if (op === 'every' || op === 'at' || op === 'after' || op === 'with') {
      const node = block(op, words, line);
      parent.nodes.push(node);
      stack.push({ type: 'block', nodes: node.children, indent });
    } else if (op === 'fade') {
      const node = parseFade(words.slice(1), line);
      register(node, line);
      parent.nodes.push(node);
    } else if (op === 'stop') {
      if (words.length > 1) fail(line, `unexpected '${words[1]}' after stop`);
      parent.nodes.push({ op, line });
    } else if (CLASS[op]) {
      const node = parseClip(words, line);
      register(node, line);
      parent.nodes.push(node);
      stack.push({ type: 'clip', indent, node });
    } else fail(line, `unknown instruction '${op}'`);
  }
  if (!doc.nodes.length) throw new Error('No timeline instructions found');
  return doc;
}

// --- core/compiler.js
// Cue Core, stage 1: AST -> flat, time-resolved event list (repeats expanded, references resolved,
// pool choices made). Stage 2 (timeline.js) turns events into the normalized timeline.

function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function pick(items, seed, identity) {
  if (!items?.length) throw new Error('Empty or missing pool');
  return items[hash(`${seed}:${identity}`) % items.length];
}

const DEFAULT_TRACK = { video: 'background', audio: 'music', image: 'overlay', text: 'text' };
/** Media type of a clip event: video | audio | image | text (the op name). */
const kindOf = e => e.op;

function compile(doc, { seed = 'demo', horizon = doc.duration } = {}) {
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
        for (const k of ['span', 'fadeIn', 'fadeOut', 'crossfade', 'from']) if (n[k] != null) item[k] = sec(n[k]);
        item.kind = kindOf(item);
        item.track ??= DEFAULT_TRACK[item.kind];
      }
      if (t < horizon) result.push(item);
    }
  }
  visit(doc.nodes, 'root', new Map());
  Object.defineProperty(result, 'doc', { value: doc }); // lets the v0.1 stateAt(events, t) adapter find the duration
  return result.sort((a, b) => a.start - b.start || a.order - b.order);
}

// --- core/timeline.js
// Cue Core, stage 2: events -> the normalized, renderer-independent timeline (see SPEC.md §5).
// Resolves clip lifetimes (explicit duration, replacement on a track, crossfade overlap, stop),
// transitions, track layering and fade automation. Output is plain JSON.


const TIMELINE_FORMAT = 'cue-timeline';
const TIMELINE_VERSION = '0.3';
const EPS = 1e-9;

const DEFAULTS = {
  audio: { volume: 1, loop: false, from: 0, rate: 1, pan: 0, curve: 'linear' },
  video: { volume: 1, loop: false, from: 0, rate: 1, curve: 'linear', opacity: 1, fit: 'cover', position: 'center', width: null, height: null },
  image: { opacity: 1, fit: 'contain', position: 'center', width: null, height: null },
  text: { opacity: 1, size: 48, color: '#ffffff', position: 'center', font: null, weight: 700, italic: false, outline: null },
};

/** Resolve the pool-selection seed. `opts.seed` wins; `seed daily` uses the (injectable) date. */
function seedFor(doc, { seed, date = new Date() } = {}) {
  if (seed != null) return String(seed);
  return doc.seed === 'daily' ? date.toISOString().slice(0, 10) : doc.seed === 'fixed' ? 'fixed' : 'local-session';
}

function buildTimeline(events, doc) {
  const D = doc.duration, warnings = [];
  const warn = (line, message) => warnings.push({ line, message });
  const stops = events.filter(e => e.op === 'stop'), fades = events.filter(e => e.op === 'fade');
  const stopAt = stops.length ? Math.min(...stops.map(e => e.start)) : null;
  const limit = Math.min(D, stopAt ?? Infinity);

  // Candidate clips, grouped by track in start order (events are already sorted by start, then script order).
  const byTrack = new Map();
  for (const e of events) {
    if (e.op === 'fade' || e.op === 'stop') continue;
    if (e.start >= limit - EPS) {
      if (stopAt != null && e.start >= stopAt) warn(e.line, `ignored: starts at or after 'stop' (${stopAt}s)`);
      continue;
    }
    const c = {
      e, track: e.track, start: e.start,
      end: Math.min(limit, e.span != null ? e.start + e.span : Infinity),
      in: null, out: null, drop: false,
    };
    if (!byTrack.has(c.track)) byTrack.set(c.track, []);
    byTrack.get(c.track).push(c);
  }

  // Lifetimes, per track, last clip first so a clip can see its successor's final end.
  for (const arr of byTrack.values()) {
    let next = null; // nearest following clip that survives
    for (let i = arr.length - 1; i >= 0; i--) {
      const c = arr[i];
      if (next && next.start < c.end) {
        if (next.start <= c.start + EPS) c.end = c.start; // replaced at the very instant it starts
        else {
          const wanted = next.e.crossfade ?? 0;
          const cf = Math.min(wanted, next.end - next.start);
          if (wanted > cf + EPS) warn(next.e.line, `crossfade ${wanted}s is longer than the clip itself; clamped to ${cf}s`);
          c.end = Math.min(c.end, next.start + cf);
          if (cf > 0) {
            const overlap = c.end - next.start;
            if (overlap < cf - EPS) warn(next.e.line, `crossfade ${cf}s is longer than the outgoing clip's remaining ${overlap}s`);
            c.out = { type: 'crossfade', duration: overlap };
            next.in = { type: 'crossfade', duration: cf };
          }
        }
      }
      if (c.end - c.start <= EPS) {
        c.drop = true;
        warn(c.e.line, 'clip has zero length and was dropped');
        continue;
      }
      next = c;
    }
    // Explicit fades (crossfade transitions assigned above take precedence on that edge).
    for (const c of arr) {
      if (c.drop) continue;
      if (!c.in) {
        if (c.e.crossfade) c.in = { type: 'fade', duration: Math.min(c.e.crossfade, c.end - c.start) }; // nothing to cross with
        else if (c.e.fadeIn) c.in = { type: 'fade', duration: c.e.fadeIn };
      }
      if (!c.out && c.e.fadeOut) c.out = { type: 'fade', duration: c.e.fadeOut };
    }
  }
  const kept = [...byTrack.values()].flat().filter(c => !c.drop).sort((a, b) => a.start - b.start || a.e.order - b.e.order);

  // Fade automation binds to the newest clip alive on its track when the fade starts.
  const automation = new Map(kept.map(c => [c, []]));
  for (const f of fades) {
    if (f.start >= limit - EPS) continue;
    const alive = kept.filter(c => c.track === f.track && c.start <= f.start + EPS && f.start < c.end - EPS);
    const target = alive.at(-1);
    if (!target) { warn(f.line, `fade targets track '${f.track}' but no clip is active there at ${+f.start.toFixed(3)}s; ignored`); continue; }
    automation.get(target).push({
      property: target.e.kind === 'audio' ? 'volume' : 'opacity',
      to: f.to, start: f.start, end: f.start + f.duration, line: f.line,
    });
  }

  // Track layering: declared `layer`, else order of first appearance in the script. Higher = on top.
  const firstLine = new Map();
  for (const c of kept) firstLine.set(c.track, Math.min(firstLine.get(c.track) ?? Infinity, c.e.line));
  const names = [...firstLine.keys()].sort((a, b) => firstLine.get(a) - firstLine.get(b));
  const tracks = names.map((id, i) => ({ id, layer: doc.tracks?.[id]?.layer ?? i, order: i }))
    .sort((a, b) => a.layer - b.layer || a.order - b.order)
    .map(({ id, layer }) => {
      const types = new Set(kept.filter(c => c.track === id).map(c => c.e.kind));
      return { id, layer, kind: types.size === 1 && types.has('audio') ? 'audio' : types.has('audio') ? 'mixed' : 'visual' };
    });

  const clips = kept.map(c => {
    const { e } = c, type = e.kind;
    const props = { ...DEFAULTS[type] };
    for (const k of Object.keys(props)) if (e[k] !== undefined) props[k] = e[k];
    const clip = {
      id: e.id, line: e.line, track: c.track, type,
      source: type === 'text' ? null : e.source,
      text: type === 'text' ? e.value : null,
      start: c.start, end: c.end,
      props,
      transitions: { in: c.in, out: c.out },
      automation: automation.get(c).sort((a, b) => a.start - b.start),
    };
    if (e.name) clip.name = e.name;
    return clip;
  });

  return {
    format: TIMELINE_FORMAT, version: TIMELINE_VERSION,
    composition: { title: doc.title, width: doc.width, height: doc.height, fps: doc.fps, duration: D, bpm: doc.bpm, key: doc.key, stopAt },
    tracks, clips, warnings,
  };
}

/** Compile `.cue` source (or a parsed AST) straight to a normalized timeline. */
function compileTimeline(sourceOrDoc, opts = {}) {
  const doc = typeof sourceOrDoc === 'string' ? parse(sourceOrDoc) : sourceOrDoc;
  const events = compile(doc, { seed: seedFor(doc, opts), horizon: opts.horizon ?? doc.duration });
  return buildTimeline(events, doc);
}

// --- core/evaluator.js
// Cue Core: deterministic evaluation of a normalized timeline at time t. Pure; no state, no clock.

const ramp = (x, d) => d > 0 ? clamp(x / d, 0, 1) : 1;

/** Level of fade automation at t: each fade ramps linearly from the value the previous one left. */
function level(clip, t) {
  const autos = clip.automation;
  const at = (k, time) => {
    if (k < 0) return clip.type === 'audio' ? clip.props.volume : 1;
    const a = autos[k];
    if (time >= a.end) return a.to;
    const from = at(k - 1, a.start);
    return from + (a.to - from) * ramp(time - a.start, a.end - a.start);
  };
  let k = -1;
  while (k + 1 < autos.length && autos[k + 1].start <= t) k++;
  return at(k, t);
}

/** Opacity and volume of one clip at t. Assumes start <= t < end. */
function clipLevels(clip, t) {
  const inT = clip.transitions.in, outT = clip.transitions.out;
  const gIn = inT ? ramp(t - clip.start, inT.duration) : 1;
  const gOut = outT ? ramp(clip.end - t, outT.duration) : 1;
  const L = level(clip, t), p = clip.props, type = clip.type;
  // Visual crossfade: the outgoing clip stays opaque underneath while the incoming one fades in on top
  // (a true dissolve). Audio crossfade ramps both sides.
  const visOut = outT?.type === 'crossfade' ? 1 : gOut;
  // Audio gain follows `curve`: linear ramps, or equal-power (sine/cosine) so a crossfade keeps constant loudness.
  const g = x => p.curve === 'equal-power' ? Math.sin(x * Math.PI / 2) : x;
  const out = { opacity: 0, volume: 0 };
  if (type !== 'audio') out.opacity = p.opacity * L * gIn * visOut;
  if (type === 'audio') out.volume = L * g(gIn) * g(gOut);
  if (type === 'video') out.volume = p.volume * L * g(gIn) * g(gOut);
  return out;
}

/**
 * The complete state of the composition at time t (seconds).
 * A clip is active on the half-open interval [start, end). At t >= duration the composition has ended.
 * `layers` are in paint order (lowest first); audio-only clips are included (opacity 0).
 */
function evaluate(timeline, t) {
  const { duration } = timeline.composition;
  const time = clamp(Number.isFinite(t) ? t : 0, 0, duration);
  const ended = time >= duration;
  const z = new Map(timeline.tracks.map((tr, i) => [tr.id, i]));
  const layers = [];
  if (!ended) {
    for (const c of timeline.clips) {
      if (c.start > time) break; // clips are sorted by start
      if (time >= c.end) continue;
      const { opacity, volume } = clipLevels(c, time);
      layers.push({
        id: c.id, name: c.name, line: c.line, track: c.track, type: c.type, source: c.source, text: c.text,
        start: c.start, end: c.end, localTime: time - c.start, remaining: c.end - time,
        z: z.get(c.track), opacity, volume, props: c.props,
      });
    }
    layers.sort((a, b) => a.z - b.z || a.start - b.start);
  }
  return { time, duration, ended, layers };
}

/**
 * Where in its media file a clip should be at `localTime` seconds into the clip: honours `from` (in-point),
 * `rate` and `loop`. `mediaDuration` may be unknown (NaN/undefined) before metadata loads.
 * Returns { position, finished } with position in media seconds.
 */
function mediaPosition(props, localTime, mediaDuration) {
  const from = props.from ?? 0, rate = props.rate ?? 1;
  let pos = from + localTime * rate;
  const known = Number.isFinite(mediaDuration) && mediaDuration > 0;
  if (!known) return { position: pos, finished: false };
  const span = mediaDuration - from;
  if (props.loop && span > 0) return { position: from + ((pos - from) % span), finished: false };
  if (pos >= mediaDuration) return { position: mediaDuration, finished: true };
  return { position: pos, finished: false };
}

// --- runtime/mixer.js
// Cue Web Runtime: Web Audio mixer for `audio` clips. Decodes each file once and plays it with
// AudioBufferSourceNodes on the audio clock: sample-accurate looping and in-points, smooth gain, stereo pan.
// The timeline clock stays authoritative (see CuePlayer); the mixer restarts a source if it drifts more than `tolerance`.
// Video soundtracks stay on their <video> elements. Depends on core's mediaPosition and the Web Audio API only.

class WebAudioMixer {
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

// --- runtime/layout.js
// Cue Web Runtime: layout shared by every way of drawing a clip. Pure functions of a Timeline IR clip and the
// composition size, in composition pixels; no DOM, no canvas. The live DOM player (player.js) turns the spec
// into CSS, and the canvas painter (painter.js, used for file renders and thumbnails) turns the same spec into
// rectangles and text runs, so both put the same thing in the same place.

const ANCHORS = { // [x%, y%, text-align]
  center: [50, 50, 'center'], top: [50, 0, 'center'], bottom: [50, 100, 'center'], left: [0, 50, 'left'], right: [100, 50, 'right'],
  'top-left': [0, 0, 'left'], 'top-right': [100, 0, 'right'], 'bottom-left': [0, 100, 'left'], 'bottom-right': [100, 100, 'right'],
};
const TEXT = { lineHeight: 1.1, maxWidth: 0.9, fallback: 'system-ui, sans-serif', shadow: { x: 0, y: 2, blur: 14, color: 'rgba(0,0,0,.55)' } };
const MARGIN = 0.03; // of the shorter side: where an edge anchor (0% or 100%) sits relative to the frame edge

/**
 * Where and how big a visual clip is.
 *  - full-frame (video/image with no width/height): { full: true, rect, fit, objectPosition: [x%, y%] | null }
 *  - otherwise: { full: false, anchor: {x, y} px, origin: [x%, y%] (the point of the box that sits on the anchor),
 *                 width, height (px, null = automatic), fit, align }
 */
function boxSpec(clip, { width: W, height: H }) {
  const p = clip.props;
  const named = typeof p.position === 'string';
  const [ax, ay, align] = named ? ANCHORS[p.position] : [p.position.x, p.position.y, 'center'];
  if (clip.type !== 'text' && p.width == null && p.height == null) {
    return { full: true, rect: { x: 0, y: 0, w: W, h: H }, fit: p.fit, objectPosition: named ? [ax, ay] : null };
  }
  const m = Math.round(Math.min(W, H) * MARGIN);
  const inset = (pct, edge, size) => pct === 0 ? edge : pct === 100 ? size - edge : size * pct / 100;
  const dim = (v, size) => v == null ? null : /%$/.test(v) ? size * parseFloat(v) / 100 : Number(v);
  return {
    full: false, anchor: { x: inset(ax, m, W), y: inset(ay, m, H) }, origin: [ax, ay], align,
    width: dim(p.width, W), height: dim(p.height, H), fit: p.fit,
  };
}

/** Font and paint settings of a text clip. */
function textSpec(clip, { width: W }) {
  const p = clip.props;
  const [, , alignNamed] = typeof p.position === 'string' ? ANCHORS[p.position] : [0, 0, 'center'];
  return {
    size: p.size, color: p.color, align: alignNamed, weight: p.weight ?? 700, italic: !!p.italic,
    family: p.font ? `${JSON.stringify(p.font)}, ${TEXT.fallback}` : TEXT.fallback,
    outline: p.outline ?? null, shadow: p.outline ? null : TEXT.shadow,
    lineHeight: TEXT.lineHeight, maxWidth: W * TEXT.maxWidth,
  };
}

/**
 * Greedy line breaking like CSS `white-space: pre-wrap`: explicit newlines are kept, lines break after spaces, a word
 * longer than the line stays whole. `measure(str)` returns a width. The box is as wide as the longest unwrapped
 * paragraph up to `maxWidth`, like `width: max-content; max-width: ...`.
 */
function wrapPlan(text, maxWidth, measure) {
  const lines = []; let natural = 0;
  for (const para of String(text).split('\n')) {
    natural = Math.max(natural, measure(para.trimEnd()));
    let line = '';
    for (const tok of para.match(/\S+\s*|\s+/g) ?? ['']) {
      if (line && measure((line + tok).trimEnd()) > maxWidth) { lines.push(line.trimEnd()); line = tok; } else line += tok;
    }
    lines.push(line.trimEnd());
  }
  return { lines, width: Math.min(natural, maxWidth) };
}

// --- runtime/player.js
// Cue Web Runtime: plays a normalized Cue timeline with plain HTML5 elements.
// Depends only on Cue Core's evaluator and the DOM. All timeline decisions come from evaluate(); this
// file only maps that state onto <video>/<audio>/<img>/<div> elements and keeps media in sync.




/** Clip source -> URL: an `assets` entry (full path, then file name) wins, otherwise the path resolves against baseUrl. */
function resolveMediaUrl(src, { assets, baseUrl, baseURI } = {}) {
  if (assets) {
    const base = src.split('/').pop();
    if (assets[src]) return assets[src];
    if (assets[base]) return assets[base];
  }
  if (/^\s*javascript:/i.test(src)) return '';
  try { return new URL(src, baseUrl ?? baseURI ?? undefined).href; } catch { return src; }
}

class CuePlayer {
  /**
   * @param {HTMLElement} container  element to render into
   * @param {object} timeline        output of compileTimeline()
   * @param {object} [opts]
   * @param {string} [opts.baseUrl]  base for relative media paths (default: the page)
   * @param {Object<string,string>} [opts.assets] map of file name or path -> URL (e.g. blob: URLs of local files)
   * @param {number} [opts.lookahead=3]  seconds before a clip starts at which its media is preloaded
   * @param {number} [opts.driftTolerance=0.3] seconds of media/timeline drift tolerated while playing
   * @param {boolean} [opts.audio=true] false = never create audio elements (offline rendering)
   * @param {boolean} [opts.webAudio=false] play `audio` clips through the Web Audio mixer (sample-accurate loops, in-points, pan)
   * @param {number} [opts.stallTimeout=8] seconds to wait for stalled media before giving up on it and playing on
   * @param {function} [opts.now] clock in ms (default performance.now)
   * @param {function|null} [opts.raf] frame scheduler; null = manual, call update() yourself
   */
  constructor(container, timeline, opts = {}) {
    this.container = container;
    this.opts = { lookahead: 3, driftTolerance: 0.3, stallTimeout: 8, webAudio: false, audio: true, now: () => performance.now(), raf: globalThis.requestAnimationFrame?.bind(globalThis) ?? null, caf: globalThis.cancelAnimationFrame?.bind(globalThis), ...opts };
    this.doc = container.ownerDocument;
    this.listeners = {};
    this.entries = new Map();
    this.time = 0; this.playing = false; this.ended = false; this.volume = 1; this.muted = false;
    this._wall = 0; this._base = 0; this._frame = 0; this._lastTop = -1;
    this.stalled = false; this._stallSince = 0; this._waiting = false;
    this._build();
    this.mixer = null;
    if (this.opts.webAudio && (globalThis.AudioContext || globalThis.webkitAudioContext)) {
      try {
        this.mixer = new WebAudioMixer({ resolve: src => this._url(src) });
        this.mixer.onerror = (clip, err) => this.emit('mediaerror', { clip: clip.id, line: clip.line, source: clip.source, url: this._url(clip.source), error: String(err?.message ?? err) });
      } catch { this.mixer = null; }
    }
    this.load(timeline);
  }

  // --- public API -----------------------------------------------------------------------------
  get duration() { return this.timeline.composition.duration; }
  get currentTime() { return this.time; }
  on(type, fn) { (this.listeners[type] ??= new Set()).add(fn); return () => this.listeners[type].delete(fn); }
  emit(type, detail) { for (const fn of this.listeners[type] ?? []) fn(detail); }

  load(timeline) {
    this._disposeAll();
    this.mixer?.stopAll();
    this.timeline = timeline;
    this.order = new Map(timeline.clips.map((c, i) => [c.id, i]));
    const { width, height } = timeline.composition;
    this.stage.style.width = `${width}px`; this.stage.style.height = `${height}px`;
    this.viewport.style.aspectRatio = `${width} / ${height}`;
    this.time = Math.min(this.time, this.duration); this.ended = false;
    this.layout();
    this._render();
  }

  async play() {
    if (this.playing) return;
    if (this.time >= this.duration) this.time = 0;
    this.ended = false; this.playing = true;
    this._wall = this.opts.now(); this._base = this.time;
    if (this.mixer) { await this.mixer.resume(); if (!this.mixer.running) this.emit('autoplayblocked', { error: new Error('AudioContext is suspended') }); this._wall = this.opts.now(); this._base = this.time; }
    this._render();
    this.emit('play', { time: this.time });
    this._schedule();
  }

  pause() {
    if (!this.playing) return;
    this.update(); // capture the exact time first
    this.playing = false; this.stalled = false; this._waiting = false;
    this._cancel();
    this._render();
    this.emit('pause', { time: this.time });
  }

  /** Jump to t. Reproduces the exact state of the timeline at t, playing or paused. */
  seek(t) {
    this.time = clamp(+t || 0, 0, this.duration);
    this.ended = false;
    this._wall = this.opts.now(); this._base = this.time;
    this._render(true);
    this.emit('seeked', { time: this.time });
    this.emit('timeupdate', { time: this.time });
  }

  /**
   * Offline rendering: draw exactly the frame at time t and resolve once every visible media element has
   * actually reached its position (videos seeked, images decoded). Audio is not played. Rejects if media
   * does not become ready within `timeout` ms. Safe to call repeatedly with any times, in any order.
   * `paint: false` skips waiting for the browser to paint (use it when drawing the frame yourself, e.g. from a hidden tab).
   */
  async renderAt(t, { timeout = 15000, paint = true } = {}) {
    if (this.playing) this.pause();
    this.opts.audio = false;
    this.layout();
    this.time = clamp(+t || 0, 0, this.duration); this.ended = false;
    const deadline = Date.now() + timeout;
    for (;;) {
      this._render(true);
      if (this._frameReady()) break;
      if (Date.now() > deadline) throw new Error(`media was not ready at ${this.time}s`);
      await new Promise(r => setTimeout(r, 8));
    }
    if (!paint) return; // caller draws from the media elements itself (canvas painter): no need to wait for the DOM to paint
    const frame = () => new Promise(r => (this.opts.raf ?? (f => setTimeout(f, 16)))(() => r()));
    await frame(); await frame(); // let the browser paint
  }

  /** The <video>/<img> element showing a visible layer (by layer id), or null. Used by the canvas painter. */
  mediaElement(layerId) { const e = this.entries.get(layerId); return e && e.mounted && e.clip.type !== 'text' && e.clip.type !== 'audio' ? e.el : null; }

  _frameReady() {
    for (const layer of evaluate(this.timeline, this.time).layers) {
      const e = this.entries.get(layer.id);
      if (!e || e.failed || e.gaveUp || layer.type === 'audio') continue;
      const m = e.media;
      if (m) {
        if (!(m.readyState >= 2) || m.seeking) return false;
        const { position } = mediaPosition(layer.props, layer.localTime, m.duration);
        if (Math.abs(m.currentTime - position) > 0.05) return false;
      } else if (layer.type === 'image' && e.el.complete === false) return false;
    }
    return true;
  }

  setVolume(v) { this.volume = clamp(v, 0, 1); this._render(); }
  setMuted(m) { this.muted = !!m; this._render(); }

  /** Advance the clock (when playing) and draw. Called by the frame loop; call manually if raf is null. */
  update() {
    const now = this.opts.now();
    if (this.playing) {
      // While media is buffering the clock holds; it resumes (from the same time) once data arrives.
      if (this.stalled) { this._wall = now; this._base = this.time; }
      else this.time = Math.min(this.duration, this._base + (now - this._wall) / 1000);
    }
    this._render();
    if (this.playing) {
      if (this._waiting !== this.stalled) {
        this.stalled = this._waiting; this._wall = now; this._base = this.time; this._stallSince = now;
        this.emit(this.stalled ? 'stalled' : 'resumed', { time: this.time });
      } else if (this.stalled && now - this._stallSince > this.opts.stallTimeout * 1000) {
        this.mixer?.failLoading();
        for (const e of this.entries.values()) if (e.mounted && e.media && !(e.media.readyState >= 3)) e.gaveUp = true; // stop waiting for it
      }
      this.emit('timeupdate', { time: this.time });
      if (this.time >= this.duration) {
        this.playing = false; this.ended = true; this._cancel();
        this.emit('ended', { time: this.time });
      }
    }
  }

  destroy() {
    this._cancel(); this.playing = false;
    this._disposeAll();
    this.mixer?.destroy();
    this.ro?.disconnect();
    this.viewport.remove();
  }

  /** Fit the fixed-size composition stage to the container width. */
  layout() {
    const w = this.viewport.clientWidth;
    if (w) this.stage.style.transform = `scale(${w / this.timeline.composition.width})`;
  }

  // --- internals ------------------------------------------------------------------------------
  _build() {
    const d = this.doc;
    this.viewport = d.createElement('div');
    Object.assign(this.viewport.style, { position: 'relative', width: '100%', overflow: 'hidden', background: '#000' });
    this.stage = d.createElement('div');
    Object.assign(this.stage.style, { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0' });
    this.viewport.append(this.stage);
    this.container.append(this.viewport);
    if (typeof ResizeObserver !== 'undefined') { this.ro = new ResizeObserver(() => this.layout()); this.ro.observe(this.viewport); }
  }
  _schedule() { if (this.opts.raf) this._frame = this.opts.raf(() => { this.update(); if (this.playing) this._schedule(); }); }
  _cancel() { if (this._frame && this.opts.caf) this.opts.caf(this._frame); this._frame = 0; }

  _url(src) { return resolveMediaUrl(src, { assets: this.opts.assets, baseUrl: this.opts.baseUrl, baseURI: this.doc.baseURI }); }

  _create(clip) {
    const d = this.doc, p = clip.props, type = clip.type;
    let el, media = null;
    const entry = { clip, el: null, media: null };
    if (type === 'video' || type === 'audio') {
      el = d.createElement(type);
      el.preload = 'auto'; el.loop = !!p.loop; el.playsInline = true;
      el.src = this._url(clip.source);
      el.addEventListener?.('error', () => { entry.failed = true; this.emit('mediaerror', { clip: clip.id, line: clip.line, source: clip.source, url: el.src }); });
      media = el;
    } else if (type === 'image') {
      el = d.createElement('img'); el.src = this._url(clip.source); el.draggable = false;
      el.addEventListener?.('error', () => { entry.failed = true; this.emit('mediaerror', { clip: clip.id, line: clip.line, source: clip.source, url: el.src }); });
    } else {
      el = d.createElement('div');
      el.textContent = clip.text;
    }
    if (type !== 'audio') this._style(el, clip);
    entry.el = el; entry.media = media;
    return entry;
  }

  _style(el, clip) {
    const s = el.style, spec = boxSpec(clip, this.timeline.composition);
    s.position = 'absolute'; s.pointerEvents = 'none'; s.margin = '0';
    if (spec.full) {
      Object.assign(s, { left: '0', top: '0', width: '100%', height: '100%', objectFit: spec.fit });
      if (spec.objectPosition) s.objectPosition = `${spec.objectPosition[0]}% ${spec.objectPosition[1]}%`;
      return;
    }
    s.left = `${spec.anchor.x}px`; s.top = `${spec.anchor.y}px`;
    s.transform = `translate(${-spec.origin[0]}%, ${-spec.origin[1]}%)`; // anchor the element's own matching point
    if (clip.type === 'text') {
      const t = textSpec(clip, this.timeline.composition);
      Object.assign(s, { fontSize: `${t.size}px`, color: t.color, textAlign: t.align, whiteSpace: 'pre-wrap', width: 'max-content', maxWidth: `${t.maxWidth}px`,
        fontFamily: t.family, fontWeight: String(t.weight), fontStyle: t.italic ? 'italic' : 'normal', lineHeight: String(t.lineHeight),
        textShadow: t.shadow ? `${t.shadow.x}px ${t.shadow.y}px ${t.shadow.blur}px ${t.shadow.color}` : 'none' });
      if (t.outline) { s.webkitTextStroke = `${t.outline.width * 2}px ${t.outline.color}`; s.paintOrder = 'stroke fill'; }
    } else {
      Object.assign(s, { width: spec.width == null ? 'auto' : `${spec.width}px`, height: spec.height == null ? 'auto' : `${spec.height}px`, objectFit: spec.fit });
    }
  }

  _sync(entry, layer, strict) {
    const m = entry.media; if (!m) return;
    const clip = entry.clip, dur = m.duration, props = clip.props;
    const { position: want, finished } = mediaPosition(props, layer.localTime, dur);
    const known = Number.isFinite(dur) && dur > 0;
    if (m.playbackRate !== props.rate) m.playbackRate = props.rate;
    m.volume = this.muted ? 0 : clamp(layer.volume * this.volume, 0, 1);
    const cur = m.currentTime;
    let diff = Math.abs(cur - want);
    if (known && props.loop) { const span = dur - props.from; if (span > 0) diff = Math.min(diff, span - diff); }
    const tol = this.playing && !entry.fresh && !strict ? this.opts.driftTolerance : 0.02;
    if (diff > tol) { try { m.currentTime = want; } catch { /* metadata not ready yet; retried next frame */ } }
    entry.fresh = false;
    const buffering = typeof m.readyState === 'number' && m.readyState < 3 && !entry.failed && !entry.gaveUp && !finished;
    if (this.playing && buffering) this._waiting = true;
    if (this.playing && !finished && !(this.stalled && !buffering)) {
      if (m.paused) Promise.resolve(m.play()).catch(err => this.emit('autoplayblocked', { clip: clip.id, error: err }));
    } else if (!m.paused) m.pause();
  }

  _render(strict = false) {
    const state = evaluate(this.timeline, this.time);
    const alive = new Set();
    this._waiting = false;
    const mixed = []; let paint = 0;
    for (const layer of state.layers) {
      if (layer.type === 'audio' && !this.opts.audio) continue;
      if (this.mixer && layer.type === 'audio') {
        const st = this.mixer.state(this.timeline.clips[this.order.get(layer.id)]);
        if (st !== 'failed') { // 'loading' holds the clock like buffering media; 'failed' falls through to an <audio> element
          if (st === 'ready') mixed.push(layer); else if (this.playing) this._waiting = true;
          continue;
        }
      }
      alive.add(layer.id);
      let e = this.entries.get(layer.id);
      if (!e) { e = this._create(this.timeline.clips[this.order.get(layer.id)]); this.entries.set(layer.id, e); }
      if (!e.mounted) { e.mounted = true; e.fresh = true; if (e.clip.type !== 'audio') this.stage.append(e.el); }
      if (e.clip.type !== 'audio') {
        e.el.style.opacity = String(layer.opacity);
        e.el.style.zIndex = String(paint++); // evaluate() lists layers in paint order: track layer, then start time
      }
      this._sync(e, layer, strict);
    }
    this.mixer?.update(mixed, { playing: this.playing && !this.stalled, volume: this.volume, muted: this.muted });
    for (const [id, e] of this.entries) {
      if (alive.has(id)) continue;
      if (e.mounted) { e.mounted = false; if (e.media && !e.media.paused) e.media.pause(); if (e.clip.type !== 'audio') e.el.remove(); }
      if (e.clip.end <= this.time || e.clip.start > this.time + this.opts.lookahead * 4) this._dispose(id); // finished or far ahead
    }
    // preload clips about to start
    for (const c of this.timeline.clips) {
      if (c.start > this.time + this.opts.lookahead) break;
      if (c.start <= this.time || c.type === 'text' || (c.type === 'audio' && !this.opts.audio)) continue;
      if (this.mixer && c.type === 'audio') { this.mixer.state(c); continue; } // starts decoding now
      if (!this.entries.has(c.id)) this.entries.set(c.id, this._create(c));
    }
  }

  _dispose(id) {
    const e = this.entries.get(id); if (!e) return;
    if (e.media) { e.media.pause(); e.media.removeAttribute?.('src'); e.media.load?.(); }
    e.el.remove?.();
    this.entries.delete(id);
  }
  _disposeAll() { for (const id of [...this.entries.keys()]) this._dispose(id); }
}

// --- runtime/cue-player.js
// <cue-player>: a standards-based custom element around the shared Cue renderer (player.js).
//
//   <script type="module" src="cue-player.js"></script>
//   <cue-player src="show.cue" controls autoplay loop muted></cue-player>
//   <cue-player controls><script type="text/cue"> ... </script></cue-player>
//   <cue-player controls><script type="application/cue-timeline+json"> {compiled timeline} </script></cue-player>
//   (optional <script type="application/cue-assets+json"> {"media/a.mp4": "data:...|url"} </script> maps paths to URLs)
//
// Also usable with a precompiled timeline: `el.timeline = compileTimeline(src)` or `el.load(timeline)`.

async function compileSource(text) { return compileTimeline(text); }

const CSS = `
:host{display:block;position:relative;background:#000;color:#fff;font:13px system-ui,sans-serif;max-width:100%}
:host([hidden]){display:none}
.frame{position:relative;width:100%}
.stage{width:100%}
.overlay{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:16px;background:rgba(0,0,0,.55);cursor:pointer;z-index:5}
.overlay[hidden]{display:none}
.overlay.error{background:rgba(60,0,0,.85);cursor:default;white-space:pre-wrap;font-family:ui-monospace,monospace}
.overlay .big{font-size:40px;line-height:1}
.bar{position:absolute;left:0;right:0;bottom:0;display:none;align-items:center;gap:10px;padding:8px 12px;background:linear-gradient(transparent,rgba(0,0,0,.75));z-index:6}
:host([controls]) .bar{display:flex}
.bar button{background:none;border:0;color:#fff;font-size:18px;cursor:pointer;width:28px;padding:0}
.bar input{flex:1;accent-color:#e7b958}
.bar span{font-variant-numeric:tabular-nums;font-size:12px;min-width:92px;text-align:right}
/* autohide (opt-in, needs controls): hidden until playback starts or the pointer moves, fades while playing and idle */
:host([autohide]) .bar{opacity:0;pointer-events:none;transition:opacity .4s ease}
:host([autohide]) .frame.show .bar,:host([autohide]) .bar:focus-within{opacity:1;pointer-events:auto}
@media (prefers-reduced-motion:reduce){:host([autohide]) .bar{transition:none}}
`;
const fmt = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const dedent = t => {
  const lines = t.replace(/^\s*\n/, '').replace(/\s+$/, '').split('\n');
  const ind = Math.min(...lines.filter(l => l.trim()).map(l => l.match(/^ */)[0].length));
  return lines.map(l => l.slice(Number.isFinite(ind) ? ind : 0)).join('\n');
};

class CuePlayerElement extends HTMLElement {
  static observedAttributes = ['src', 'controls', 'loop', 'muted', 'autohide'];

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style><div class="frame" part="frame"><div class="stage"></div>
      <div class="overlay" hidden></div>
      <div class="bar" part="controls"><button type="button" class="pp" aria-label="Play">▶</button><input type="range" class="seek" min="0" max="1" step="0.01" value="0" aria-label="Seek"><span class="time">0:00.0 / 0:00.0</span></div></div>`;
    this._stage = root.querySelector('.stage'); this._overlay = root.querySelector('.overlay');
    this._pp = root.querySelector('.pp'); this._seek = root.querySelector('.seek'); this._time = root.querySelector('.time');
    this._timeline = null; this._assets = null; this._baseUrl = null; this._player = null; this._gen = 0; this._blobs = [];
    this._frame = root.querySelector('.frame'); this._bar = root.querySelector('.bar');
    const reveal = () => this._ahReveal();
    this._frame.addEventListener('pointermove', reveal); this._frame.addEventListener('pointerdown', reveal);
    this._frame.addEventListener('pointerleave', () => { clearTimeout(this._ahTimer); this._ahTimer = setTimeout(() => this._ahHide(), 400); });
    this._bar.addEventListener('focusin', reveal);
    this._bar.addEventListener('focusout', () => { clearTimeout(this._ahTimer); this._ahTimer = setTimeout(() => this._ahHide(), this._ahMs()); });
    this._pp.addEventListener('click', () => (this.paused ? this.play() : this.pause()));
    this._seek.addEventListener('input', () => this.seek(+this._seek.value));
    this._overlay.addEventListener('click', () => { if (!this._overlay.classList.contains('error')) { this._hideOverlay(); this.play(); } });
  }

  // --- element lifecycle ---------------------------------------------------------------------
  connectedCallback() {
    this._connected = true;
    const start = () => { if (this._connected && !this._player && !this._loading) this._autoload(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else queueMicrotask(start);
  }
  disconnectedCallback() { this._connected = false; this._gen++; this._teardown(); }
  attributeChangedCallback(name, old, val) {
    if (old === val) return;
    if (name === 'src' && this._connected) this.load(val).catch(() => {});
    if (name === 'muted') this._player?.setMuted(this.muted);
    if (name === 'loop') { /* read at 'ended' */ }
    if (name === 'autohide') { clearTimeout(this._ahTimer); this._ahPlayed = false; this._ahSeen = false; this._frame.classList.remove('show'); this._updateUi(); }
  }

  _autoload() {
    const src = this.getAttribute('src');
    const inline = this.querySelector('script[type="text/cue"]');
    const json = this.querySelector('script[type="application/cue-timeline+json"]');
    const assetTag = this.querySelector('script[type="application/cue-assets+json"]');
    if (assetTag && !this._assets) this._assets = JSON.parse(assetTag.textContent);
    let job;
    if (this._timeline) job = this.load(this._timeline);
    else if (src) job = this.load(src);
    else if (inline) job = this.load({ source: dedent(inline.textContent) });
    else if (json) job = this.load(JSON.parse(json.textContent));
    job?.catch(() => {}); // failures are reported through the 'error' event
  }

  // --- public API ------------------------------------------------------------------------------
  get src() { return this.getAttribute('src'); } set src(v) { v == null ? this.removeAttribute('src') : this.setAttribute('src', v); }
  get controls() { return this.hasAttribute('controls'); } set controls(v) { this.toggleAttribute('controls', !!v); }
  /** Opt-in (with `controls`): the bar stays hidden until playback starts or the pointer moves, fades out after a few idle seconds
   *  while playing (`autohide="3000"` sets the delay in ms; default 2000), returns on pointer movement or keyboard focus, and stays up while paused. */
  get autohide() { return this.hasAttribute('autohide'); } set autohide(v) { this.toggleAttribute('autohide', !!v); }
  get autoplay() { return this.hasAttribute('autoplay'); } set autoplay(v) { this.toggleAttribute('autoplay', !!v); }
  get loop() { return this.hasAttribute('loop'); } set loop(v) { this.toggleAttribute('loop', !!v); }
  /** The underlying CuePlayer (renderer), or null before a timeline is loaded. Used by the offline renderer. */
  get player() { return this._player; }
  get webaudio() { return this.hasAttribute('webaudio'); } set webaudio(v) { this.toggleAttribute('webaudio', !!v); }
  get muted() { return this.hasAttribute('muted'); } set muted(v) { this.toggleAttribute('muted', !!v); }
  get currentTime() { return this._player?.currentTime ?? 0; } set currentTime(t) { this.seek(t); }
  get duration() { return this._timeline?.composition.duration ?? 0; }
  get paused() { return !this._player?.playing; }
  get ended() { return !!this._player?.ended; }
  get volume() { return this._player?.volume ?? 1; } set volume(v) { this._player?.setVolume(v); this._vol = v; }
  /** The compiled timeline (see SPEC.md). Setting it loads it directly, with no parsing. */
  get timeline() { return this._timeline; } set timeline(tl) { tl ? this.load(tl).catch(() => {}) : this._teardown(); }
  /** Map of media path -> URL (blob:, data: or http) that overrides normal path resolution. */
  get assets() { return this._assets; } set assets(a) { this._assets = a; }
  /** Base URL for relative media paths when a timeline is supplied directly. */
  get baseUrl() { return this._baseUrl; } set baseUrl(u) { this._baseUrl = u; }

  /**
   * load(url) | load({source}) | load(timeline). Resolves once the timeline is ready.
   * Relative media paths resolve against the .cue URL, or the document base for inline source.
   */
  async load(input) {
    const gen = ++this._gen; this._loading = true;
    this._showMessage('Loading…', false);
    try {
      let timeline, base = this._baseUrl ?? document.baseURI;
      if (typeof input === 'string') {
        const url = new URL(input, document.baseURI);
        const res = await fetch(url);
        if (!res.ok) throw Object.assign(new Error(`Could not load ${url.href} (${res.status})`), { fatal: true });
        const text = await res.text();
        if (gen !== this._gen) return;
        timeline = await compileSource(text); base = url.href;
      } else if (input && typeof input.source === 'string') {
        timeline = await compileSource(input.source);
      } else timeline = input;
      if (gen !== this._gen) return;
      if (timeline?.format !== 'cue-timeline') throw new Error('Not a Cue timeline (expected format "cue-timeline")');
      if (!/^0\.[23]/.test(String(timeline.version))) throw new Error(`Unsupported timeline version ${timeline.version}`);
      const fresh = await this._resolveAssets(this._assets);
      if (gen !== this._gen) { fresh.urls.forEach(u => URL.revokeObjectURL(u)); return; }
      this._teardown(); // releases the previous load's blob URLs, so adopt ours afterwards
      this._blobs = fresh.urls; const assets = fresh.map;
      this._timeline = timeline;
      this._mount(timeline, base, assets);
      this._hideOverlay();
      this._updateUi();
      this.dispatchEvent(new CustomEvent('ready', { detail: { duration: this.duration, warnings: timeline.warnings } }));
      if (this.autoplay) this.play().catch(() => {});
    } catch (err) {
      if (gen === this._gen) this._fail(err);
      throw err;
    } finally { if (gen === this._gen) this._loading = false; }
  }

  async play() { if (this._player) await this._player.play(); }
  pause() { this._player?.pause(); }
  seek(t) { this._player?.seek(t); this._updateUi(); }

  // --- internals -------------------------------------------------------------------------------
  _mount(timeline, base, assets) {
    const p = this._player = new CuePlayer(this._stage, timeline, { baseUrl: base, assets, webAudio: this.hasAttribute('webaudio') });
    p.setMuted(this.muted); if (this._vol != null) p.setVolume(this._vol);
    const fwd = type => p.on(type, d => { this._updateUi(); this.dispatchEvent(new CustomEvent(type, { detail: d })); });
    ['play', 'pause', 'seeked', 'timeupdate', 'stalled', 'resumed'].forEach(fwd);
    this._stalled = false; p.on('stalled', () => { this._stalled = true; }); p.on('resumed', () => { this._stalled = false; });
    p.on('ended', d => {
      this._updateUi();
      this.dispatchEvent(new CustomEvent('ended', { detail: d }));
      if (this.loop) { p.seek(0); p.play(); }
    });
    p.on('mediaerror', d => this.dispatchEvent(new CustomEvent('error', { detail: { message: `Could not load media '${d.source}'${d.line ? ` (line ${d.line})` : ''}`, line: d.line, fatal: false } })));
    p.on('autoplayblocked', () => {
      p.pause();
      this._overlay.className = 'overlay'; this._overlay.hidden = false;
      this._overlay.innerHTML = '<span class="big">▶</span>';
      this._overlay.title = 'The browser blocked autoplay; click to play';
      this.dispatchEvent(new CustomEvent('autoplayblocked'));
    });
    this._seek.max = timeline.composition.duration;
  }

  async _resolveAssets(assets) {
    const map = assets ? {} : undefined, urls = [];
    for (const [k, v] of Object.entries(assets ?? {})) {
      if (/^data:/.test(v)) { // data URLs seek poorly in media elements; use blob URLs
        const url = URL.createObjectURL(await (await fetch(v)).blob());
        urls.push(url); map[k] = url;
      } else map[k] = v;
    }
    return { map, urls };
  }

  _teardown() {
    this._player?.destroy(); this._player = null;
    for (const u of this._blobs) URL.revokeObjectURL(u);
    this._blobs = [];
  }
  _fail(err) {
    this._showMessage(err.message, true);
    this.dispatchEvent(new CustomEvent('error', { detail: { message: err.message, line: err.line ?? null, fatal: true } }));
  }
  _showMessage(text, isError) {
    this._overlay.className = isError ? 'overlay error' : 'overlay'; this._overlay.hidden = false;
    this._overlay.textContent = text;
  }
  _hideOverlay() { this._overlay.hidden = true; }
  _updateUi() {
    if (!this._player) return;
    this._pp.textContent = this.paused ? '▶' : '❚❚';
    this._seek.value = this.currentTime;
    this._time.textContent = `${fmt(this.currentTime)} / ${fmt(this.duration)}`;
    this._ahSync();
  }
  // --- autohide --------------------------------------------------------------------------------
  _ahMs() { const n = parseInt(this.getAttribute('autohide'), 10); return n > 0 ? n : 2000; }
  _ahCanHide() { return !this.paused && !this._stalled && !this._bar.matches(':focus-within'); }
  _ahHide() { if (this.autohide && this._ahCanHide()) this._frame.classList.remove('show'); }
  _ahReveal() {
    if (!this.autohide) return;
    this._ahSeen = true; this._frame.classList.add('show');
    clearTimeout(this._ahTimer);
    if (this._ahCanHide()) this._ahTimer = setTimeout(() => this._ahHide(), this._ahMs());
  }
  /** Follow playback state: show when playback starts, and keep the bar up while paused, stalled or ended. */
  _ahSync() {
    if (!this.autohide) return;
    if (!this.paused && !this._stalled) { if (!this._ahPlayed) { this._ahPlayed = true; this._ahReveal(); } }
    else { this._ahPlayed = false; if (this._ahSeen) { clearTimeout(this._ahTimer); this._frame.classList.add('show'); } }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('cue-player')) customElements.define('cue-player', CuePlayerElement);
})();
