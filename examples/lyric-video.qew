# Music video: timing in bars instead of seconds. At 96 bpm one bar is 2.5 s, so `4 bars` = 10 s, and changing
# `bpm` re-times every lyric line and the beat pulse together. The soundtrack is a fixed recording: it is NOT retimed
# (give the audio clip a `rate` yourself if you want it to follow). Video loops softly behind; the chorus is styled larger.
show "Neon Tide (lyric video)"
size 1920x1080
fps 30
bpm 96
duration 8 bars

track video layer 0
track pulse layer 3
track lyric layer 5

at 0s
  video "media/scene2.mp4" on track video loop opacity 0.45 duration 8 bars
  audio "media/music.mp3" on track music volume 0.9
  text "NEON TIDE" on track title position 50% 12% size 44 weight 300 color "#9ec7e8" duration 8 bars

# beat pulse: the logo flashes on every bar line
every 1 bar
  image "media/logo.png" on track pulse position 92% 12% width 110 duration 0.5 bar fade out 0.5 bar

# verse: one line per bar
at 0 bars
  text "City lights are leaning in" on track lyric position center size 88 weight bold outline "#000" 4 duration 1 bar fade in 0.15 bar out 0.15 bar
at 1 bar
  text "Every window a held breath" on track lyric position center size 88 weight bold outline "#000" 4 duration 1 bar fade in 0.15 bar out 0.15 bar
at 2 bars
  text "We run the tide-line, shoes in hand" on track lyric position center size 88 weight bold outline "#000" 4 duration 1 bar fade in 0.15 bar out 0.15 bar
at 3 bars
  text "Counting down the quiet" on track lyric position center size 88 weight bold outline "#000" 4 duration 1 bar fade in 0.15 bar out 0.15 bar

# chorus: two bars each, bigger and gold
at 4 bars
  text "NEON TIDE" on track lyric position center size 190 weight bold color "#e7b958" outline "#2a1a00" 6 duration 2 bars fade in 0.1 bar out 0.2 bar
at 6 bars
  text "carry me home" on track lyric position center size 140 italic color "#e7b958" outline "#2a1a00" 5 duration 2 bars fade in 0.1 bar out 0.5 bar
at 7 bars
  fade music to 0 over 1 bar
