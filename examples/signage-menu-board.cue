# Digital signage: a café menu board that loops all day.
# Three panels rotate every 20 s; the third is "today's special", picked from a pool by the date (seed daily),
# so every screen shows the same special on the same day and a different one tomorrow.
show "Café Menu Board"
size 1920x1080
fps 30
duration 60s
seed daily

pool specials
  "Cortado + almond croissant\n$6.50"
  "Cold brew + lemon poppyseed loaf\n$7.00"
  "Oat latte + cardamom bun\n$7.25"
  "Flat white + ham & gruyère toastie\n$11.50"

track bg layer 0
track panel layer 5
track footer layer 9

at 0s
  image "media/bg-cafe.jpg" on track bg fit cover
  image "media/logo.png" on track logo position top-right width 150
  text "TODAY AT THE COUNTER" on track header position top size 54 color "#f1d9aa" weight 300
  text "Open 7am – 6pm  ·  Free Wi-Fi  ·  Oat & almond milk on request" on track footer position bottom size 28 color "#d9c7a3"

at 0s
  text "COFFEE\n\nEspresso ............. 3.00\nCortado .............. 3.75\nFlat white ........... 4.50\nLatte ................ 4.75\nCold brew ............ 5.00" on track panel
    position center
    size 64
    outline "#1b1008" 2
    duration 20s
    fade in 700ms out 700ms
at 20s
  text "FROM THE OVEN\n\nButter croissant ...... 4.25\nAlmond croissant ..... 5.00\nCardamom bun ......... 4.50\nHam & gruyère toastie  9.50" on track panel
    position center
    size 64
    outline "#1b1008" 2
    duration 20s
    crossfade 1s
at 40s
  text "TODAY'S SPECIAL" on track special-label
    size 40
    color "#e7b958"
    position 50% 30%
    duration 20s
    fade in 700ms out 700ms
  text choose specials on track panel
    position center
    size 78
    color "#f1d9aa"
    outline "#1b1008" 2
    duration 20s
    crossfade 1s
