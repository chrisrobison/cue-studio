// Regenerates examples/library.json: the media list Studio's Library panel shows when there is no `qew studio` server
// (GitHub Pages, any static host). Run after adding or removing files in examples/media:  node examples/make-library.mjs
import { writeFileSync } from 'node:fs';
import { scanMedia } from '../packages/studio/library-scan.js';
const here = new URL('.', import.meta.url).pathname;
const files = (await scanMedia(here + 'media', { depth: 1 })).map(f => ({ ...f, path: `media/${f.path}` }));
writeFileSync(here + 'library.json', JSON.stringify({ files }, null, 1) + '\n');
console.log(`library.json: ${files.length} files`);
