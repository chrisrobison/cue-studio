// Regenerates examples/thumbs/*.jpg (one frame per example, at its "thumbAt" time) with `cue thumb`.
// Needs Chrome (CHROME_BIN) and ffmpeg is not required. Run: node examples/make-thumbs.mjs [name ...]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname, cue = new URL('../packages/bin/cue.js', import.meta.url).pathname;
const only = process.argv.slice(2);
for (const e of JSON.parse(readFileSync(here + 'index.json', 'utf8'))) {
  const name = e.file.replace(/\.cue$/, '');
  if (only.length && !only.includes(name)) continue;
  execFileSync('node', [cue, 'thumb', here + e.file, '-t', String(e.thumbAt ?? 0), '-o', `${here}thumbs/${name}.jpg`], { stdio: 'inherit' });
  console.log('thumbs/' + name + '.jpg');
}
