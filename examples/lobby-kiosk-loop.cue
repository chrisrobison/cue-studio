# Time-based looping kiosk: a lobby screen that never ends.
# `every 30s` repeats the same two-card cycle for the whole composition; the tip on the second card is drawn from
# a pool with a different pick on every cycle. Play it with `loop` (or <cue-player loop>) and it runs unattended.
show "Lobby Kiosk"
size 1920x1080
fps 30
duration 5m
seed per-airing

pool tips
  "Badge in at the turnstile, then take the lifts on your left."
  "Visitors: please sign in at the front desk and wear your badge."
  "Fire assembly point is in the car park behind the building."
  "The café on level 2 is open until 4 pm."
  "Wi-Fi: Northwind-Guest. The password is on your visitor badge."
  "Need a quiet room? Ask at reception; rooms are first come, first served."

at 0s
  image "media/bg-lobby.jpg" on track bg fit cover
  image "media/logo.png" on track logo position top-left width 140 opacity 0.9
  text "NORTHWIND LABS  ·  LEVEL 1" on track footer position bottom size 30 color "#9ec7e8" weight 300

every 30s
  text "Welcome to Northwind Labs" on track card
    position center
    size 96
    outline "#0b2545" 2
    duration 13s
    fade in 800ms out 800ms
  at 15s
    text "DID YOU KNOW?" on track card-label
      position 50% 34%
      size 40
      color "#7fc4f2"
      duration 13s
      fade in 800ms out 800ms
    text choose tips on track card
      position center
      size 62
      duration 13s
      fade in 800ms out 800ms
