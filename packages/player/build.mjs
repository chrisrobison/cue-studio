// Builds packages/player/dist/cue-player.js: one self-contained file (renderer + evaluator + compiler + <cue-player>) with no
// dependencies, usable from a CDN with a plain <script> tag or as `import '@cue-studio/cue-player'`. Run: node packages/player/build.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { bundleRuntime } from '../export/bundle.js';

const here = new URL('.', import.meta.url), src = new URL('../', import.meta.url);
const { version, name } = JSON.parse(await readFile(new URL('package.json', here), 'utf8'));
const body = await bundleRuntime(p => readFile(new URL(p, src), 'utf8'), { compiler: true });
const out = `/*! ${name} ${version} | MIT | https://github.com/chrisrobison/cue-studio */\n${body}\n`;
await mkdir(new URL('dist/', here), { recursive: true });
await writeFile(new URL('dist/cue-player.js', here), out);
console.log(`dist/cue-player.js  ${(out.length / 1024).toFixed(1)} KB (${(gzipSync(out).length / 1024).toFixed(1)} KB gzip)`);
