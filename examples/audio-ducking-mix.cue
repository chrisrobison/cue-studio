# Audio mixing: a podcast-style intro. The music bed is "ducked" under the voice with two fade automations, beeps
# ping left and right with `pan`, and a second music clip crossfades in from a later in-point with an equal-power curve.
# Best with the Web Audio mixer (the "Mixer" toggle in Studio, or <cue-player webaudio>), which is what makes `pan` audible.
show "Audio Mix: Ducking and Pan"
size 1280x720
fps 30
duration 24s

at 0s
  image "media/bg-deck.jpg" on track bg fit cover
  text "EPISODE 12 · THE LONG WAY ROUND" on track title position top size 38 weight 300 color "#7fc4f2"
  audio "media/music.mp3" on track music volume 0.8 loop fade in 1s curve equal-power
  audio "media/beep.mp3" on track ping-left pan -0.8
at 0.4s
  text "♪ music bed" on track status position center size 80 color "#9ec7e8" duration 2.1s fade in 300ms out 300ms

# the voice enters at 3 s; the bed ducks to 20 % just before, and comes back after the voice ends at 15 s
at 2.5s
  fade music to 0.2 over 800ms
  audio "media/beep.mp3" on track ping-right pan 0.8
at 3s
  audio "media/voice.mp3" on track voice volume 1
  text "● VOICE  (music ducked to 20%)" on track status position center size 64 weight bold color "#f5b971" duration 12s fade in 400ms out 400ms
at 15s
  fade music to 0.8 over 1.5s
  text "♪ music bed returns" on track status position center size 64 color "#9ec7e8" duration 3s fade in 400ms out 400ms

# outro: a second clip of the same song starts 8 s into the file and crossfades over the first (equal power)
at 18s
  audio "media/music.mp3" on track music from 8s volume 0.8 crossfade 2s curve equal-power
  text "crossfade · equal-power" on track status position center size 48 color "#7fc4f2" duration 6s fade in 500ms out 1s
at 21s
  fade music to 0 over 3s
