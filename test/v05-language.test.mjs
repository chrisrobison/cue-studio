import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, compileTimeline, evaluate } from '../packages/core/index.js';
import { loadDocument, compileProject } from '../packages/loader/loader.js';
import { compileFile } from '../packages/loader/node.js';

const tl = (src, opts) => compileTimeline(`duration 60s\n${src}`, opts);
const mem = files => ({ read: async p => { if (!(p in files)) throw Object.assign(new Error('nope'), { code: 'ENOENT' }); return files[p]; } });

// --- const / param / var ----------------------------------------------------------------------------------
test('const values substitute as typed values; nested namespaces and objects resolve', () => {
  const t = tl(`const navy "#08204a"
const brand
  name "NEWS 24"
  size 48
const size.big 72
at 0s
  text $brand.name color $navy size $brand.size duration 5s
  text "Big" on track b size $size.big duration 5s`);
  const [a, b] = t.clips;
  assert.equal(a.text, 'NEWS 24'); assert.equal(a.props.color, '#08204a'); assert.equal(a.props.size, 48);
  assert.equal(b.props.size, 72);
});
test('values cannot change the structure of the line they land in', () => {
  const t = tl(`const evil "x\\" size 999 duration 1s"
at 0s
  text $evil duration 5s`);
  assert.equal(t.clips[0].text, 'x" size 999 duration 1s');
  assert.equal(t.clips[0].props.size, 48);
  assert.equal(t.clips[0].end, 5);
});
test('interpolation in strings, with $${ as an escape', () => {
  const t = tl(`const who "Ada"
param n 3
at 0s
  text "Hi \${who}, \${n} left, cost $\${x}" duration 1s`);
  assert.equal(t.clips[0].text, 'Hi Ada, 3 left, cost ${x}');
});
test('param defaults, overrides, and type checking', () => {
  const src = 'param title "Default"\nparam size 40\nat 0s\n  text $title size $size duration 2s';
  assert.equal(tl(src).clips[0].text, 'Default');
  assert.equal(tl(src, { params: { title: 'Mine', size: 60 } }).clips[0].props.size, 60);
  assert.throws(() => tl(src, { params: { size: 'big' } }), /parameter 'size' expects number, got string/);
  assert.throws(() => tl(src, { params: { nope: 1 } }), /unknown parameter 'nope'/);
  assert.throws(() => tl('param needed\nat 0s\n  text $needed duration 1s'), /Line 2: parameter 'needed' has no default/);
  assert.equal(tl('param needed\nat 0s\n  text $needed duration 1s', { params: { needed: 'ok' } }).clips[0].text, 'ok');
});
test('undefined and circular references are reported with lines', () => {
  assert.throws(() => tl('at 0s\n  text $missing duration 1s'), /Line 3: undefined reference '\$missing'/);
  assert.throws(() => tl('const a $b\nconst b $a\nat 0s\n  text $a duration 1s'), /Line \d: circular reference: [ab] → [ab] → [ab]/);
  assert.throws(() => tl('const o\n  k 1\nat 0s\n  text $o.zip duration 1s'), /has no member 'zip'/);
  assert.throws(() => tl('const story "a"\nconst story.title "b"\nat 0s\n  text "x" duration 1s'), /conflicts with 'story'/);
  assert.throws(() => tl('const a 1\nconst a 2\nat 0s\n  text "x" duration 1s'), /Line 3: duplicate const 'a'/);
});
test('runtime variables become bindings with initial values; constants cannot depend on them', () => {
  const t = tl(`var story.title "Top story"
var story.category "LOCAL"
var headlines
  "One"
  "Two"
at 0s
  text $story.title duration 5s
  text "\${story.category}: \${story.title}" on track b duration 5s`);
  assert.deepEqual(t.variables['story.title'], { value: 'Top story', type: 'string' });
  assert.deepEqual(t.variables.headlines, { value: ['One', 'Two'], type: 'array' });
  assert.equal(t.clips[0].text, 'Top story');
  assert.deepEqual(t.clips[0].bind, [{ var: 'story.title' }]);
  assert.equal(t.clips[1].text, 'LOCAL: Top story');
  assert.throws(() => tl('var v "x"\nconst c $v\nat 0s\n  text "x" duration 1s'), /runtime variable/);
  assert.throws(() => tl('var v "x"\nat 0s\n  text "y" color $v duration 1s'), /only text content can bind/);
});
test('evaluate(timeline, t, context): same inputs give equal results; variables are an explicit input', () => {
  const t = tl('var s "A"\nat 0s\n  text "[${s}]" duration 5s');
  const a = evaluate(t, 1), b = evaluate(t, 1);
  assert.deepEqual(a, b);
  assert.equal(a.layers[0].text, '[A]');
  const c = evaluate(t, 1, { variables: { s: 'B' } });
  assert.equal(c.layers[0].text, '[B]');
  assert.equal(evaluate(t, 1).layers[0].text, '[A]', 'context does not leak between calls');
  assert.equal(evaluate(t, 4, { variables: { s: 'B' } }).layers[0].text, evaluate(t, 1, { variables: { s: 'B' } }).layers[0].text, 'seeking does not change the text');
});
test('v0.4 sources compile as before (no variables, no bindings)', () => {
  const t = tl('at 0s\n  text "plain" duration 1s');
  assert.deepEqual(t.variables, {});
  assert.equal(t.clips[0].bind, undefined);
});

// --- sequences --------------------------------------------------------------------------------------------
test('sequences: parameters, local time origin, named instances, no cross-instance mutation', () => {
  const t = tl(`sequence lower-third(name, role)
  at 0s
    text $name on track name position 20% 80% duration 5s as who
    text $role on track role duration 5s
    at 1s
      text "late" on track extra duration 1s

at 5s
  use lower-third("Christopher Robison", "Host")
at 30s
  use lower-third("Otis", "Executive Producer") as second
at 45s
  use lower-third("Jane Smith", "Reporter") as reporter`);
  const by = (text) => t.clips.find(c => c.text === text);
  assert.equal(by('Christopher Robison').start, 5);
  assert.equal(by('Otis').start, 30);
  assert.equal(by('Jane Smith').start, 45);
  assert.equal(by('late').start, 6);
  assert.equal(by('Otis').name, 'second.who');
  assert.equal(by('Jane Smith').name, 'reporter.who');
  assert.match(by('Christopher Robison').name, /^lower-third#1\.who$/);
});
test('sequence errors: arity, unknown sequence, recursion', () => {
  assert.throws(() => tl('sequence s(a)\n  at 0s\n    text $a duration 1s\nat 0s\n  use s()'), /takes 1 argument/);
  assert.throws(() => tl('at 0s\n  use nope(1)'), /Line 3: unknown sequence 'nope'/);
  assert.throws(() => tl('sequence s()\n  at 0s\n    use s()\nat 0s\n  use s()'), /nested too deeply/);
});
test('relative timing works inside sequences and names are qualified per instance', () => {
  const t = tl(`sequence s(label)
  at 0s
    text $label on track a duration 2s as first
  after first
    text "then" on track b duration 1s

at 10s
  use s("x") as one
at 20s
  use s("y") as two`);
  assert.deepEqual(t.clips.filter(c => c.text === 'then').map(c => c.start), [12, 22]);
});

// --- includes ---------------------------------------------------------------------------------------------
const MAIN = `include "branding.qew"
include "overlays/ticker.qew" as ticker
include "overlays/clock.qew" as clock
show "Modular"
duration 30s
at 0s
  display ticker
  display clock
  text "Hello" color $navy duration 5s`;
const FILES = {
  'main.qew': MAIN,
  'branding.qew': 'const navy "#08204a"\nconst red "#cc2026"',
  'overlays/ticker.qew': 'param speed 120\nvar headlines\n  "A"\n  "B"\nat 0s\n  text "tick ${speed}" on track strip position bottom duration 10s as strip\n  image "media/ticker.png" duration 10s',
  'overlays/clock.qew': 'var time "12:00"\nat 0s\n  text $time duration 10s\n  image "../media/clock.png" duration 10s on track faces',
};
test('includes: definitions import, components namespace tracks/vars/names, media resolve relative to the declaring file', async () => {
  const { timeline, files } = await compileProject('main.qew', mem(FILES));
  assert.deepEqual(files.sort(), ['branding.qew', 'main.qew', 'overlays/clock.qew', 'overlays/ticker.qew']);
  assert.equal(timeline.clips.find(c => c.text === 'Hello').props.color, '#08204a');
  assert.deepEqual(Object.keys(timeline.variables).sort(), ['clock.time', 'ticker.headlines']);
  const strip = timeline.clips.find(c => c.text === 'tick 120');
  assert.equal(strip.track, 'ticker.strip'); assert.equal(strip.name, 'ticker.strip'); assert.equal(strip.file, 'overlays/ticker.qew');
  assert.deepEqual(timeline.clips.filter(c => c.type === 'image').map(c => c.source).sort(), ['media/clock.png', 'overlays/media/ticker.png']);
  assert.ok(timeline.clips.find(c => c.type === 'image' && c.source === 'media/clock.png').track === 'clock.faces');
  assert.ok(evaluate(timeline, 1).layers.some(l => l.text === '12:00'));
});
test('the same component can be instantiated repeatedly with different parameters', async () => {
  const files = { ...FILES, 'main.qew': `include "overlays/ticker.qew" as ticker\nduration 30s\nat 0s\n  display ticker as top\n    param speed 200\n  display ticker as bottom\n    param speed 50` };
  const { timeline } = await compileProject('main.qew', mem(files));
  assert.deepEqual(timeline.clips.filter(c => c.type === 'text').map(c => c.text).sort(), ['tick 200', 'tick 50']);
  assert.deepEqual(Object.keys(timeline.variables).sort(), ['bottom.headlines', 'top.headlines']);
  await assert.rejects(compileProject('main.qew', mem({ ...files, 'main.qew': files['main.qew'].replace('as top', '').replace('as bottom', '') })), /already exists/);
  await assert.rejects(compileProject('main.qew', mem({ ...files, 'main.qew': files['main.qew'].replace('param speed 200', 'param speed "fast"') })), /overlays\/ticker\.qew: Line 1: parameter 'speed' expects number|expects number, got string/);
});
test('namespaces isolate components from each other and from the includer', async () => {
  const files = {
    'main.qew': 'include "a.qew" as a\ninclude "b.qew" as b\nduration 10s\nat 0s\n  display a\n  display b',
    'a.qew': 'const color "red"\nat 0s\n  text "A" color $color duration 2s',
    'b.qew': 'at 0s\n  text "B" color $color duration 2s',
  };
  await assert.rejects(compileProject('main.qew', mem(files)), /b\.qew: Line 3: undefined reference '\$color'|b\.qew: Line 2: undefined reference/);
  files['b.qew'] = 'const color "blue"\nat 0s\n  text "B" color $color duration 2s';
  const { timeline } = await compileProject('main.qew', mem(files));
  assert.deepEqual(timeline.clips.map(c => [c.text, c.props.color]).sort(), [['A', 'red'], ['B', 'blue']]);
  assert.deepEqual(timeline.clips.map(c => c.track).sort(), ['a.text', 'b.text']);
});
test('sequences in included files; $ns.CONST access', async () => {
  const files = {
    'main.qew': 'include "lib/thirds.qew" as lib\nduration 20s\nat 2s\n  use lib.third("Ada") \n  text $lib.accent color $lib.accent duration 1s on track x',
    'lib/thirds.qew': 'const accent "#ff0000"\nsequence third(who)\n  at 0s\n    text $who color $accent duration 3s\n    image "face.png" duration 3s',
  };
  const { timeline } = await compileProject('main.qew', mem(files));
  assert.equal(timeline.clips.find(c => c.text === 'Ada').props.color, '#ff0000');
  assert.equal(timeline.clips.find(c => c.type === 'image').source, 'lib/face.png');
  assert.equal(timeline.clips.find(c => c.text === '#ff0000').start, 2);
});
test('include errors: missing file, circular, syntax error in an included file, impure unaliased include', async () => {
  await assert.rejects(compileProject('main.qew', mem({ 'main.qew': 'duration 5s\n\ninclude "gone.qew" as g\nat 0s\n  display g' })), /Line 3: cannot include "gone\.qew" \(gone\.qew\): file not found/);
  await assert.rejects(compileProject('main.qew', mem({ 'main.qew': 'include "a.qew" as a\nat 0s\n  display a', 'a.qew': 'include "sub/b.qew" as b\nat 0s\n  text "a" duration 1s', 'sub/b.qew': 'include "../main.qew" as m\nat 0s\n  text "b" duration 1s' })), /circular include: main\.qew → a\.qew → sub\/b\.qew → main\.qew/);
  await assert.rejects(compileProject('main.qew', mem({ 'main.qew': 'include "a.qew" as a\nat 0s\n  display a', 'a.qew': 'at 0s\n  text "ok" duration 1s\n  text "bad" colour red' })), /a\.qew: Line 3: unknown option 'colour'/);
  await assert.rejects(compileProject('main.qew', mem({ 'main.qew': 'include "a.qew"\nat 0s\n  text "x" duration 1s', 'a.qew': 'at 0s\n  text "ok" duration 1s' })), /contains timeline instructions/);
  assert.throws(() => compileTimeline('include "a.qew" as a\nat 0s\n  display a'), /has not been loaded/);
});
test('timing errors inside an included file carry that file name', async () => {
  await assert.rejects(compileProject('main.qew', mem({ 'main.qew': 'include "a.qew" as a\nduration 5s\nat 0s\n  display a', 'a.qew': 'at 0s\n  text "x" duration 1s\nafter nothing\n  text "y" duration 1s' })), /a\.qew: Line 3: unknown event 'nothing'/);
});
test('loading is cached and deterministic', async () => {
  let reads = 0;
  const r = mem(FILES), read = async p => { reads++; return r.read(p); };
  const a = await compileProject('main.qew', { read }), b = await compileProject('main.qew', { read });
  assert.deepEqual(a.timeline, b.timeline);
  assert.equal(reads, 2 * 4, 'each file is read once per load');
});

// --- Node adapter: authorized roots ----------------------------------------------------------------------
test('node loader confines includes to the project root (.. and symlinks)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qew-root-'));
  try {
    await mkdir(join(dir, 'project'), { recursive: true });
    await mkdir(join(dir, 'outside'));
    await writeFile(join(dir, 'outside', 'secret.qew'), 'at 0s\n  text "secret" duration 1s');
    await writeFile(join(dir, 'project', 'ok.qew'), 'at 0s\n  text "fine" duration 1s');
    await symlink(join(dir, 'outside'), join(dir, 'project', 'link'));
    const entry = (name, body) => writeFile(join(dir, 'project', name), body);
    await entry('good.qew', 'include "ok.qew" as ok\nduration 5s\nat 0s\n  display ok');
    assert.equal((await compileFile(join(dir, 'project', 'good.qew'))).timeline.clips[0].text, 'fine');
    await entry('dots.qew', 'include "../outside/secret.qew" as s\nduration 5s\nat 0s\n  display s');
    await assert.rejects(compileFile(join(dir, 'project', 'dots.qew')), /outside the project root/);
    await entry('sym.qew', 'include "link/secret.qew" as s\nduration 5s\nat 0s\n  display s');
    await assert.rejects(compileFile(join(dir, 'project', 'sym.qew')), /outside the project root/);
    // A wider authorized root permits the ".." include.
    assert.equal((await compileFile(join(dir, 'project', 'dots.qew'), { root: dir })).timeline.clips[0].text, 'secret');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
