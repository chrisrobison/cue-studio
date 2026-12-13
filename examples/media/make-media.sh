#!/bin/sh
# Regenerates the synthetic audio stand-ins used by the examples (needs ffmpeg). Images, video, music.mp3 and logo.png
# are real files and are not generated here.
set -e
cd "$(dirname "$0")"
# Photos (bg-*.jpg, photo-*.jpg) and video (intro.mp4, scene2.mp4) are real stock media, not generated:
# see CREDITS.md for sources and licences.

# stand-ins for recorded audio: a "voice" (syllable-like tone bursts) and a short beep
ffmpeg -y -v error -f lavfi -i "aevalsrc='0.9*sin(2*PI*(170+35*sin(2*PI*1.3*t))*t)*pow(abs(sin(2*PI*2.6*t)),0.6)*(0.6+0.4*sin(2*PI*0.4*t))':s=22050:d=12" -ac 1 -q:a 6 voice.mp3
ffmpeg -y -v error -f lavfi -i "sine=frequency=1000:sample_rate=44100:duration=0.25" -af "afade=t=out:st=0.18:d=0.07" -ac 1 -q:a 4 beep.mp3
