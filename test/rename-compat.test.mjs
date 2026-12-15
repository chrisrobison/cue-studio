// The project was renamed Cue -> Qew. What was written before the rename must keep working.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFragment } from '../packages/playground/share.js';
import { compileTimeline, TIMELINE_FORMAT } from '../packages/core/index.js';
import { chromePath, serve, launch } from './chrome.mjs';

const ROOT = new URL('..', import.meta.url).pathname;

test('new timelines are written as qew-timeline', () => {
  assert.equal(TIMELINE_FORMAT, 'qew-timeline');
  assert.equal(compileTimeline('duration 2s\nat 0s\n  text "x" duration 1s').format, 'qew-timeline');
});

test('share links: #qew= is current, #cue= (from before the rename) is still read', () => {
  assert.equal(parseFragment('#pg=a&qew=z.AAA&base=b').enc, 'z.AAA');
  const old = parseFragment('#pg=a&cue=z.BBB&base=b');
  assert.equal(old.enc, 'z.BBB'); assert.equal(old.pg, 'a');
});

test('<qew-player> plays a timeline whose format is the old "cue-timeline"', { skip: !chromePath() && 'Chrome not found', timeout: 60_000 }, async t => {
  const server = await serve(ROOT), chrome = await launch();
  t.after(async () => { await chrome.close(); server.close(); });
  const page = await chrome.page(`${server.url}/examples/embed.html`);
  const r = await page.eval(`(async () => {
    await import('/packages/runtime/qew-player.js');
    const tl = { format: 'cue-timeline', version: '0.4', composition: { title: 'old', width: 320, height: 180, fps: 30, duration: 2, bpm: 85 }, tracks: [], clips: [], warnings: [] };
    const out = {};
    for (const [k, format] of [['old', 'cue-timeline'], ['new', 'qew-timeline'], ['bad', 'something-else']]) {
      const p = document.createElement('qew-player'); document.body.append(p);
      out[k] = await new Promise(ok => { p.addEventListener('ready', () => ok('ready'), { once: true }); p.addEventListener('error', e => ok(e.detail.message), { once: true }); p.timeline = { ...tl, format }; });
    }
    return out;
  })()`);
  assert.equal(r.old, 'ready'); assert.equal(r.new, 'ready');
  assert.match(r.bad, /Not a Qew timeline/);
});
