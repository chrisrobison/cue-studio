# @cue-studio/cue-player

`<cue-player>`: a web component that plays **Cue**, a plain-text language for media timelines. One file, no dependencies, no build step.

```html
<script src="https://cdn.jsdelivr.net/npm/@cue-studio/cue-player@0.3"></script>

<cue-player controls autohide>
  <script type="text/cue">
    show "Hello"
    size 1280x720
    duration 6s
    at 0s
      text "Hello, Cue" size 96 weight bold fade in 1s out 1s duration 5s
  </script>
</cue-player>
```

Or point it at a script: `<cue-player src="show.cue" controls autoplay muted loop></cue-player>`.
Install instead of using a CDN: `npm install @cue-studio/cue-player`, then `import '@cue-studio/cue-player'`.

## Attributes and API

`src`, `controls`, `autohide` (opt-in; the bar hides until playback starts and fades when idle), `autoplay`, `loop`, `muted`,
`webaudio`. Methods `load()`, `play()`, `pause()`, `seek(t)`; properties `currentTime`, `duration`, `paused`, `ended`, `volume`,
`timeline`, `assets`, `baseUrl`; events `ready`, `timeupdate`, `play`, `pause`, `seeked`, `ended`, `stalled`, `resumed`, `error`,
`autoplayblocked`. Media paths resolve relative to the `.cue` URL (or the page for inline scripts). Types are included.

Language, editor (Cue Studio), examples and HTML/video export: https://github.com/chrisrobison/cue-studio · https://chrisrobison.github.io/cue-studio/
