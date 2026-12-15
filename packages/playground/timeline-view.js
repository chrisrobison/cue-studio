// Qew Playground: compact, read-only timeline generated from a compiled Qew timeline (SPEC.md §5).
// Tracks as rows, clips as bars (start and length to scale), fades and crossfades as edge ramps, fade automation as a
// line under its clip, and a playhead you can click, drag or move with the arrow keys. Plain DOM, no dependencies.
// Full timeline *editing* belongs to Studio; this view only seeks.

export const TL_CSS = `
.tlv{display:grid;grid-template-columns:92px minmax(0,1fr);font:11.5px/1 system-ui,sans-serif;color:var(--fg2,#9da9b9);user-select:none;-webkit-user-select:none}
.tlv .names{padding-top:20px}
.tlv .nm{height:24px;display:flex;align-items:center;padding:0 8px 0 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-top:1px solid var(--edge,#313947)}
.tlv .nm small{opacity:.6;margin-left:5px}
.tlv .lanes{position:relative;touch-action:none;cursor:ew-resize;outline-offset:2px;border-radius:4px}
.tlv .ruler{position:relative;height:20px}
.tlv .tick{position:absolute;top:0;bottom:0;border-left:1px solid var(--edge,#313947);padding:3px 0 0 4px;font-size:10px;white-space:nowrap}
.tlv .lane{position:relative;height:24px;border-top:1px solid var(--edge,#313947)}
.tlv .clip{position:absolute;top:3px;bottom:3px;border-radius:4px;overflow:hidden;padding:0 5px;display:flex;align-items:center;font-size:11px;white-space:nowrap;color:#fff;min-width:2px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.16)}
.tlv .clip span{position:relative;overflow:hidden;text-overflow:ellipsis}
.tlv .clip.video{background:#35609c}.tlv .clip.audio{background:#3c7a54}.tlv .clip.image{background:#7a4b9c}.tlv .clip.text{background:#9b7424}
.tlv .clip i{position:absolute;top:0;bottom:0;pointer-events:none}
.tlv .clip i.in{left:0;background:linear-gradient(90deg,rgba(0,0,0,.6),transparent)}
.tlv .clip i.out{right:0;background:linear-gradient(270deg,rgba(0,0,0,.6),transparent)}
.tlv .clip i.x{background:repeating-linear-gradient(135deg,rgba(255,255,255,.4) 0 2px,transparent 2px 5px)}
.tlv .clip b{position:absolute;bottom:0;height:3px;background:#fff;opacity:.85;border-radius:2px;pointer-events:none}
.tlv .head{position:absolute;top:0;bottom:0;width:0;border-left:2px solid var(--accent,#e7b958);pointer-events:none;z-index:2}
.tlv .head::before{content:"";position:absolute;top:0;left:-6px;border:5px solid transparent;border-top:7px solid var(--accent,#e7b958);border-bottom:0}
.tlv .lanes:focus-visible{outline:2px solid var(--accent,#e7b958)}
.tlv .empty{grid-column:1/-1;padding:10px;opacity:.7}
@media (pointer:coarse){.tlv .nm,.tlv .lane{height:30px}.tlv .names{padding-top:24px}.tlv .ruler{height:24px}}
@media (prefers-reduced-motion:no-preference){.tlv .clip{transition:filter .15s}.tlv .clip:hover{filter:brightness(1.2)}}
`;

const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const tlFmt = s => s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${+s.toFixed(1)}s`;
const fileBase = p => String(p ?? '').split('/').pop();
const clipLabel = c => c.name ? c.name : c.type === 'text' ? `“${String(c.text ?? '').replace(/\s+/g, ' ')}”` : fileBase(c.source);

/** Mount a timeline view in `host`. `onSeek(t)` is called while the visitor clicks, drags or uses the keyboard. */
export function createTimelineView(host, { onSeek, label: aria = 'Timeline' } = {}) {
  const doc = host.ownerDocument;
  const root = doc.createElement('div'); root.className = 'tlv'; root.setAttribute('part', 'timeline');
  host.append(root);
  let tl = null, duration = 0, time = 0, head = null, lanes = null, ro = null, dragging = null;

  const seekFromEvent = e => {
    const r = lanes.getBoundingClientRect();
    onSeek?.(Math.min(duration, Math.max(0, (e.clientX - r.left) / r.width * duration)));
  };
  const onDown = e => { dragging = e.pointerId; lanes.setPointerCapture?.(e.pointerId); lanes.focus({ preventScroll: true }); seekFromEvent(e); };
  const onMove = e => { if (dragging === e.pointerId) seekFromEvent(e); };
  const onUp = e => { if (dragging === e.pointerId) { dragging = null; lanes.releasePointerCapture?.(e.pointerId); } };
  const onKey = e => {
    const step = e.shiftKey ? 5 : 1;
    const to = { ArrowLeft: time - step, ArrowDown: time - step, ArrowRight: time + step, ArrowUp: time + step, Home: 0, End: duration }[e.key];
    if (to == null) return;
    e.preventDefault(); onSeek?.(Math.min(duration, Math.max(0, to)));
  };

  function ticks() {
    const ruler = lanes?.querySelector('.ruler'); if (!ruler) return;
    const w = lanes.clientWidth || 600, step = STEPS.find(s => s / duration * w >= 56) ?? STEPS.at(-1);
    ruler.replaceChildren();
    for (let t = 0; t < duration - 1e-6; t += step) {
      const k = doc.createElement('div'); k.className = 'tick'; k.style.left = `${t / duration * 100}%`; k.textContent = tlFmt(t); ruler.append(k);
    }
  }

  function render(timeline) {
    tl = timeline; duration = timeline.composition.duration;
    root.replaceChildren();
    const rows = [...timeline.tracks].reverse(); // top layer first, like an editor
    if (!rows.length) { const e = doc.createElement('div'); e.className = 'empty'; e.textContent = 'No clips on screen yet.'; root.append(e); head = lanes = null; return; }
    const names = doc.createElement('div'); names.className = 'names';
    lanes = doc.createElement('div'); lanes.className = 'lanes'; lanes.tabIndex = 0;
    lanes.setAttribute('role', 'slider'); lanes.setAttribute('aria-label', `${aria}: playhead position`);
    lanes.setAttribute('aria-valuemin', '0'); lanes.setAttribute('aria-valuemax', String(+duration.toFixed(2)));
    const ruler = doc.createElement('div'); ruler.className = 'ruler'; lanes.append(ruler);
    for (const tr of rows) {
      const nm = doc.createElement('div'); nm.className = 'nm'; nm.title = `${tr.id} (layer ${tr.layer})`;
      nm.textContent = tr.id; if (tr.kind === 'audio') { const s = doc.createElement('small'); s.textContent = '♪'; nm.append(s); }
      names.append(nm);
      const lane = doc.createElement('div'); lane.className = 'lane'; lanes.append(lane);
      for (const c of timeline.clips) {
        if (c.track !== tr.id) continue;
        const len = c.end - c.start, el = doc.createElement('div');
        el.className = `clip ${c.type}`;
        el.style.left = `${c.start / duration * 100}%`; el.style.width = `${len / duration * 100}%`;
        el.title = `${c.type} ${clipLabel(c)}\n${c.start.toFixed(2)}s to ${c.end.toFixed(2)}s (${len.toFixed(2)}s) · line ${c.line}`;
        const s = doc.createElement('span'); s.textContent = clipLabel(c); el.append(s);
        for (const side of ['in', 'out']) {
          const tr2 = c.transitions?.[side]; if (!tr2) continue;
          const i = doc.createElement('i'); i.className = side + (tr2.type === 'crossfade' ? ' x' : '');
          i.style.width = `${Math.min(100, tr2.duration / len * 100)}%`; i.title = `${tr2.type} ${side} ${tr2.duration.toFixed(2)}s`; el.append(i);
        }
        for (const a of c.automation ?? []) {
          const b = doc.createElement('b'); b.style.left = `${(a.start - c.start) / len * 100}%`; b.style.width = `${Math.max(1, (a.end - a.start) / len * 100)}%`;
          b.title = `${a.property} to ${a.to} (${a.start.toFixed(2)}s to ${a.end.toFixed(2)}s)`; el.append(b);
        }
        lane.append(el);
      }
    }
    head = doc.createElement('div'); head.className = 'head'; lanes.append(head);
    root.append(names, lanes);
    lanes.addEventListener('pointerdown', onDown); lanes.addEventListener('pointermove', onMove);
    lanes.addEventListener('pointerup', onUp); lanes.addEventListener('pointercancel', onUp); lanes.addEventListener('keydown', onKey);
    ro?.disconnect();
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(ticks); ro.observe(lanes); }
    ticks(); setTime(time);
  }

  function setTime(t) {
    time = t;
    if (!head) return;
    head.style.left = `${Math.min(1, Math.max(0, t / duration)) * 100}%`;
    lanes.setAttribute('aria-valuenow', String(+t.toFixed(2))); lanes.setAttribute('aria-valuetext', `${tlFmt(t)} of ${tlFmt(duration)}`);
  }

  return { render, setTime, destroy() { ro?.disconnect(); root.remove(); tl = null; head = lanes = null; }, get element() { return root; } };
}
