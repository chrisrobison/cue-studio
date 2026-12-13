# Event countdown: ten numbers, a beep on each second, and a music bed that swells to the launch.
# Plain `at` lines and a single fade automation: the whole script is the timeline.
show "Launch Countdown"
size 1280x720
fps 30
duration 14s

at 0s
  image "media/bg-launch.jpg" on track bg fit cover
  audio "media/music.mp3" on track music volume 0 loop
  text "T-MINUS" on track label position 50% 22% size 54 color "#b79be0" weight 300
at 0s
  fade music to 0.9 over 10s

at 0s
  text "10" on track num size 320 weight bold outline "#1b0f3a" 4 duration 1s fade out 300ms
  audio "media/beep.mp3" on track beep
at 1s
  text "9" on track num size 320 weight bold outline "#1b0f3a" 4 duration 1s fade out 300ms
  audio "media/beep.mp3" on track beep
at 2s
  text "8" on track num size 320 weight bold outline "#1b0f3a" 4 duration 1s fade out 300ms
  audio "media/beep.mp3" on track beep
at 3s
  text "7" on track num size 320 weight bold outline "#1b0f3a" 4 duration 1s fade out 300ms
  audio "media/beep.mp3" on track beep
at 4s
  text "6" on track num size 320 weight bold outline "#1b0f3a" 4 duration 1s fade out 300ms
  audio "media/beep.mp3" on track beep
at 5s
  text "5" on track num size 320 weight bold outline "#1b0f3a" 4 duration 1s fade out 300ms color "#f5b971"
  audio "media/beep.mp3" on track beep
at 6s
  text "4" on track num size 320 weight bold outline "#1b0f3a" 4 duration 1s fade out 300ms color "#f5b971"
  audio "media/beep.mp3" on track beep
at 7s
  text "3" on track num size 320 weight bold outline "#1b0f3a" 4 duration 1s fade out 300ms color "#f58a71"
  audio "media/beep.mp3" on track beep
at 8s
  text "2" on track num size 320 weight bold outline "#1b0f3a" 4 duration 1s fade out 300ms color "#f58a71"
  audio "media/beep.mp3" on track beep
at 9s
  text "1" on track num size 320 weight bold outline "#1b0f3a" 4 duration 1s fade out 300ms color "#ff4d4d"
  audio "media/beep.mp3" on track beep
at 10s
  text "LIFTOFF" on track num size 190 weight bold color "#ffffff" outline "#5a1f6b" 5 duration 4s fade in 200ms out 1.5s
  text "🚀" on track icon position 50% 72% size 150 duration 4s fade in 200ms out 1.5s
  audio "media/beep.mp3" on track beep volume 1
at 11s
  fade music to 0 over 3s
