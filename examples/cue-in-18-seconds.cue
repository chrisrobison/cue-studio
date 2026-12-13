# Cue in 18 seconds: the flagship. Four beats chained with `after`, so lengthening one beat moves every later beat.
# Words are pinned to their beat with `with`/`at NAME.start + T`, and the ticks are audio clips pinned the same way:
# the sound and the picture can't drift apart because neither has a clock of its own.
# Layout is explicit (text sizes and % positions), so the Portrait and Square experiments rewrite those lines on purpose.
show "Cue: multimedia as code"
size 1280x720
fps 30
bpm 120
duration 18s

track footage layer 0
track tint layer 1
track words layer 5
track mark layer 8

# One video layer and one image layer, shared by every beat.
at 0s
  video "media/intro.mp4" on track footage loop opacity 0.5 duration 18s
  image "media/bg-launch.jpg" on track tint opacity 0.55 fit cover duration 18s
  audio "media/music.mp3" on track music volume 0.55 fade in 1.5s

# 1: the idea
at 0.5s
  text "Multimedia" on track words as b1 position 50% 40% size 110 weight bold outline "#050510" 4 duration 4s fade in 600ms out 500ms
  text "as code." on track words2 position 50% 58% size 110 weight bold color "#e7b958" outline "#050510" 4 duration 3.5s fade in 600ms out 500ms
at b1.start + 1s
  audio "media/beep.mp3" on track tick volume 0.5

# 2: one language, one timeline
after b1
  text "One language." on track words as b2 position 50% 38% size 84 weight bold outline "#050510" 4 duration 3.5s fade in 400ms out 400ms
with b2 + 1.2s
  text "One timeline." on track words3 position 50% 56% size 84 weight bold color "#7fc4f2" outline "#050510" 4 duration 2.3s fade in 400ms out 400ms
with b2
  audio "media/beep.mp3" on track tick volume 0.5

# 3: human-readable, version-controlled
after b2
  text "Human-readable." on track words as b3 position 50% 30% size 84 weight bold outline "#050510" 4 duration 4.5s fade in 400ms out 400ms
with b3 + 1.5s
  text "Version-controlled." on track words3 position 50% 46% size 84 weight bold color "#e7b958" outline "#050510" 4 duration 3s fade in 400ms out 400ms
with b3 + 2.2s
  text "show \"Cue\"  ·  at 0s  ·  after b3" on track code position 50% 66% size 40 font "Menlo" color "#9ec97a" outline "#050510" 3 duration 2.3s fade in 300ms out 300ms
with b3
  audio "media/beep.mp3" on track tick volume 0.5

# 4: write it, play it, ship it
after b3
  text "Write it." on track words as b4 position 50% 32% size 100 weight bold outline "#050510" 4 duration 5s fade in 300ms out 600ms
with b4 + 1s
  text "Play it." on track words3 position 50% 50% size 100 weight bold color "#7fc4f2" outline "#050510" 4 duration 4s fade in 300ms out 600ms
with b4 + 2s
  text "Ship it." on track code position 50% 68% size 100 weight bold color "#e7b958" outline "#050510" 4 duration 3s fade in 300ms out 600ms
with b4 + 2.5s
  image "media/logo.png" on track mark position 50% 88% width 140 duration 2.5s fade in 400ms out 600ms
with b4
  audio "media/beep.mp3" on track tick volume 0.5
at 15.5s
  fade music to 0 over 2.5s
