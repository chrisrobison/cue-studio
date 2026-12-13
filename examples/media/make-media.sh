#!/bin/sh
# Regenerates the synthetic media used by the examples (needs ffmpeg). intro.mp4, scene2.mp4, music.mp3 and logo.png
# are the original samples and are not generated here.
set -e
cd "$(dirname "$0")"
bg() { # name WxH c0 c1 c2 seed
  ffmpeg -y -v error -f lavfi -i "gradients=s=$2:c0=$3:c1=$4:c2=$5:nb_colors=3:seed=$6:speed=0.0001:duration=1:rate=1" -frames:v 1 -q:v 4 "$1.jpg"
}
bg bg-cafe      1920x1080 0x3b2314 0x8a5a2b 0x1b1008 11
bg bg-lobby     1920x1080 0x0b2545 0x13315c 0x1d6fa5 12
bg bg-deck      1920x1080 0x10131a 0x1d2a44 0x0a0c11 13
bg bg-launch    1920x1080 0x050510 0x1b0f3a 0x5a1f6b 14
bg bg-vertical  1080x1920 0x3a0f2e 0xc2475a 0xf0a35e 15
bg photo-1 1600x900 0x2e7d6b 0xf2d388 0x1b3a4b 21
bg photo-2 1600x900 0xc2475a 0xf5b971 0x3a1c4d 22
bg photo-3 1600x900 0x3c6e9f 0xcfe8f3 0x0f2742 23
bg photo-4 1600x900 0x7a9e4a 0xf6e7a1 0x2d4a22 24
bg photo-5 1600x900 0x8a3b8f 0xf19ac6 0x24113a 25
# stand-ins for recorded audio: a "voice" (syllable-like tone bursts) and a short beep
ffmpeg -y -v error -f lavfi -i "aevalsrc='0.9*sin(2*PI*(170+35*sin(2*PI*1.3*t))*t)*pow(abs(sin(2*PI*2.6*t)),0.6)*(0.6+0.4*sin(2*PI*0.4*t))':s=22050:d=12" -ac 1 -q:a 6 voice.mp3
ffmpeg -y -v error -f lavfi -i "sine=frequency=1000:sample_rate=44100:duration=0.25" -af "afade=t=out:st=0.18:d=0.07" -ac 1 -q:a 4 beep.mp3
