# Cue v0.2 specification

Cue is a human-readable language for describing media over time. This document defines the language, its
execution model, and the compiled timeline format. Sections marked **Implemented** are covered by the code and
tests in this repository; **Proposed** sections are not implemented.

Cue is independent of any application. The core (`packages/core/`) has no DOM, I/O or application dependencies.

## 1. Pipeline

```
.cue source --parse--> AST --compile--> events --normalize--> Timeline IR --evaluate(t)--> state
                                                                  |
                                    <cue-player> / exported HTML / Studio  (one renderer: packages/runtime/player.js)
```

`compileTimeline(source)` runs the whole front half. `evaluate(timeline, t)` is a pure function: the state at
`t` depends only on the timeline and `t`, never on history. Renderers must not derive state any other way.

## 2. Source syntax (Implemented)

* Indentation (spaces only, no tabs) groups lines. A line is a *command*, a *block header*, or a *property*.
* Words are separated by whitespace; `"quoted strings"` use JSON escapes. `# ` (hash + space) starts a comment
  anywhere on a line; `#fff` is a plain word (a color).
* Errors are reported as `Line N: message`. Unknown commands, unknown or inapplicable options, duplicates, bad
  numbers and malformed times are errors; nothing is silently ignored.

### 2.1 Composition settings (top level)

| Line | Meaning | Default |
|---|---|---|
| `show "Title"` | title | `Untitled` |
| `size 1920x1080` | composition size in px; all px values are in this space | `1920x1080` |
| `fps 30` | nominal frame rate (informational for the web renderer) | `30` |
| `duration 20s` | composition length | `120s` |
| `bpm N`, `key X` | tempo (used by `bars` durations); key is informational | `85`, `Am` |
| `seed fixed\|daily\|per-airing\|session` | pool selection mode | `fixed` |
| `track NAME layer N` | explicit stacking order (see 4.3) | by appearance |

### 2.2 Time values

`500ms`, `1.5s`, `2m`, `1h`, `4 bars` (4/4 at the composition `bpm`). Sub-millisecond values are not rounded.

### 2.3 Blocks and relative timing

```
at 7s                      # absolute: seconds from the start of the enclosing block (0 at top level)
  ...
every 32 bars              # repeat; children run once per period until the composition ends
after NAME [+|- T]         # = at NAME.end
with NAME [+|- T]          # = at NAME.start
at NAME.start|end [+|- T]
```

Blocks nest; `at` offsets add up, and inside `every` an `at` is relative to the start of that iteration. Any clip
or fade may be named with `as NAME`. Names are file-global. `NAME.end` needs a known duration (`duration`, or a
`fade`'s `over`); references may point forward; cycles and unknown names are compile errors; a reference
into a repeat from outside it is an error; a computed start before 0 is an error. All timing resolves to absolute
seconds at compile time.

### 2.4 Clip commands

```
video  "file.mp4" [options]        audio "file.mp3" [options]
image  "file.png" [options]        text  "string"   [options]
video choose POOL ...              text choose POOL ...       # deterministic pick, see 2.6
```

Options may be written inline, as indented property lines under the command, or mixed:

| Option | Applies to | Meaning |
|---|---|---|
| `on track NAME` | all | target track. Defaults: video `background`, audio `music`, image `overlay`, text `text` |
| `as NAME` | all | name for relative timing |
| `duration T` (alias `for T`) | all | clip length; omitted = until replaced, `stop`, or the end |
| `volume 0..1` | audio, video | base volume (default 1) |
| `loop` | audio, video | loop the media for the clip's lifetime |
| `opacity 0..1` | visuals | base opacity (default 1) |
| `fade in T [out T]`, `fade out T`, `fade T` | all | fade-in / fade-out ramps (`fade T` = `fade in T`) |
| `crossfade T` | all | overlap with the clip being replaced (4.5); cannot combine with `fade in` |
| `position P` | visuals | `center top bottom left right top-left top-right bottom-left bottom-right`, or `X% Y%` |
| `width N`, `height N` | video, image | px (composition space) or `%` of the frame |
| `fit contain\|cover\|fill` | video, image | how media fills its box (video default `cover`, image `contain`) |
| `size N` | text | font size in px |
| `color C` | text | CSS color (`"#fff"`, `red`, `"rgb(0 0 0)"`) |

### 2.5 Other commands

* `fade TRACK to V over T [as NAME]` — automation (4.6). `V` is 0..1.
* `stop` — ends every clip at this instant; clips that would start later are ignored (with a warning).

### 2.6 Pools (Implemented)

`pool NAME` followed by indented quoted strings. `choose POOL` picks `hash(seed:eventId)`, so a given seed and
script always give the same choice, and seeking never changes it.

### 2.7 v0.1 compatibility (Implemented)

`play SRC` = `audio`, `background SRC` = `video`/`image` by extension, or a named **scene** (a placeholder
visual identified only by its name; the web renderer draws a stable gradient). `for` = `duration`. Inline
`fade in T`, bare `fade T`, `volume`, `loop`, `position`, `size`, `color`, `on track` are unchanged. All v0.1
tests pass unmodified. Differences: unknown tokens are now errors (v0.1 ignored them), `text` without a
track now uses the `text` track and so *replaces* an earlier text (v0.1 stacked texts), and the v0.1 synthesized
demo audio is gone (`packages/core/legacy/audio.js` is kept for reference only).

## 3. Execution model (Implemented)

1. All times are seconds from composition start. `t` is clamped to `[0, duration]`.
2. A clip is **active on the half-open interval `[start, end)`**. At `t = start` it is active; at `t = end` it is
   not. At `t >= duration` the composition has *ended*: nothing is active.
3. State at `t` is a pure function of `(timeline, t)`. Sequential playback and seeking produce identical state.
4. Media position for an active clip is `localTime = t - start`; looping media use `localTime mod mediaDuration`.
   (The core does not know media lengths; renderers apply this.)

## 4. Timeline semantics (Implemented)

### 4.1 Lifetimes

`end = min(start + duration, composition duration, stop time, replacement)`. A clip with no `duration` lives until
it is replaced, a `stop`, or the end of the composition. Clips that start at or after the composition end are
dropped. A clip whose computed length is zero is dropped with a warning.

### 4.2 Replacement

Each track holds at most one clip at a time. A clip starting on a track replaces whatever is active there: the
earlier clip's `end` becomes the new clip's `start` (a hard cut; at that exact instant only the new clip is
active). If an earlier clip had a shorter explicit `duration`, there is simply a gap. Two clips starting at the same instant on one track: the later one in the
script wins and the other is dropped with a warning. Different tracks never interact.

### 4.3 Layering

Tracks are painted in order of **layer**, lowest first (bottom to top). Default layer = order of the track's first
clip in the script (earlier = lower). `track NAME layer N` overrides; ties keep script order. Within a track a later-starting clip paints above an earlier one
(this is what makes crossfades work). Audio is mixed additively; audio clips occupy tracks like any other.

### 4.4 Fades

`fade in D`: gain ramps linearly 0 → 1 over `[start, start + D]`. `fade out D`: 1 → 0 over `[end - D, end]` (anchored to
the clip's *final* end, including a replacement or `stop`). Gain applies to opacity (visuals) and volume (audio, and
the sound of video). Ramps are independent and multiply; if `in + out` exceed the clip length they overlap
and the product applies. At `t = start` the fade-in value is exactly 0.

### 4.5 Crossfade

`crossfade D` on a clip that replaces an active clip `P` on the same track, at time `S`:

* `P` is kept alive until `min(P.end, S + D)` — if `P` had no explicit end it is **extended** past `S` by `D`.
* The incoming clip ramps in over `[S, S+D]` (its `transitions.in` is `crossfade`).
* **Visuals:** `P` stays fully opaque underneath while the incoming clip fades in above it (a true dissolve, with no dip
  through the background). **Audio** (and a video's sound): both sides ramp linearly, out `1 → 0` and in `0 → 1`.
* `P` leaves exactly at `S + D`, where the incoming clip reaches gain 1.
* `D` longer than the incoming clip is clamped (warning). If `P` ends before `S + D` by its own `duration`, it ends
  there and the crossfade is shortened (warning). With nothing to cross, `crossfade D` acts as `fade in D`.
* A crossfade replaces the outgoing clip's own `fade out`.

### 4.6 Fade automation

`fade TRACK to V over D` at time `S` binds to the **newest clip alive on `TRACK` at `S`** (`start <= S < end`) and
animates its *level*: audio → absolute volume; visuals → opacity multiplier (and video sound). The ramp starts from the
level at `S` (including an earlier ramp still in progress), is linear over `[S, S+D]`, and holds `V` until the clip
ends. It never carries over to a later clip. A fade with no active clip is dropped with a warning.

### 4.7 Levels

```
audio : volume  = L(t) · gIn(t) · gOut(t)                 L starts at props.volume
video : opacity = props.opacity · L(t) · gIn · gOutVis    L starts at 1;  volume = props.volume · L · gIn · gOut
image, text, scene : opacity = props.opacity · L(t) · gIn · gOutVis
```
`gOutVis` is 1 for a crossfading outgoing visual, otherwise `gOut`.

## 5. The Timeline IR (Implemented)

Plain JSON, `format: "cue-timeline"`, `version: "0.2"`:

```jsonc
{
  "format": "cue-timeline", "version": "0.2",
  "composition": { "title", "width", "height", "fps", "duration", "bpm", "key", "stopAt": null },
  "tracks": [ { "id": "background", "layer": 0, "kind": "visual|audio|mixed" } ],   // bottom to top
  "clips": [                                                                         // sorted by start
    { "id", "line", "name?", "track", "type": "video|audio|image|text|scene",
      "source": "path as written|null", "text": "string|null",
      "start": 0, "end": 8,
      "props": { "volume", "loop", "opacity", "fit", "position", "width", "height", "size", "color" },
      "transitions": { "in": null | {"type": "fade|crossfade", "duration"}, "out": null | {...} },
      "automation": [ { "property": "volume|opacity", "to", "start", "end", "line" } ] } ],
  "warnings": [ { "line", "message" } ]
}
```

`source` is the path exactly as authored; resolving it (relative to the `.cue` file, the page, or an asset map) is the
renderer's job. A renderer may ignore `warnings`. `evaluate(timeline, t)` returns `{ time, duration, ended, layers }`
with each layer's `opacity`, `volume`, `localTime`, `props`, in paint order.

## 6. Web runtime (Implemented)

`packages/runtime/player.js` (`CuePlayer`) maps `evaluate()` onto `<video>`, `<audio>`, `<img>` and `<div>` elements inside
a fixed-size stage scaled to its container (composition px stay meaningful). Behavior:

* Each frame (requestAnimationFrame): `t = base + (now - wallStart)`, `evaluate`, then update opacity, z-order,
  volume, mount/unmount elements. No state is accumulated between frames, which is why seeking is exact.
* Seeking sets each active media element to `localTime` (looped media: `mod duration`); media within 20 ms is untouched.
  While playing, drift under 0.3 s is tolerated and larger drift is corrected. Finished non-looping media hold the last frame.
* Media starting within 3 s is preloaded. Finished clips release their element and source.
* At the end: `ended` fires once, playback stops at `duration`, the stage empties. `play()` after the end restarts.
* Autoplay blocked: the player pauses and reports `autoplayblocked`; `<cue-player>` shows a play button.

## 7. Export and embedding (Implemented)

* `packages/bin/cue.js build file.cue -o out.html [--embed-assets]` / `-o dist/` / `--runtime-url URL` (see README).
  The exported page contains the Timeline IR and the runtime; no parser and no `.cue` source.
* `<cue-player>` (`packages/runtime/cue-player.js`): `src`, `controls`, `autoplay`, `loop`, `muted`; inline
  `<script type="text/cue">`; or a compiled `<script type="application/cue-timeline+json">`; or `el.timeline = ir`.
* Exported pages host the same `<cue-player>` element, so the three distribution paths share one renderer.

## 8. Proposed (not implemented)

* Media in-points (`from T`), playback rate, per-clip audio pan, audio-only crossfade curves (equal-power).
* Sample-accurate Web Audio mixing; today audio uses `HTMLMediaElement` (timing accuracy is tens of ms).
* Stall handling: if media buffers, the timeline clock keeps running and the media catches up.
* Text styling beyond size/color/position (font, weight, outline); shapes; `include`; `when`; interaction triggers.
* Transcoding, thumbnails, offline video render.
