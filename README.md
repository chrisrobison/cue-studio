# Cue v0.2: a DSL for media timelines

Cue describes media over time in a plain text file, compiles it to a renderer-independent timeline, and plays it in
any browser with no build step and no dependencies. Cue is independent of any application.

```
show "My First Cue"
size 1920x1080
duration 20s

at 0s
  video "media/intro.mp4" on track background duration 8s
  audio "media/music.mp3" on track music volume 0.4 loop
at 1s
  text "HELLO WORLD" on track title
    position center
    size 72
    duration 5s
    fade in 1s out 1s
at 7s
  video "media/scene2.mp4" on track background duration 13s crossfade 1s
at 18s
  fade music to 0 over 2s
```

Full language and execution model: **[SPEC.md](SPEC.md)**.

## Run it

```sh
python3 -m http.server 8080        # any static server; ES modules need http:// (not file://)
# open http://localhost:8080/packages/studio/   (Cue Studio; serve from the project root)
npm test                            # Node's built-in test runner
```

## Components

| Path | Role | Depends on |
|---|---|---|
| `packages/core/` | parser, compiler, timeline normalizer, evaluator. `compileTimeline`, `evaluate` | nothing (no DOM) |
| `packages/runtime/player.js` | the one renderer (`CuePlayer`) | `core/evaluator.js`, DOM |
| `packages/runtime/mixer.js` | opt-in Web Audio mixer for `audio` clips | `core/evaluator.js`, Web Audio |
| `packages/runtime/cue-player.js` | `<cue-player>` web component around it | `player.js` (+ core parser only for `.cue` sources) |
| `packages/export/` | HTML exporter: bundle, assets, zip | core |
| `packages/render/` | offline video render and stills (headless Chrome + ffmpeg) | core, export, runtime |
| `packages/bin/cue.js` | CLI | export, render |
| `packages/studio/` | Cue Studio: editor, preview, inspector, export | all of the above |

## `<cue-player>`

```html
<script type="module" src="packages/runtime/cue-player.js"></script>
<cue-player src="show.cue" controls autoplay muted loop></cue-player>

<cue-player controls>
  <script type="text/cue">
    show "Hello"
    size 640x360
    duration 10s
    at 0s
      text "Hello World" position center size 64 duration 5s fade in 1s
  </script>
</cue-player>
```

```js
const cue = document.querySelector('cue-player');
await cue.load('show.cue');            // or cue.load(timelineObject) / cue.load({ source })
await cue.play(); cue.pause(); cue.seek(5.5);
cue.currentTime; cue.duration; cue.paused; cue.ended; cue.volume; cue.muted;
cue.addEventListener('ready' | 'timeupdate' | 'play' | 'pause' | 'seeked' | 'ended' | 'error' | 'autoplayblocked', e => {});
```

* Shadow DOM isolates styles; any number of players can share a page. Removing the element releases media and blob URLs.
* Media paths resolve relative to the `.cue` URL (external source) or the document base (inline). `el.baseUrl` and
  `el.assets = { "name.mp4": url }` override this when you supply a precompiled `el.timeline`.
* `error` events carry `{ message, line, fatal }`; a missing media file is non-fatal and the rest keeps playing.
* Autoplay: browsers block unmuted autoplay before a user gesture. The player then pauses and shows a play button.
  Add `muted` to autoplay silently.
* See `examples/embed.html`.

## Export to HTML

```sh
node packages/bin/cue.js build show.cue -o show.html --embed-assets   # one self-contained file (media as data URLs)
node packages/bin/cue.js build show.cue -o dist/                      # dist/index.html + dist/assets/   (best for video)
node packages/bin/cue.js build show.cue -o show.html                  # show.html + show_assets/
node packages/bin/cue.js build show.cue -o show.html --runtime-url https://host/cue-player.js   # hosted runtime
node packages/bin/cue.js compile show.cue                             # print the Timeline IR
```

Options: `--allow-missing` (warn instead of fail), `--autoplay --loop --muted --controls=false`, `--seed S`.
Asset paths resolve relative to the `.cue` file; missing files are reported with script line numbers; absolute paths are
refused; media is copied or embedded unmodified (no transcoding). The page contains the compiled timeline and runtime
only: no parser, no source, no network requests. In Studio, **Export HTML** offers the single file or a `.zip`
(`index.html` + `assets/`). Exported pages work in an `<iframe>` and scale to their container, preserving the aspect ratio.

Limits: embedded export inflates media by about 33% (base64) and is meant for small creatives; data-URL media are
turned into blob URLs at load. Autoplay restrictions apply as above. External-runtime mode needs the hosted
`cue-player.js` and its `core/`/`runtime/` modules served together.

## Render to video

```sh
node packages/bin/cue.js render show.cue -o show.mp4          # H.264 + AAC (also .mov, .m4v, .webm)
node packages/bin/cue.js render show.cue -o show.mp4 --fps 60 --crf 16 --no-audio
node packages/bin/cue.js thumb show.cue -t 5s -o frame.png    # a single frame
```

Needs Chrome (`CHROME_BIN`) and ffmpeg (`FFMPEG_BIN`). Frames come from the same `CuePlayer` the browser uses, one exact
frame at a time, and the soundtrack is mixed offline from the same fades, loops, in-points and pan. See SPEC §7.1.

## Cue Studio

Source editor with line-numbered errors (click to jump), Compile (⌘/Ctrl+Enter), preview, play/pause, seek bar,
timeline inspector (clips per track, durations, overlaps outlined, transition ramps, fade automation), active-layer
readout, examples, open/save `.cue`, **Add media** for local files (matched by file name), and Export HTML.

## Status

**Implemented and tested** (`npm test`: 80 tests, including headless-Chrome and ffmpeg integration tests that are skipped when those are not found; set `CHROME_BIN` / `FFMPEG_BIN` to point at them):
language v0.3, Timeline IR 0.3, deterministic evaluator, web renderer with stall handling, opt-in Web Audio mixer,
`<cue-player>`, HTML export (embedded, directory, external runtime), offline video render and stills, CLI, Studio.

New in v0.3: media in-points (`from`), `rate`, `pan`, `curve equal-power`, text `font`/`weight`/`italic`/`outline`,
stall handling, Web Audio mixer, `cue render` / `cue thumb`. **Removed:** the v0.1 compatibility layer (`play`, `background`,
scenes, `for`, bare `fade T`, the `stateAt` facade).

**Known limitations**
* Default audio uses `HTMLMediaElement` (tens of ms of sync jitter); use `webaudio` for sample-accurate audio clips. A video's own sound is always element-based.
* Browser autoplay policy; seeking video with sparse keyframes can be coarse in live playback (offline render waits for exact frames).
* Fades and crossfades are linear (audio can use `curve equal-power`). Text styling is font/weight/italic/outline/size/colour/position.
* Offline render is serial and software-encoded; Studio has no UI yet for render, thumbnails or the mixer.
* The addendum's suggested `packages/` tree is used as `packages/{core,runtime,export,render,bin,studio}`; the top level holds only `packages/`, `examples/`, `test/` and docs.
