// Cue Studio: source editor, compile, preview (<cue-player>), transport controls, timeline inspector, export.
// All timeline logic comes from Cue Core and all playback from the shared runtime; this file is UI only.
import { parse, compileTimeline, evaluate } from '../core/index.js';
import '../runtime/cue-player.js';
import { collectSources, assetPaths, rewriteSources, mimeOf } from '../export/assets.js';
import { bundleRuntime } from '../export/bundle.js';
import { buildHtml } from '../export/html.js';
import { zip } from '../export/zip.js';

const $ = s => document.querySelector(s);
const editor = $('#editor');
const EXAMPLES = ['first-cue.cue', 'titles-and-overlays.cue', 'midnight-frequencies-v0.1.cue'];
const fmt = n => `${Math.floor(n / 60)}:${(n % 60).toFixed(1).padStart(4, '0')}`;
const num = n => +n.toFixed(2);

let timeline = null, baseUrl = new URL('../../examples/', import.meta.url).href, wantTime = 0;
const localMedia = new Map(); // file name -> File
let blobUrls = {};
const mediaErrors = new Set();

const player = document.createElement('cue-player');
$('#preview').append(player);

// --- messages ------------------------------------------------------------------------------------
function msg(text, error = false) { $('#message').textContent = text; $('#message').classList.toggle('error', error); }
function problems(list) {
  const box = $('#problems');
  box.hidden = !list.length;
  box.replaceChildren(...list.map(p => {
    const d = document.createElement('div');
    d.className = p.kind; d.textContent = `${p.line ? `Line ${p.line}: ` : ''}${p.text}`;
    if (p.line) d.onclick = () => gotoLine(p.line);
    return d;
  }));
}
function gotoLine(n) {
  const lines = editor.value.split('\n');
  const start = lines.slice(0, n - 1).join('\n').length + (n > 1 ? 1 : 0);
  editor.focus(); editor.setSelectionRange(start, start + (lines[n - 1]?.length ?? 0));
  editor.scrollTop = Math.max(0, (n - 4) * 20.8);
}

// --- compile ---------------------------------------------------------------------------------------
function compile() {
  mediaErrors.clear();
  try {
    const doc = parse(editor.value);
    timeline = compileTimeline(doc, { seed: doc.seed === 'daily' ? undefined : 'studio' });
  } catch (e) {
    msg(e.message, true);
    problems([{ kind: 'err', line: e.line, text: e.detail ?? e.message }]);
    return false;
  }
  problems(timeline.warnings.map(w => ({ kind: 'warn', line: w.line, text: w.message })));
  loadPlayer();
  $('#showname').textContent = timeline.composition.title;
  const n = timeline.clips.length;
  $('#summary').textContent = `${n} clip${n === 1 ? '' : 's'} · ${timeline.tracks.length} tracks · ${num(timeline.composition.duration)}s · ${timeline.composition.width}×${timeline.composition.height}`;
  msg(timeline.warnings.length ? `Compiled with ${timeline.warnings.length} warning(s)` : 'Compiled ✓');
  renderInspector();
  return true;
}
function loadPlayer() {
  wantTime = Math.min(player.currentTime, timeline.composition.duration);
  player.baseUrl = baseUrl;
  player.assets = Object.keys(blobUrls).length ? blobUrls : null;
  player.timeline = timeline;
}

// --- player wiring ---------------------------------------------------------------------------------
player.addEventListener('ready', () => {
  $('#seek').max = timeline.composition.duration;
  for (const id of ['play', 'restart', 'seek']) $('#' + id).disabled = false;
  if (wantTime) player.seek(wantTime);
  refresh();
});
player.addEventListener('error', e => {
  const d = e.detail;
  if (d.fatal) { msg(d.message, true); return; }
  if (mediaErrors.has(d.message)) return;
  mediaErrors.add(d.message);
  const box = $('#problems'); box.hidden = false;
  const div = document.createElement('div'); div.className = 'err'; div.textContent = d.message;
  if (d.line) div.onclick = () => gotoLine(d.line);
  box.append(div);
});
for (const t of ['timeupdate', 'play', 'pause', 'ended', 'seeked']) player.addEventListener(t, refresh);

function refresh() {
  if (!timeline) return;
  const t = player.currentTime;
  $('#seek').value = t;
  $('#clock').textContent = `${fmt(t)} / ${fmt(timeline.composition.duration)}`;
  $('#play').textContent = player.paused ? '▶ Play' : '❚❚ Pause';
  $('#playstate').textContent = player.ended ? 'Ended' : player.paused ? 'Paused' : 'Playing';
  for (const n of document.querySelectorAll('.playhead')) n.style.left = `${t / timeline.composition.duration * 100}%`;
  const layers = evaluate(timeline, t).layers;
  $('#detail').replaceChildren(...(layers.length ? layers : [null]).map(l => {
    const d = document.createElement('div');
    d.innerHTML = l ? '' : 'No active clips';
    if (l) {
      const b = document.createElement('b'); b.textContent = l.track;
      const what = l.type === 'text' ? `“${l.text}”` : l.source;
      d.append(b, ` · ${l.type} · ${what} · opacity ${Math.round(l.opacity * 100)}%${l.type === 'image' || l.type === 'text' || l.type === 'scene' ? '' : ` · volume ${Math.round(l.volume * 100)}%`} · ${fmt(l.localTime)} in`);
    }
    return d;
  }));
}

$('#play').onclick = async () => { if (player.paused) { await player.play(); } else player.pause(); };
$('#restart').onclick = () => player.seek(0);
$('#seek').oninput = e => player.seek(+e.target.value);

// --- timeline inspector ----------------------------------------------------------------------------
function renderInspector() {
  const root = $('#timeline'), D = timeline.composition.duration;
  root.replaceChildren();
  const pct = v => `${v / D * 100}%`;
  const ruler = document.createElement('div'); ruler.className = 'ruler';
  const ticks = document.createElement('div'); ticks.className = 'ticks';
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(s => D / s <= 12) ?? 600;
  for (let s = 0; s <= D + 1e-9; s += step) { const t = document.createElement('span'); t.style.left = pct(s); t.textContent = `${s}s`; ticks.append(t); }
  ruler.append(document.createElement('span'), ticks);
  root.append(ruler);

  for (const track of [...timeline.tracks].reverse()) { // top layer first, like a compositor
    const clips = timeline.clips.filter(c => c.track === track.id);
    const lanes = [];
    const lane = new Map();
    for (const c of clips) { // greedy lane assignment so overlapping clips (crossfades) don't hide each other
      let i = lanes.findIndex(end => end <= c.start + 1e-9);
      if (i < 0) { i = lanes.length; lanes.push(0); }
      lanes[i] = c.end; lane.set(c, i);
    }
    const row = document.createElement('div'); row.className = 'trow';
    const label = document.createElement('span'); label.textContent = track.id;
    const sub = document.createElement('small'); sub.textContent = `${track.kind} · layer ${track.layer}`; label.append(sub);
    const bar = document.createElement('div'); bar.className = 'bar';
    bar.style.height = `${Math.max(1, lanes.length) * 25 + 2}px`;
    bar.onclick = e => { const r = bar.getBoundingClientRect(); player.seek((e.clientX - r.left) / r.width * D); };
    for (const c of clips) {
      const el = document.createElement('div');
      el.className = `clip ${c.type}`;
      el.style.left = pct(c.start); el.style.width = pct(c.end - c.start); el.style.top = `${lane.get(c) * 25 + 2}px`;
      const what = c.type === 'text' ? c.text : c.source?.split('/').pop();
      const lbl = document.createElement('span'); lbl.textContent = `${what} · ${num(c.end - c.start)}s`;
      el.title = [`line ${c.line}`, `${c.type} ${what}`, `${num(c.start)}s → ${num(c.end)}s (${num(c.end - c.start)}s)`,
        c.transitions.in && `in: ${c.transitions.in.type} ${num(c.transitions.in.duration)}s`,
        c.transitions.out && `out: ${c.transitions.out.type} ${num(c.transitions.out.duration)}s`,
        ...c.automation.map(a => `${a.property} → ${a.to} over ${num(a.end - a.start)}s from ${num(a.start)}s`)].filter(Boolean).join('\n');
      for (const [k, tr] of Object.entries(c.transitions)) {
        if (!tr) continue;
        const d = document.createElement('div'); d.className = `tr ${k} ${tr.type}`; d.style.width = `${Math.min(100, tr.duration / (c.end - c.start) * 100)}%`;
        el.append(d);
      }
      for (const a of c.automation) {
        const d = document.createElement('div'); d.className = 'auto';
        d.style.left = `${(a.start - c.start) / (c.end - c.start) * 100}%`; d.style.width = `${Math.min(a.end, c.end) - a.start > 0 ? (Math.min(a.end, c.end) - a.start) / (c.end - c.start) * 100 : 0}%`;
        el.append(d);
      }
      el.append(lbl); bar.append(el);
    }
    for (let i = 0; i + 1 < clips.length; i++) { // outline overlaps
      const a = clips[i], b = clips[i + 1];
      if (b.start < a.end) {
        const o = document.createElement('div'); o.className = 'overlap';
        o.style.left = pct(b.start); o.style.width = pct(a.end - b.start); o.style.top = '2px';
        o.title = `overlap ${num(a.end - b.start)}s`; bar.append(o);
      }
    }
    const needle = document.createElement('div'); needle.className = 'playhead'; bar.append(needle);
    row.append(label, bar); root.append(row);
  }
  refresh();
}

// --- files ---------------------------------------------------------------------------------------------
function setSource(text, base) { editor.value = text; baseUrl = base; compile(); }
async function loadExample(name) {
  try {
    const url = new URL(`../../examples/${name}`, import.meta.url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status}`);
    setSource(await res.text(), new URL('./', url).href);
  } catch (e) { msg(`Could not load example ${name}: ${e.message}${location.protocol === 'file:' ? ' (serve this folder over http, e.g. python3 -m http.server)' : ''}`, true); }
}
$('#examples').append(...EXAMPLES.map(n => Object.assign(document.createElement('option'), { value: n, textContent: n.replace('.cue', '') })));
$('#examples').onchange = e => loadExample(e.target.value);
$('#compile').onclick = compile;
editor.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); compile(); } });
$('#open').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  baseUrl = location.href; setSource(await f.text(), location.href);
  msg('Opened. Use “Add media” for local files the script references.');
};
$('#media').onchange = e => {
  for (const f of e.target.files) localMedia.set(f.name, f);
  for (const u of Object.values(blobUrls)) URL.revokeObjectURL(u);
  blobUrls = Object.fromEntries([...localMedia].map(([n, f]) => [n, URL.createObjectURL(f)]));
  $('#mediacount').textContent = `(${localMedia.size})`;
  if (timeline) compile();
};
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
$('#save').onclick = () => download(`${slug()}.cue`, editor.value, 'text/plain');
const slug = () => (timeline?.composition.title || 'presentation').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'presentation';

// --- export ----------------------------------------------------------------------------------------------
async function fetchAsset(source) {
  const local = localMedia.get(source) ?? localMedia.get(source.split('/').pop());
  if (local) return new Uint8Array(await local.arrayBuffer());
  const res = await fetch(new URL(source, baseUrl));
  if (!res.ok) throw new Error(`${source}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}
const toDataUrl = (bytes, mime) => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(new Blob([bytes], { type: mime }));
});
async function exportHtml(mode) {
  document.querySelector('.menu').open = false;
  if (!compile()) return;
  msg('Exporting…');
  try {
    const runtime = await bundleRuntime(p => fetch(new URL(`../${p}`, import.meta.url)).then(r => { if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.text(); }));
    const sources = collectSources(timeline).map(s => s.source);
    const bytes = new Map(), failed = [];
    await Promise.all(sources.map(async s => { try { bytes.set(s, await fetchAsset(s)); } catch (e) { failed.push(e.message); } }));
    if (failed.length) throw new Error(`missing media: ${failed.join('; ')}. Use “Add media” or fix the path.`);
    if (mode === 'single') {
      const assets = {};
      for (const s of sources) assets[s] = await toDataUrl(bytes.get(s), mimeOf(s));
      download(`${slug()}.html`, buildHtml({ timeline, assets, runtime }), 'text/html');
    } else {
      const map = assetPaths(sources, 'assets');
      const files = [{ name: 'index.html', data: new TextEncoder().encode(buildHtml({ timeline: rewriteSources(timeline, map), runtime })) }];
      for (const s of sources) files.push({ name: map[s], data: bytes.get(s) });
      download(`${slug()}.zip`, zip(files), 'application/zip');
    }
    msg('Exported ✓');
  } catch (e) { msg(`Export failed: ${e.message}`, true); }
}
$('#export-single').onclick = () => exportHtml('single');
$('#export-zip').onclick = () => exportHtml('zip');

// Test hook: lets browser tests drive Studio without synthesizing clicks.
window.cueStudio = { player, compile, get timeline() { return timeline; } };
loadExample(EXAMPLES[0]);
