# Text, images and relative timing only (no video needed).
show "Titles and Overlays"
size 1280x720
fps 30
duration 16s

pool taglines
  "Plain text in, timeline out"
  "Deterministic by design"
  "Seek anywhere"

at 0s
  image "media/logo.png" on track background
    fit cover
    opacity 0.15

at 1s
  audio "media/cue-overture.mp3" on track sting volume 0.8 duration 3s   # a sting as the title lands
  text "CUE" as headline on track title
    size 140
    position center
    color "#f1d9aa"
    duration 5s
    fade in 1s out 1s

after headline
  text choose taglines on track title
    size 48
    position center
    duration 4s
    fade in 500ms out 500ms

at 2s
  image "media/logo.png" on track overlay
    position top-right
    width 120
    duration 12s
    fade in 1s out 1s

at 12s
  text "Left aligned lower third" on track lower
    position bottom-left
    size 36
    duration 3s
    fade in 300ms out 300ms

# the last two chords of the overture, as an outro: `from` starts the sound 1.52 s in
at 14.5s
  audio "media/cue-overture.mp3" on track sting from 1.52s duration 1.3s volume 0.8

at 5s
  text "Styled text" on track styled
    position top
    size 56
    font "Georgia"
    weight bold
    italic
    outline "#000000" 3
    color "#f1d9aa"
    duration 4s
    fade in 500ms out 500ms
