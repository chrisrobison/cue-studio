# Changelog

## Unreleased

- **`<cue-playground>`** (`packages/playground/`): an embeddable editor + live preview + compact timeline as one dependency-free custom element. Debounced live compile that keeps the last good preview, `Line N, column M` diagnostics, syntax highlighting, line numbers, auto-indent, undo/redo, highlight of the lines on screen, seekable timeline with transition ramps, play/restart/scrub/mute/loop/fullscreen, Reset / Copy / Download / Share / **Open in Studio** (the edited source travels, via same-origin `localStorage` or a `#cue=` link fragment), guided experiments that edit the source text, lazy start and full cleanup. Link-supplied source cannot load external media until allowed. Standalone classic-script build: `node packages/playground/build.mjs` -> `dist/cue-playground.js`. API reference in `packages/playground/README.md`.
- Landing page: the hero is now a live, editable playground; new "Cue in eighteen seconds" flagship (`examples/cue-in-18-seconds.cue`, with portrait and square variants as explicit source edits).
- Example media is now real: the generated gradient images and the colour-bar test video are replaced by Unsplash photos and two CC0 time-lapse clips (`examples/media/CREDITS.md`).
- Examples gallery is interactive: open any example to edit it, run its suggested experiments (new `experiments` field in `examples/index.json`) and send your version to Studio. Added a live 300x250 banner (`rich-media-300x250.cue`).
- New language tour `docs/` with editable demos for timing, relative timing, names, tracks, transitions, pools, repetition, musical time and audio automation.
- Examples reworked so their experiments work: the slideshow's photos now live until the next one has dissolved in (change `crossfade` in one place); first-cue's first clip has no fixed length; the lyric video states plainly that a `bpm` change does not re-time its soundtrack.
- Studio opens a composition handed over by the playground (`#handoff` or `#cue=`).
- `GUIDE.md`: a guide to the language for content creators, with a one-page cheat sheet and a common-mistakes section; linked from the README and the landing page.
- Syntax highlighting in Studio's source editor (tabs are flagged), and a VS Code extension in `editors/vscode/` (grammar, snippets, comment toggling).

## v0.3.1

- `@cue-studio/cue-player` npm package (`packages/player/`; briefly published as `@cdr420/cue-player`, now deprecated): the `<cue-player>` web component as one dependency-free file that includes the compiler, for CDN use (`<script src="https://cdn.jsdelivr.net/npm/@cue-studio/cue-player@0.3">`) or `import '@cue-studio/cue-player'`. Types included. Build with `node packages/player/build.mjs`.
- Landing page redesign with a live demo (script lines light up as their clips play) and a real Studio screenshot.
- MIT license.

## v0.3.0

**Language and runtime**
- Media in-points (`from`), playback `rate`, audio `pan`, `curve equal-power` for fades and crossfades.
- Text styling: `font`, `weight`, `italic`, `outline`.
- Stall handling: the clock holds while media buffers, with `stalled` / `resumed` events.
- Opt-in Web Audio mixer (`webaudio`) for sample-accurate loops, in-points and pan.
- DOM player fixes: declared track layers now set the stacking order; centered text no longer wraps at half the frame width.
- Removed the v0.1 compatibility layer (`play`, `background`, scenes, `for`, bare `fade T`, `stateAt`).

**Output**
- `cue render` / `cue thumb`: offline video and stills (headless Chrome + ffmpeg), with a shared offline audio mixdown.
- In-browser video render with WebCodecs and built-in WebM/MP4 muxers (no server, no dependencies); canvas painter with pixel-parity tests against the DOM player.
- `cue studio` server for server-side thumbnails and renders.

**Cue Studio**
- Visual timeline editor: drag, trim, split, snap, move between tracks, reorder layers, fade handles and fade events, properties inspector for every option, relative-timing editor, pools, undo/redo. The `.cue` text stays the source of truth (`core/edit.js` makes formatting-preserving edits).
- Mixer toggle, Thumbnail and Render dialogs ("This browser" or "Server").

**Player and examples**
- `<cue-player autohide>`: opt-in controls that hide until playback starts, fade when idle and return on movement; `cue build --autohide`.
- Twelve examples (signage, kiosk, presentation, broadcast, event, social, music, slideshow, audio) and a gallery page with previews.

## v0.2.0
- Timeline IR, deterministic evaluator, `<cue-player>`, HTML export, Studio inspector.
