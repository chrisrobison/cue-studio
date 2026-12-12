// Cue: compatibility facade. The implementation lives in ./core/; import that in new code.
// Kept so v0.1 consumers (`import {parse,compile,stateAt,seconds,pick,example} from './cue.js'`) keep working.
import { buildTimeline } from './timeline.js';
import { evaluate } from './evaluator.js';
export * from './index.js';

const cache = new WeakMap();
/** v0.1 API: state at time t from a compiled event list. Thin adapter over the timeline evaluator. */
export function stateAt(events, t, doc) {
  let tl = cache.get(events);
  if (!tl) {
    const duration = events.doc?.duration ?? Math.max(120, ...events.map(e => e.start + (e.span ?? e.duration ?? 0)));
    tl = buildTimeline(events, doc ?? events.doc ?? { duration, title: '', bpm: 85, key: 'Am', width: 1920, height: 1080, fps: 30, tracks: {} });
    cache.set(events, tl);
  }
  const stopped = tl.composition.stopAt != null && t >= tl.composition.stopAt;
  const s = evaluate(tl, Math.min(t, tl.composition.duration - 1e-9));
  return { layers: stopped ? [] : s.layers.map(l => ({ ...l, op: l.type === 'audio' ? 'play' : l.type === 'text' ? 'text' : 'background' })), stopped };
}

export const example=`# Cue v0.1 — edit this and click Compile\nshow "Midnight Frequencies"\nbpm 85\nkey Am\nduration 120s\nseed fixed\n\npool drums\n  "drums/dusty-break"\n  "drums/sidewalk-groove"\n  "drums/tape-loop"\n\npool bass\n  "bass/warm-pocket"\n  "bass/roundabout"\n  "bass/deep-walk"\n\npool keys\n  "keys/rhodes-dream"\n  "keys/soft-chords"\n  "keys/night-piano"\n\npool scenes\n  "city-lights"\n  "rainy-window"\n  "retro-grid"\n\nevery 32 bars\n  background choose scenes on track background fade 2s\n  play choose drums on track drums volume 0.34 loop\n  play choose bass on track bass volume 0.28 loop\n  at 8 bars\n    play choose keys on track keys volume 0.20 loop\n  at 24 bars\n    fade keys to 0 over 4 bars\n  at 28 bars\n    fade bass to 0 over 4 bars\n\nat 2s\n  text "MIDNIGHT FREQUENCIES" position center size 68 color "#f1d9aa" fade in 2s\n`;
