# Presentation: an auto-advancing deck. Slides are chained with `after NAME`, so changing one slide's length
# re-times everything behind it, and bullets are placed relative to their slide with `at NAME.start + T`.
show "Pitch Deck"
size 1920x1080
fps 30
duration 66s

track bg layer 0
track slide layer 5
track number layer 9

at 0s
  image "media/bg-deck.jpg" on track bg fit cover
  image "media/logo.png" on track logo position bottom-right width 110 opacity 0.8

# 1 · title
at 0s
  text "Northwind Labs" on track slide as s1
    position 50% 45%
    size 140
    weight bold
    duration 8s
    fade in 1s out 600ms
  text "Seed round · 2027" on track subtitle
    position 50% 58%
    size 52
    color "#7fc4f2"
    weight 300
    duration 8s
    fade in 1.5s out 600ms

# 2 · problem
after s1
  text "The problem" on track slide as s2 position 50% 14% size 92 weight bold color "#f1d9aa" duration 14s fade in 500ms out 500ms
at s2.start + 1.5s
  text "Teams cut video by hand for every screen" on track b1 position 50% 36% size 58 duration 12.5s fade in 600ms out 400ms
at s2.start + 4s
  text "Each format is a new project" on track b2 position 50% 50% size 58 duration 10s fade in 600ms out 400ms
at s2.start + 6.5s
  text "Nothing is versioned, nothing is reusable" on track b3 position 50% 64% size 58 duration 7.5s fade in 600ms out 400ms

# 3 · solution
after s2
  text "Cue" on track slide as s3 position 50% 14% size 92 weight bold color "#f1d9aa" duration 14s fade in 500ms out 500ms
at s3.start + 1.5s
  text "Describe media in plain text" on track b1 position 50% 36% size 58 duration 12.5s fade in 600ms out 400ms
at s3.start + 4s
  text "One timeline plays everywhere: web, signage, video" on track b2 position 50% 50% size 58 duration 10s fade in 600ms out 400ms
at s3.start + 6.5s
  text "Diff it, review it, ship it" on track b3 position 50% 64% size 58 duration 7.5s fade in 600ms out 400ms

# 4 · traction
after s3
  text "Traction" on track slide as s4 position 50% 14% size 92 weight bold color "#f1d9aa" duration 14s fade in 500ms out 500ms
at s4.start + 1.5s
  text "212" on track b1 position 25% 42% size 200 weight bold color "#7fc4f2" duration 12.5s fade in 600ms out 400ms
  text "screens live" on track b1b position 25% 60% size 48 weight 300 duration 12.5s fade in 600ms out 400ms
at s4.start + 4s
  text "38" on track b2 position 50% 42% size 200 weight bold color "#7fc4f2" duration 10s fade in 600ms out 400ms
  text "teams" on track b2b position 50% 60% size 48 weight 300 duration 10s fade in 600ms out 400ms
at s4.start + 6.5s
  text "9 min" on track b3 position 75% 42% size 200 weight bold color "#7fc4f2" duration 7.5s fade in 600ms out 400ms
  text "to ship a change" on track b3b position 75% 60% size 48 weight 300 duration 7.5s fade in 600ms out 400ms

# 5 · ask
after s4
  text "Thank you" on track slide as s5 position 50% 44% size 130 weight bold duration 16s fade in 800ms out 1s
at s5.start + 1.5s
  text "hello@northwind.example" on track b1 position 50% 60% size 56 color "#7fc4f2" weight 300 duration 14.5s fade in 800ms out 1s

# slide counter, replaced on the same track at each slide start
at s1.start
  text "1 / 5" on track number position bottom-left size 34 color "#8a96aa" duration 8s
at s2.start
  text "2 / 5" on track number position bottom-left size 34 color "#8a96aa" duration 14s
at s3.start
  text "3 / 5" on track number position bottom-left size 34 color "#8a96aa" duration 14s
at s4.start
  text "4 / 5" on track number position bottom-left size 34 color "#8a96aa" duration 14s
at s5.start
  text "5 / 5" on track number position bottom-left size 34 color "#8a96aa" duration 16s
