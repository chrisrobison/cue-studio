# Broadcast graphics: lower thirds, a LIVE bug and a headline ticker over video.
# Titles are pinned to their name card with `with NAME + T`, so retiming a name card moves its title with it.
show "Evening Report"
size 1920x1080
fps 30
duration 24s

pool headlines
  "MARKETS: Tech shares rally as rates hold steady"
  "WEATHER: Clear skies expected through the weekend"
  "TRANSIT: Harbour line back to full service"
  "SPORT: Late goal seals the derby"

at 0s
  video "media/reporter.mp4" on track video duration 24s loop fit cover volume 0
  audio "media/music.mp3" on track music volume 0.25 fade in 2s
  audio "media/cue-overture.mp3" on track sting volume 0.9 duration 3s   # the opening sting
  text "● LIVE" on track live position top-left size 44 weight bold color "#ff4d4d" outline "#000" 3 duration 24s

at 2.5s
  text "Maya Okafor" on track name as lt1 position 5% 76% size 64 weight bold outline "#000" 4 duration 5s fade in 300ms out 300ms
with lt1
  text "Harbour Authority spokesperson" on track role position 5% 84% size 36 weight 300 color "#f1d9aa" outline "#000" 3 duration 5s fade in 500ms out 300ms
at 10s
  text "Dr. Ilan Peretz" on track name as lt2 position 5% 76% size 64 weight bold outline "#000" 4 duration 5s fade in 300ms out 300ms
with lt2
  text "Transport economist, Northwind University" on track role position 5% 84% size 36 weight 300 color "#f1d9aa" outline "#000" 3 duration 5s fade in 500ms out 300ms
at 17.5s
  text "Priya Raman" on track name as lt3 position 5% 76% size 64 weight bold outline "#000" 4 duration 5s fade in 300ms out 300ms
with lt3
  text "Reporting from downtown" on track role position 5% 84% size 36 weight 300 color "#f1d9aa" outline "#000" 3 duration 5s fade in 500ms out 300ms

# ticker: a new headline every 6 s, along the bottom edge, whenever no lower third is up
every 6s
  text choose headlines on track ticker position bottom size 38 weight bold outline "#000" 3 duration 5.5s fade in 300ms out 300ms
