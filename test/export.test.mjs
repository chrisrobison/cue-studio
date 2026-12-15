import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { compileTimeline } from '../packages/core/index.js';
import { buildHtml } from '../packages/export/html.js';
import { bundleRuntime } from '../packages/export/bundle.js';
import { collectSources, assetPaths, rewriteSources, mimeOf } from '../packages/export/assets.js';
import { buildPresentation, readRuntimeSource } from '../packages/export/build.js';
import { zip } from '../packages/export/zip.js';

const run = promisify(execFile);
const CLI = new URL('../packages/bin/qew.js', import.meta.url).pathname;
const SRC = `show "T </script> & <b>"
size 800x400
duration 10s
at 0s
  video "media/a.mp4" on track background duration 5s
  audio "snd/a.mp3" on track music
  text "</script><script>alert(1)</script>" on track t duration 2s
at 5s
  image "media/a.png" duration 3s
`;
async function project(files = ['media/a.mp4', 'snd/a.mp3', 'media/a.png']) {
  const dir = await mkdtemp(join(tmpdir(), 'qew-test-'));
  for (const f of files) { await mkdir(join(dir, f, '..'), { recursive: true }); await writeFile(join(dir, f), `bytes of ${f}`); }
  await writeFile(join(dir, 'show.qew'), SRC);
  return dir;
}

test('runtime bundle: single scope, no imports/exports, no parser, includes the element and renderer', async () => {
  const js = await bundleRuntime(readRuntimeSource);
  assert.doesNotMatch(js, /^\s*(import|export)\s/m);
  assert.match(js, /customElements\.define\('qew-player'/);
  assert.match(js, /class QewPlayer\b/);
  assert.match(js, /function evaluate\b/);
  assert.doesNotMatch(js, /unknown instruction|function parse\b|function compile\b|buildTimeline/);
  new Function(js.replace('customElements.define', 'void')); // syntactically valid script
  assert.ok(js.length < 60_000, `runtime is ${js.length} bytes`);
});
test('buildHtml: compiled timeline embedded, source/parser absent, script injection impossible', async () => {
  const timeline = compileTimeline(SRC);
  const html = buildHtml({ timeline, runtime: await bundleRuntime(readRuntimeSource), controls: true });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<qew-player controls>/);
  assert.match(html, /application\/qew-timeline\+json/);
  assert.match(html, /qew-player\{width:min\(100vw,calc\(100vh \* 800 \/ 400\)\)\}/); // aspect ratio preserved
  assert.doesNotMatch(html, /<script>alert/);               // user text cannot close the script tag
  assert.equal((html.match(/<\/script>/g) ?? []).length, 2); // timeline + runtime module, nothing smuggled in
  const page = html.replace(/<script type="module">[\s\S]*<\/script>/, ''); // everything except the runtime itself
  assert.doesNotMatch(page, /text\/qew|<script src|https?:\/\//);
  assert.match(html, /<title>T &lt;\/script&gt; &amp; &lt;b&gt;<\/title>/);
  const json = html.match(/<script type="application\/qew-timeline\+json">(.*?)<\/script>/s)[1];
  assert.deepEqual(JSON.parse(json), timeline);
});
test('buildHtml external-runtime mode references the hosted module', () => {
  const html = buildHtml({ timeline: compileTimeline(SRC), runtimeUrl: 'https://cdn.example/qew-player.js' });
  assert.match(html, /<script type="module" src="https:\/\/cdn\.example\/qew-player\.js"><\/script>/);
});
test('asset helpers: sources, unique names, mime types, rewriting', () => {
  const tl = compileTimeline(SRC);
  assert.deepEqual(collectSources(tl).map(s => s.source).sort(), ['media/a.mp4', 'media/a.png', 'snd/a.mp3']);
  const map = assetPaths(['x/a.mp4', 'y/a.mp4', 'my file.png']);
  assert.deepEqual(map, { 'x/a.mp4': 'assets/a.mp4', 'y/a.mp4': 'assets/2-a.mp4', 'my file.png': 'assets/my_file.png' });
  assert.equal(rewriteSources(tl, { 'media/a.mp4': 'assets/a.mp4' }).clips[0].source, 'assets/a.mp4');
  assert.equal(tl.clips[0].source, 'media/a.mp4'); // original untouched
  assert.deepEqual(['a.MP4', 'a.mp3', 'a.png', 'a.webm', 'a.svg', 'a.bin'].map(mimeOf), ['video/mp4', 'audio/mpeg', 'image/png', 'video/webm', 'image/svg+xml', 'application/octet-stream']);
});
test('build: embedded mode inlines every asset with the right MIME type', async () => {
  const dir = await project();
  const out = join(dir, 'out.html');
  const r = await buildPresentation({ input: join(dir, 'show.qew'), output: out, embed: true });
  assert.equal(r.mode, 'embedded');
  const html = await readFile(out, 'utf8');
  const assets = JSON.parse(html.match(/<script type="application\/qew-assets\+json">(.*?)<\/script>/s)[1]);
  assert.equal(assets['media/a.mp4'], `data:video/mp4;base64,${Buffer.from('bytes of media/a.mp4').toString('base64')}`);
  assert.match(assets['snd/a.mp3'], /^data:audio\/mpeg;base64,/);
  assert.match(assets['media/a.png'], /^data:image\/png;base64,/);
  assert.deepEqual((await readdir(dir)).sort(), ['media', 'out.html', 'show.qew', 'snd']); // nothing else written
});
test('build: directory mode copies assets and rewrites sources', async () => {
  const dir = await project();
  const r = await buildPresentation({ input: join(dir, 'show.qew'), output: join(dir, 'dist') + '/' });
  assert.equal(r.mode, 'directory');
  assert.deepEqual((await readdir(join(dir, 'dist', 'assets'))).sort(), ['a.mp3', 'a.mp4', 'a.png']);
  assert.equal(await readFile(join(dir, 'dist', 'assets', 'a.mp4'), 'utf8'), 'bytes of media/a.mp4');
  const html = await readFile(join(dir, 'dist', 'index.html'), 'utf8');
  const tl = JSON.parse(html.match(/<script type="application\/qew-timeline\+json">(.*?)<\/script>/s)[1]);
  assert.deepEqual(tl.clips.filter(c => c.source).map(c => c.source).sort(), ['assets/a.mp3', 'assets/a.mp4', 'assets/a.png']);
  assert.doesNotMatch(html.replace(/<script type="module">[\s\S]*<\/script>/, ''), /qew-assets/);
});
test('build: file output without --embed-assets uses a sibling assets folder', async () => {
  const dir = await project();
  await buildPresentation({ input: join(dir, 'show.qew'), output: join(dir, 'pres.html') });
  assert.ok((await readdir(join(dir, 'pres_assets'))).includes('a.mp4'));
  assert.match(await readFile(join(dir, 'pres.html'), 'utf8'), /pres_assets\/a\.mp4/);
});
test('build: missing assets are reported with line numbers; --allow-missing downgrades', async () => {
  const dir = await project(['media/a.mp4']);
  await assert.rejects(buildPresentation({ input: join(dir, 'show.qew'), output: join(dir, 'o.html'), embed: true }),
    err => /snd\/a\.mp3 \(line 6\)/.test(err.message) && /media\/a\.png \(line 9\)/.test(err.message) && err.missing.length === 2);
  const r = await buildPresentation({ input: join(dir, 'show.qew'), output: join(dir, 'o.html'), embed: true, allowMissing: true });
  assert.equal(r.missing.length, 2);
});
test('build: source errors surface with line numbers; absolute asset paths are refused', async () => {
  const dir = await project();
  await writeFile(join(dir, 'bad.qew'), 'duration 5s\nat 0s\n  wobble');
  await assert.rejects(buildPresentation({ input: join(dir, 'bad.qew'), output: join(dir, 'b.html') }), /Line 3: unknown instruction/);
  await writeFile(join(dir, 'abs.qew'), 'duration 5s\nat 0s\n  image "/etc/hosts"');
  await assert.rejects(buildPresentation({ input: join(dir, 'abs.qew'), output: join(dir, 'a.html'), embed: true }), /absolute paths are not allowed/);
});
test('zip writer produces an archive other tools accept', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qew-zip-'));
  const data = zip([{ name: 'index.html', data: new TextEncoder().encode('<p>hi</p>') }, { name: 'assets/ü.bin', data: new Uint8Array([1, 2, 3, 250]) }]);
  await writeFile(join(dir, 't.zip'), data);
  const r = spawnSync('unzip', ['-t', join(dir, 't.zip')], { encoding: 'utf8' });
  if (r.error) return; // unzip not installed: skip
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /No errors detected/);
});
test('CLI: build, compile, usage and exit codes', async () => {
  const dir = await project();
  const ok = await run('node', [CLI, 'build', join(dir, 'show.qew'), '-o', join(dir, 'c.html'), '--embed-assets']);
  assert.match(ok.stdout, /Built embedded presentation/);
  const c = await run('node', [CLI, 'compile', join(dir, 'show.qew')]);
  assert.equal(JSON.parse(c.stdout).format, 'qew-timeline');
  await assert.rejects(run('node', [CLI, 'build', join(dir, 'nope.qew')]), e => e.code === 1 && /qew:/.test(e.stderr));
  await writeFile(join(dir, 'bad.qew'), 'at 0s\n  wobble');
  await assert.rejects(run('node', [CLI, 'build', join(dir, 'bad.qew')]), e => e.code === 1 && /Line 2/.test(e.stderr));
  await assert.rejects(run('node', [CLI]), e => e.code === 2 && /Usage/.test(e.stdout));
});

test('exported runtime bundles the Web Audio mixer and the --webaudio flag sets the attribute', async () => {
  const { bundleRuntime } = await import('../packages/export/bundle.js');
  const { readFile } = await import('node:fs/promises');
  const src = await bundleRuntime(p => readFile(new URL('../packages/' + p, import.meta.url), 'utf8'));
  assert.match(src, /class WebAudioMixer/);
  assert.ok(src.indexOf('class WebAudioMixer') < src.indexOf('class QewPlayer'));
  const { buildHtml } = await import('../packages/export/html.js');
  const tl = compileTimeline('duration 5s\nat 0s\n  text "x"');
  assert.match(buildHtml({ timeline: tl, runtime: '1', webAudio: true }), /<qew-player [^>]*webaudio/);
  assert.doesNotMatch(buildHtml({ timeline: tl, runtime: '1' }), /webaudio/);
});
