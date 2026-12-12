show "My First Cue"
size 1920x1080
fps 30
duration 20s

at 0s
  video "media/intro.mp4" on track background duration 8s
  audio "media/music.mp3" on track music volume 0.4 loop

at 1s
  text "HELLO WORLD" on track title
    position center
    size 72
    color "#ffffff"
    duration 5s
    fade in 1s out 1s

at 7s
  video "media/scene2.mp4"
    on track background
    duration 13s
    crossfade 1s

at 10s
  image "media/logo.png" on track overlay
    position bottom-right
    width 200
    duration 8s
    fade in 500ms out 1s

at 18s
  fade music to 0 over 2s
