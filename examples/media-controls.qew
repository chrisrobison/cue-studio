# v0.3 media controls: in-points, playback rate, pan and equal-power crossfades.
show "Media Controls"
size 1280x720
fps 30
duration 14s

at 0s
  video "media/intro.mp4" on track background from 1s duration 6s
  audio "media/music.mp3" on track music volume 0.5 loop pan -0.4 curve equal-power
at 6s
  video "media/scene2.mp4" on track background rate 0.5 duration 8s crossfade 1s curve equal-power
at 1s
  text "from 1s" on track label position bottom-left size 40 font "Georgia" italic outline "#000" 3 duration 4s fade in 500ms out 500ms
at 7s
  text "rate 0.5 (half speed)" on track label position bottom-left size 40 weight 300 outline "#000" 3 duration 5s fade in 500ms out 500ms
at 11s
  fade music to 0 over 3s
