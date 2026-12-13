# Photo slideshow: five images crossfade on a 5 s rhythm (1.5 s dissolves), each with a caption, over a music bed
# that fades out with an equal-power curve. Photos have no duration: each stays until the next one has dissolved in,
# so changing `crossfade` is the only edit a different dissolve needs. Swap the file names for your own photos; `fit cover` fills the frame.
show "Coast Road: A Slideshow"
size 1920x1080
fps 30
duration 27s

track photo layer 0
track caption layer 5

at 0s
  image "media/photo-1.jpg" on track photo fit cover
  audio "media/music.mp3" on track music volume 0.7 curve equal-power fade in 2s
  text "Morning, Sea Point" on track caption position bottom-left size 56 weight bold outline "#000" 4 duration 5s fade in 700ms out 700ms
at 5s
  image "media/photo-2.jpg" on track photo fit cover crossfade 1.5s
  text "The long way round" on track caption position bottom-left size 56 weight bold outline "#000" 4 duration 5s fade in 700ms out 700ms
at 10s
  image "media/photo-3.jpg" on track photo fit cover crossfade 1.5s
  text "Blue hour" on track caption position bottom-left size 56 weight bold outline "#000" 4 duration 5s fade in 700ms out 700ms
at 15s
  image "media/photo-4.jpg" on track photo fit cover crossfade 1.5s
  text "Detour through the dunes" on track caption position bottom-left size 56 weight bold outline "#000" 4 duration 5s fade in 700ms out 700ms
at 20s
  image "media/photo-5.jpg" on track photo fit cover crossfade 1.5s
  text "Last light" on track caption position bottom-left size 56 weight bold outline "#000" 4 duration 5s fade in 700ms out 700ms
at 22s
  text "THE END" on track end position center size 120 weight bold outline "#000" 5 duration 5s fade in 1.5s out 1s
at 22s
  fade music to 0 over 5s
