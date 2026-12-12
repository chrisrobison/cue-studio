# Cue v0.1 — edit this and click Compile
show "Midnight Frequencies"
bpm 85
key Am
duration 120s
seed fixed

pool drums
  "drums/dusty-break"
  "drums/sidewalk-groove"
  "drums/tape-loop"

pool bass
  "bass/warm-pocket"
  "bass/roundabout"
  "bass/deep-walk"

pool keys
  "keys/rhodes-dream"
  "keys/soft-chords"
  "keys/night-piano"

pool scenes
  "city-lights"
  "rainy-window"
  "retro-grid"

every 32 bars
  background choose scenes on track background fade 2s
  play choose drums on track drums volume 0.34 loop
  play choose bass on track bass volume 0.28 loop
  at 8 bars
    play choose keys on track keys volume 0.20 loop
  at 24 bars
    fade keys to 0 over 4 bars
  at 28 bars
    fade bass to 0 over 4 bars

at 2s
  text "MIDNIGHT FREQUENCIES" position center size 68 color "#f1d9aa" fade in 2s
