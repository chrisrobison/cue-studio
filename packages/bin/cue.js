#!/usr/bin/env node
// cue: command line for the Cue DSL.
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { compileTimeline } from '../core/index.js';
import { buildPresentation } from '../export/build.js';

const USAGE = `Usage:
  cue build FILE.cue [-o OUT] [--embed-assets | --assets-dir] [options]
  cue compile FILE.cue            print the compiled timeline as JSON

build output:
  -o out.html                 HTML + media copied to out_assets/
  -o out.html --embed-assets  one self-contained HTML file (media as data URLs)
  -o dist/ [--assets-dir]     dist/index.html + dist/assets/
options:
  --runtime-url URL           reference a hosted cue-player.js instead of inlining the runtime
  --allow-missing             warn instead of failing on missing media files
  --controls=false  --autoplay  --loop  --muted    default attributes of the player
  --webaudio                  play audio clips through the Web Audio mixer
  --seed S                    pool-selection seed`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    o: { type: 'string', short: 'o' }, 'embed-assets': { type: 'boolean' }, 'assets-dir': { type: 'boolean' }, 'runtime-url': { type: 'string' },
    'allow-missing': { type: 'boolean' }, controls: { type: 'string' }, autoplay: { type: 'boolean' }, loop: { type: 'boolean' }, muted: { type: 'boolean' }, webaudio: { type: 'boolean' },
    seed: { type: 'string' }, help: { type: 'boolean', short: 'h' },
  },
});
const [cmd, input] = positionals;
try {
  if (values.help || !cmd || !input) { console.log(USAGE); process.exit(values.help ? 0 : 2); }
  if (cmd === 'compile') {
    console.log(JSON.stringify(compileTimeline(await readFile(input, 'utf8'), { seed: values.seed }), null, 2));
  } else if (cmd === 'build') {
    const r = await buildPresentation({
      input, output: values.o, embed: values['embed-assets'], assetsDir: values['assets-dir'], runtimeUrl: values['runtime-url'],
      allowMissing: values['allow-missing'], seed: values.seed, controls: values.controls !== 'false', autoplay: values.autoplay, loop: values.loop, muted: values.muted, webAudio: values.webaudio,
    });
    for (const w of r.warnings) console.warn(`warning: line ${w.line}: ${w.message}`);
    for (const m of r.missing) console.warn(`warning: missing ${m.source} (line ${m.lines.join(', ')})`);
    console.log(`Built ${r.mode} presentation (${(r.html.length / 1024).toFixed(0)} KB HTML)`);
    for (const f of r.files) console.log(`  ${f}`);
  } else { console.error(`Unknown command '${cmd}'\n${USAGE}`); process.exit(2); }
} catch (e) {
  console.error(`cue: ${e.message}`);
  process.exit(1);
}
