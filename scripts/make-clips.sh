#!/bin/sh
# Regenerates the neutral test clips (a moving grey shape and a tone): 1 to 3 are portrait and
# two seconds long, 4 is landscape and 5 portrait, both long enough to be paused by a test.
# The committed files are the source of truth; run this only to change them.
set -eu
out="$(dirname "$0")/../mock/clips"

# make_clip <number> <width> <height> <seconds>
make_clip() {
  ffmpeg -loglevel error -y \
    -f lavfi -i "color=c=0x374151:s=$2x$3:d=$4:r=24,drawbox=x='mod(t*120*$1,$2)':y=$3*5/12:w=60:h=60:color=0x9ca3af:t=fill" \
    -f lavfi -i "sine=frequency=$((220 * $1)):duration=$4" \
    -c:v libx264 -preset veryslow -crf 36 -pix_fmt yuv420p -g 12 \
    -c:a aac -b:a 24k -ac 1 \
    -map_metadata -1 -fflags +bitexact -flags:v +bitexact -flags:a +bitexact \
    -movflags +faststart "$out/clip-$1.mp4"
}

for n in 1 2 3; do
  make_clip "$n" 270 480 2
done
make_clip 4 480 270 12
make_clip 5 270 480 12
