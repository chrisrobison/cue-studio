# A classic 300x250 rich-media banner, played live: not a video. Three frames, a CTA that pulses, and a loop.
# Each frame is pinned to the previous with `after`, so adding words to frame 1 and lengthening it moves the rest.
show "Banner 300x250"
size 300x250
fps 30
duration 9s

track bg layer 0
track copy layer 5
track cta layer 8

at 0s
  image "media/bg-cafe.jpg" on track bg fit cover duration 9s
  image "media/logo.png" on track logo position top-right width 46
at 0.3s
  text "Fresh roast." on track copy as f1 position center size 34 weight bold outline "#1b1008" 2 duration 2.6s fade in 300ms out 300ms
after f1
  text "Free Wi-Fi." on track copy as f2 position center size 34 weight bold color "#f1d9aa" outline "#1b1008" 2 duration 2.4s fade in 300ms out 300ms
after f2
  text "Open at 7." on track copy as f3 position 50% 40% size 34 weight bold outline "#1b1008" 2 duration 3s fade in 300ms out 300ms
with f3 + 0.4s
  text "TRY US TODAY  ›" on track cta position 50% 80% size 20 weight bold color "#16191e" outline "#e7b958" 9 duration 2.6s fade in 300ms
