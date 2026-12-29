#!/usr/bin/env bash
set -euo pipefail
mkdir -p out
for scene in "$@"; do
  node tools/native/render.js "$scene" 1536 30 | ffmpeg -hide_banner -loglevel error -y -f rawvideo -pixel_format rgba -video_size 1536x960 -framerate 30 -i - -vf scale=1152:720:flags=lanczos -c:v libx264 -threads 3 -crf 15 -pix_fmt yuv420p -movflags +faststart "out/three-sdf-$scene.mp4"
done
