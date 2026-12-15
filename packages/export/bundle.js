// Cue export: build the single-file browser runtime (<cue-player> + renderer + evaluator) from the
// same source modules Studio and the web component use. No parser or compiler is included.
// `read(relPath)` returns a module's source text (fs in Node, fetch in the browser).
// `bundleRuntime(read)` omits the parser (exports ship compiled timelines); `bundleRuntime(read, { compiler: true })` includes it,
// so `<cue-player src="show.cue">` and inline `<script type="text/cue">` work too (the standalone build published as `@cue-studio/cue-player`).
const RUNTIME = ['core/time.js', 'core/evaluator.js', 'runtime/mixer.js', 'runtime/layout.js', 'runtime/player.js', 'runtime/cue-player.js'];
const COMPILER = ['core/parser.js', 'core/link.js', 'core/compiler.js', 'core/timeline.js'];
const STUB = "async function compileSource() { throw new Error('This export contains a precompiled timeline; Cue source is not supported here.'); }";
const DIRECT = 'async function compileSource(text) { return compileTimeline(text); }';

export async function bundleRuntime(read, { compiler = false } = {}) {
  const MODULES = compiler ? ['core/time.js', 'core/evaluator.js', ...COMPILER, ...RUNTIME.slice(2)] : RUNTIME;
  const out = [];
  for (const path of MODULES) {
    let s = await read(path);
    s = s.replace(/\/\*@source-start\*\/[\s\S]*?\/\*@source-end\*\//, compiler ? DIRECT : STUB)
      .replace(/^import\s[^;]*;\s*$/gm, '')
      .replace(/^export\s+(?=class|function|async|const|let)/gm, '');
    if (/^\s*(import|export)\s/m.test(s)) throw new Error(`bundle: unhandled import/export in ${path}`);
    out.push(`// --- ${path}\n${s.trim()}`);
  }
  return `(() => {\n'use strict';\n${out.join('\n\n')}\n})();`;
}
