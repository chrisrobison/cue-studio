// Syntax highlighting: Studio's editor tokenizer and the VS Code grammar must agree with the parser's vocabulary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { tokenizeLine, highlightHTML, BLOCKS, CLIPS, TOP, OPTIONS, CONSTANTS } from '../packages/studio/highlight.js';
import { APPLIES } from '../packages/core/parser.js';
import { chromePath, serve, launch } from './chrome.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const SKIP = !chromePath() ? 'Chrome not found (set CHROME_BIN)' : false;
const classes = line => Object.fromEntries(tokenizeLine(line).filter(t => t.s.trim()).map(t => [t.s, t.c]));

test('tokens always concatenate back to the original line', () => {
  for (const f of readdirSync(`${ROOT}examples`).filter(f => f.endsWith('.cue'))) {
    for (const line of readFileSync(`${ROOT}examples/${f}`, 'utf8').split('\n')) {
      assert.equal(tokenizeLine(line).map(t => t.s).join(''), line, `${f}: ${line}`);
    }
  }
});

test('classification', () => {
  assert.deepEqual(classes('  text "HI # there" on track title position 50% 34% color #fff # note'), {
    text: 'cmd', '"HI # there"': 'str', on: 'opt', track: 'minor', title: 'name', position: 'opt', '50%': 'num', '34%': 'num', color: 'opt', '#fff': 'color', '# note': 'comment' });
  assert.equal(classes('every 32 bars')['32'], 'time');
  assert.equal(classes('at intro.end - 1s')['intro.end'], 'ref');
  assert.equal(classes('after intro + 2s').intro, 'name');
  assert.equal(classes('fade music to 0.2 over 800ms').music, 'name');
  assert.equal(classes('size 1920x1080')['1920x1080'], 'num');
  assert.equal(classes('    size 72').size, 'kw');
  assert.ok(tokenizeLine('\ttext "a"').some(t => t.c === 'err'), 'a tab is flagged');
  assert.equal(highlightHTML('text "<b>"'), '<span class="t-cmd">text</span> <span class="t-str">"&lt;b&gt;"</span>\n');
});

test('the vocabulary covers every parser option', () => {
  for (const o of [...Object.keys(APPLIES), 'on', 'as', 'duration', 'fade', 'crossfade']) assert.ok(OPTIONS.includes(o), `option ${o}`);
});

test('the VS Code grammar uses the same vocabulary', () => {
  const g = JSON.parse(readFileSync(`${ROOT}editors/vscode/syntaxes/cue.tmLanguage.json`, 'utf8')).repository;
  const words = re => new Set(re.match(/\(([\w|-]+)\)/)?.[1].split('|'));
  const same = (rule, list) => assert.deepEqual([...words(rule.match)].sort(), [...list].sort());
  same(g.block, BLOCKS); same(g.clip, CLIPS); same(g.toplevel, TOP); same(g.option, OPTIONS); same(g.constant, CONSTANTS);
  const pkg = JSON.parse(readFileSync(`${ROOT}editors/vscode/package.json`, 'utf8'));
  for (const p of [pkg.contributes.grammars[0].path, pkg.contributes.snippets[0].path, pkg.contributes.languages[0].configuration]) {
    assert.doesNotThrow(() => JSON.parse(readFileSync(`${ROOT}editors/vscode/${p}`, 'utf8')), p);
  }
  // every grammar regex compiles (Oniguruma is close enough to JS for these; \\h-style features are not used)
  const walk = o => { for (const [k, v] of Object.entries(o)) { if (['match', 'begin', 'end'].includes(k)) new RegExp(v); else if (v && typeof v === 'object') walk(v); } };
  walk(g);
  // and the grammar matches what the parser would call a comment, a time, and a colour
  assert.match('x # hi', new RegExp(g.comment.match)); assert.doesNotMatch('color #fff', new RegExp(g.comment.match));
  assert.match('4 bars', new RegExp(g.time.match)); assert.match('1.5s', new RegExp(g.time.match)); assert.doesNotMatch('a1s', new RegExp(g.time.match));
});

test('Studio editor highlights and stays aligned', { skip: SKIP, timeout: 120_000 }, async t => {
  const server = await serve(ROOT), chrome = await launch();
  t.after(async () => { await chrome.close(); server.close(); });
  const page = await chrome.page(`${server.url}/packages/studio/index.html`);
  await page.viewport(1500, 1000);
  await page.eval(`new Promise(r => { const f = () => window.cueStudio?.player.duration ? r() : setTimeout(f, 100); f(); })`);
  // programmatic value changes (examples, undo, timeline edits) must re-highlight
  await page.eval(`document.querySelector('#editor').value = 'show "x"\\nduration 4s\\nat 0s\\n  text "hi" duration 2s # c'`);
  const r = await page.eval(`(() => {
    const ta = document.querySelector('#editor'), code = document.querySelector('.edhl code');
    const cls = c => [...code.querySelectorAll('.t-' + c)].map(e => e.textContent);
    ta.scrollTop = 0;
    const lh = parseFloat(getComputedStyle(ta).lineHeight), a = code.getBoundingClientRect(), b = ta.getBoundingClientRect();
    return { cmd: cls('cmd'), str: cls('str'), time: cls('time'), comment: cls('comment'), lh, dx: a.left - b.left, dy: a.top - b.top, color: getComputedStyle(ta).color };
  })()`);
  assert.deepEqual(r.cmd, ['text']); assert.deepEqual(r.str, ['"x"', '"hi"']); assert.deepEqual(r.time, ['4s', '0s', '2s']); assert.deepEqual(r.comment, ['# c']);
  assert.equal(r.dx, 0); assert.equal(r.dy, 0);
  assert.match(r.color, /rgba\(0, 0, 0, 0\)|transparent/);
});
