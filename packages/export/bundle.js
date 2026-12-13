// Cue export: build the single-file browser runtime (<cue-player> + renderer + evaluator) from the
// same source modules Studio and the web component use. No parser or compiler is included.
// `read(relPath)` returns a module's source text (fs in Node, fetch in the browser).
const MODULES = ['core/time.js', 'core/evaluator.js', 'runtime/mixer.js', 'runtime/layout.js', 'runtime/player.js', 'runtime/cue-player.js'];
const STUB = "async function compileSource() { throw new Error('This export contains a precompiled timeline; Cue source is not supported here.'); }";

export async function bundleRuntime(read) {
  const out = [];
  for (const path of MODULES) {
    let s = await read(path);
    s = s.replace(/\/\*@source-start\*\/[\s\S]*?\/\*@source-end\*\//, STUB)
      .replace(/^import\s[^;]*;\s*$/gm, '')
      .replace(/^export\s+(?=class|function|async|const|let)/gm, '');
    if (/^\s*(import|export)\s/m.test(s)) throw new Error(`bundle: unhandled import/export in ${path}`);
    out.push(`// --- ${path}\n${s.trim()}`);
  }
  return `(() => {\n'use strict';\n${out.join('\n\n')}\n})();`;
}
