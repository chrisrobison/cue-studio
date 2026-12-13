# Changelog

## Unreleased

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
