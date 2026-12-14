// Browser-side video render (WebCodecs + our WebM/MP4 muxers) in headless Chrome, validated with ffprobe/ffmpeg.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasFfmpeg } from '../packages/render/render.js';
import { chromePath, serve, launch } from './chrome.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const SKIP = !chromePath() ? 'Chrome not found (set CHROME_BIN)' : !hasFfmpeg() ? 'ffmpeg not found' : false;
const SRC = 'show "v"\nsize 320x180\nfps 10\nduration 2s\nat 0s\n  image "media/photo-1.jpg" on track bg fit cover duration 2s\n  audio "media/beep.mp3" on track sfx\n  audio "media/music.mp3" on track music volume 0.5\nat 0.5s\n  text "Hello" size 48 outline "#000" 2 duration 1.5s fade in 500ms';
const probe = f => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', f], { encoding: 'utf8' }).stdout);
const decodeErrors = f => spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'null', '-'], { encoding: 'utf8' }).stderr.trim();

test('browser render writes valid WebM and MP4 files', { skip: SKIP, timeout: 180_000 }, async t => {
  const server = await serve(ROOT), chrome = await launch();
  const dir = await mkdtemp(join(tmpdir(), 'cue-vr-'));
  t.after(async () => { await chrome.close(); server.close(); await rm(dir, { recursive: true, force: true }); });
  const page = await chrome.page(`${server.url}/examples/embed.html`);
  const support = await page.eval(`(async () => { const { videoSupport } = await import('/packages/runtime/video-render.js'); return videoSupport({ width: 320, height: 180, fps: 10 }); })()`);
  const render = format => page.eval(`(async () => {
    const { compileTimeline } = await import('/packages/core/index.js');
    const { renderVideo } = await import('/packages/runtime/video-render.js');
    const phases = [];
    const r = await renderVideo(compileTimeline(${JSON.stringify(SRC)}), { format: '${format}', bitrate: 800000, baseUrl: location.origin + '/examples/', onProgress: p => { if (!phases.includes(p.phase)) phases.push(p.phase); } });
    const b = new Uint8Array(await r.blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return { b64: btoa(s), type: r.blob.type, frames: r.frames, w: r.width, h: r.height, audio: r.audio, warnings: r.warnings, phases };
  })()`);

  for (const [format, ext, vcodec, acodec] of [['webm', 'webm', ['vp9', 'vp8'], 'opus'], ['mp4', 'mp4', ['h264'], 'aac']]) {
    await t.test(`${format}: encodes, muxes and decodes cleanly`, { skip: support[format] ? false : `this Chrome cannot encode ${format}` }, async () => {
      const r = await render(format), file = join(dir, `out.${ext}`);
      await writeFile(file, Buffer.from(r.b64, 'base64'));
      assert.deepEqual([r.frames, r.w, r.h, r.type], [20, 320, 180, format === 'mp4' ? 'video/mp4' : 'video/webm']);
      assert.deepEqual(r.phases, ['audio', 'video', 'finish']);
      const p = probe(file), v = p.streams.find(s => s.codec_type === 'video'), a = p.streams.find(s => s.codec_type === 'audio');
      assert.ok(vcodec.includes(v.codec_name), v.codec_name);
      assert.deepEqual([v.width, v.height, +v.nb_read_frames], [320, 180, 20]);
      assert.ok(Math.abs(parseFloat(p.format.duration) - 2) < 0.2, `duration ${p.format.duration}`);
      if (r.audio) { assert.equal(a.codec_name, acodec); assert.equal(+a.channels, 2); assert.equal(+a.sample_rate, 48000); }
      else assert.ok(r.warnings.length, 'audio dropped with a warning');
      const errs = decodeErrors(file);
      const detail = errs && (() => {
        const rows = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'packet=pts_time,duration_time,size', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim().split('\n');
        const small = rows.filter(r => +r.split(',')[2] < 60).slice(0, 8);
        const dump = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_packets', '-show_data', '-of', 'default', file], { encoding: 'utf8' }).stdout.split('[PACKET]').slice(1);
        const head = i => (dump.at(i)?.match(/\n([0-9a-f]{8}: [0-9a-f ]{20})/) ?? [])[1];
        return `heads first=${head(0)} second=${head(1)} mid=${head(50)} last=${head(-1)} packets=${rows.length} small=${JSON.stringify(small)} last=${JSON.stringify(rows.slice(-4))}`;
      })();
      assert.equal(errs, '', `ffmpeg decodes the whole file without errors ${detail ?? ''}`);
      // the picture is the painted frame: the middle of the video is not black
      const px = spawnSync('ffmpeg', ['-v', 'error', '-ss', '1', '-i', file, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' }).stdout;
      assert.ok(px.length === 3 && px[0] + px[1] + px[2] > 60, `frame colour ${[...px]}`);
      // seeking works (Cues / stss): decoding from 1.5 s gives frames
      const log = spawnSync('ffmpeg', ['-hide_banner', '-ss', '1.5', '-i', file, '-an', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
      const tail = [...log.matchAll(/frame=\s*(\d+)/g)].at(-1)?.[1];
      assert.ok(+tail >= 3 && +tail <= 8, `frames after seek: ${tail}`);
    });
  }
  await t.test('cancel stops a render', async () => {
    const msg = await page.eval(`(async () => {
      const { compileTimeline } = await import('/packages/core/index.js');
      const { renderVideo } = await import('/packages/runtime/video-render.js');
      const ctl = new AbortController();
      try { await renderVideo(compileTimeline('duration 10s\\nfps 30\\nsize 320x180\\nat 0s\\n  text "x"'), { signal: ctl.signal, audio: false, onProgress: p => { if (p.frame === 3) ctl.abort(); } }); return 'finished'; }
      catch (e) { return e.name; }
    })()`);
    assert.equal(msg, 'AbortError');
  });
});
