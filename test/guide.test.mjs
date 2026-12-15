// Every complete example in GUIDE.md (```qew fences) must compile without errors or warnings, so the guide cannot rot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileTimeline } from '../packages/core/index.js';

const md = readFileSync(new URL('../GUIDE.md', import.meta.url), 'utf8');
const blocks = [...md.matchAll(/```qew\n([\s\S]*?)```/g)].map(m => m[1]);

test('GUIDE.md examples compile cleanly', () => {
  assert.ok(blocks.length >= 8, 'the guide has runnable examples');
  for (const src of blocks) {
    const t = compileTimeline(src);
    assert.deepEqual(t.warnings, [], src);
  }
});

test('GUIDE.md quotes the real error messages', () => {
  const bad = { 'use spaces, not tabs': 'show "x"\nat 0s\n\ttext "a"', "expected a duration after 'duration'": 'show "x"\nat 0s\n  text "a" duration 2',
    "unknown option 'colour' for 'text'": 'show "x"\nat 0s\n  text "a" colour red', "'volume' does not apply to text": 'show "x"\nat 0s\n  text "a" volume 1',
    "unknown instruction 'play'": 'show "x"\nat 0s\n  play "a.mp3"', "unknown event 'intro'": 'show "x"\nafter intro\n  text "a"', "duplicate 'duration'": 'show "x"\nat 0s\n  text "a" duration 1s duration 2s' };
  for (const [msg, src] of Object.entries(bad)) {
    assert.ok(md.includes(msg), `guide mentions: ${msg}`);
    assert.throws(() => compileTimeline(src), e => e.message.endsWith(msg), msg);
  }
});
