# Social ad: a 9:16 promo (1080x1920) for stories/reels.
# A card crossfades into video, `from` starts a clip part-way into its file, `rate 0.5` slows the last shot,
# and the music bed ducks out at the end. Change `size` to 1080x1080 or 1920x1080 to re-cut it for another format.
show "Summer Drop"
size 1080x1920
fps 30
duration 15s

at 0s
  image "media/bg-vertical.jpg" on track shot fit cover duration 4s
  audio "media/music.mp3" on track music volume 0.7 from 3s fade in 500ms
  text "SUMMER\nDROP" on track title position 50% 38% size 190 weight bold outline "#3a0f2e" 4 duration 4s fade in 600ms out 400ms
  text "new colours · limited run" on track sub position 50% 54% size 50 weight 300 color "#ffe2c2" duration 4s fade in 1s out 400ms
at 3s
  video "media/intro.mp4" on track shot from 1s duration 7s crossfade 1s
at 10s
  video "media/scene2.mp4" on track shot rate 0.5 duration 5s crossfade 1s

at 5s
  text "Made to move" on track line position 50% 22% size 90 weight bold outline "#000" 4 duration 4s fade in 500ms out 500ms
at 11s
  text "Shop now  →" on track cta position 50% 82% size 96 weight bold color "#16191e" outline "#ffffff" 10 duration 4s fade in 400ms
  image "media/logo.png" on track logo position 50% 12% width 220 duration 4s fade in 400ms
at 12s
  fade music to 0 over 3s
