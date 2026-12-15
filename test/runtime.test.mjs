import test from 'node:test';
import assert from 'node:assert/strict';
import { compileTimeline } from '../packages/core/index.js';
import { CuePlayer } from '../packages/runtime/player.js';
import { makeDom } from './fake-dom.mjs';

const SRC = `duration 20s
at 0s
  video "intro.mp4" on track background duration 8s
  audio "music.mp3" on track music volume 0.4 loop
at 1s
  text "HI" on track title duration 5s fade in 1s out 1s
at 7s
  video "scene2.mp4" on track background duration 13s crossfade 1s
at 18s
  fade music to 0 over 2s`;

function setup(opts = {}) {
  const { doc, container } = makeDom(opts.mediaDuration);
  let now = 0;
  const player = new CuePlayer(container, compileTimeline(SRC), { raf: null, now: () => now, baseUrl: 'http://test/x/', ...opts });
  const stage = player.stage;
  const mounted = () => stage.children.map(e => `${e.tagName.toLowerCase()}:${e.src ? e.src.split('/').pop() : e.textContent}`);
  return { player, doc, stage, mounted, tick: ms => { now += ms; player.update(); } };
}

test('seek reproduces the state at any time without playing from the start', () => {
  const { player, mounted, stage } = setup();
  player.seek(7.5);
  assert.deepEqual(mounted(), ['video:intro.mp4', 'video:scene2.mp4']);
  assert.equal(stage.children[0].style.opacity, '1');
  assert.equal(stage.children[1].style.opacity, '0.5');
  assert.ok(+stage.children[1].style.zIndex > +stage.children[0].style.zIndex); // incoming on top
  player.seek(3);
  assert.deepEqual(mounted(), ['video:intro.mp4', 'div:HI']);
  player.seek(19);
  assert.deepEqual(mounted(), ['video:scene2.mp4']);
  assert.equal(player.currentTime, 19);
});
test('seek positions media at the clip-relative time (and loops audio)', () => {
  const { player, doc } = setup({ mediaDuration: 10 });
  player.seek(7.5);
  const scene = doc.created.find(e => e.src.endsWith('scene2.mp4')), intro = doc.created.find(e => e.src.endsWith('intro.mp4'));
  assert.equal(scene.currentTime, 0.5);
  assert.equal(intro.currentTime, 7.5);
  const music = doc.created.find(e => e.src.endsWith('music.mp3'));
  assert.ok(Math.abs(music.currentTime - 7.5) < 1e-9);
  player.seek(13); // 13 % 10 = 3 for the looping soundtrack
  assert.ok(Math.abs(music.currentTime - 3) < 1e-9);
});
test('audio volume follows automation and is scaled by master volume / mute', () => {
  const { player, doc } = setup();
  player.seek(19);
  const music = doc.created.find(e => e.src.endsWith('music.mp3'));
  assert.ok(Math.abs(music.volume - 0.2) < 1e-9);
  player.setVolume(0.5); assert.ok(Math.abs(music.volume - 0.1) < 1e-9);
  player.setMuted(true); assert.equal(music.volume, 0);
});
test('paused: media elements stay paused after seeks; play starts only active media', async () => {
  const { player, doc, tick } = setup();
  player.seek(3);
  assert.ok(doc.created.every(e => e.paused));
  await player.play();
  const active = doc.created.filter(e => !e.paused).map(e => e.src.split('/').pop()).sort();
  assert.deepEqual(active, ['intro.mp4', 'music.mp3']);
  tick(5000); // t = 8
  const now = doc.created.filter(e => !e.paused).map(e => e.src.split('/').pop()).sort();
  assert.deepEqual(now, ['music.mp3', 'scene2.mp4']);
  player.pause();
  assert.ok(doc.created.every(e => e.paused));
  assert.equal(player.currentTime, 8);
});
test('media lifetimes: finished elements are released; sources resolve against the base URL', () => {
  const { player, doc } = setup();
  player.seek(7.5);
  assert.ok(doc.created.some(e => e.src === 'http://test/x/intro.mp4'));
  player.seek(12);
  const intro = doc.created.find(e => e.src === '' && e.paused); // disposed: src removed
  assert.ok(intro);
  assert.equal(player.stage.children.length, 1);
});
test('end of composition: ended event once, everything unmounted, play() restarts', async () => {
  const { player, tick, stage } = setup();
  let ended = 0; player.on('ended', () => ended++);
  player.seek(19.5);
  await player.play();
  tick(2000);
  assert.equal(ended, 1);
  assert.equal(player.playing, false);
  assert.equal(player.currentTime, 20);
  assert.equal(stage.children.length, 0);
  tick(1000); assert.equal(ended, 1);
  await player.play();
  assert.equal(player.currentTime, 0);
  assert.equal(player.playing, true);
});
test('sequential playback and seeking produce the same visual state', async () => {
  const a = setup(), b = setup();
  const snap = p => p.stage.children.map(e => `${e.tagName}:${(+e.style.opacity).toFixed(6)}:${e.style.zIndex}`);
  await a.player.play();
  for (let t = 0.5; t < 20; t += 0.5) {
    a.tick(500);
    b.player.seek(t);
    assert.deepEqual(snap(a.player), snap(b.player), `at ${t}s`);
  }
});
test('drift correction: small drift tolerated while playing, large drift re-synced', async () => {
  const { player, doc, tick } = setup();
  await player.play();
  const intro = doc.created.find(e => e.src.endsWith('intro.mp4'));
  tick(1000); intro.currentTime = 1.1; tick(100); // 0.1s ahead: ignored
  assert.equal(intro.currentTime, 1.1);
  intro.currentTime = 3; tick(100);               // far off: corrected
  assert.ok(Math.abs(intro.currentTime - 1.2) < 1e-9);
});
test('destroy releases everything', () => {
  const { player, doc } = setup();
  player.seek(7.5); player.destroy();
  assert.ok(doc.created.filter(e => e.tagName !== 'DIV').every(e => e.paused && e.src === ''));
});

function audioWithErrorHandler() {
  const { doc, container } = makeDom();
  let found = null;
  const mk = doc.createElement;
  doc.createElement = tag => {
    const e = mk(tag);
    e.loads = 0; e.load = () => { e.loads++; };
    e.addEventListener = (type, fn) => { if (type === 'error') found = [e, fn]; };
    return e;
  };
  const player = new CuePlayer(container, compileTimeline('duration 5s\nat 0s\n  audio "beep.mp3" on track t duration 2s'), { raf: null, now: () => 0, baseUrl: 'http://test/' });
  const errors = []; player.on('mediaerror', d => errors.push(d.source));
  player.seek(0);
  return { el: found[0], fire: found[1], errors };
}
test('a network-class media error is retried (twice at most) before it is reported', () => {
  const { el, fire, errors } = audioWithErrorHandler();
  el.error = { code: 2 };                         // MEDIA_ERR_NETWORK, e.g. Chrome's "demuxer seek failed" on a host without range support
  fire(); fire();
  assert.equal(el.loads, 2); assert.deepEqual(errors, [], 'two retries, nothing reported');
  fire();
  assert.equal(el.loads, 2); assert.deepEqual(errors, ['beep.mp3'], 'the third failure is real');
});
test('a missing or undecodable file is reported at once, without a retry', () => {
  const { el, fire, errors } = audioWithErrorHandler();
  el.error = { code: 4 };                         // MEDIA_ERR_SRC_NOT_SUPPORTED
  fire();
  assert.equal(el.loads, 0); assert.deepEqual(errors, ['beep.mp3']);
});
