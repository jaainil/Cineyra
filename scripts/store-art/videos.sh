#!/usr/bin/env bash
# videos.sh preview <iphone|ipad> | videos.sh loop <header|search|event-card|event-details>
# Expects footage frames in $FRAMES/<device>/<scene>/ (scripts/store-capture/footage.mjs).
set -euo pipefail
cd "$(dirname "$0")/../.."
FRAMES=${FRAMES:-.expo/store-frames}; out=store-assets/app-store; work=$FRAMES/$2-$1; mkdir -p "$work"
export LOOP_DIR=$FRAMES/iphone/loop
colour=(-pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv)
frames() { # target count workers
  local step=$(( ($2 + $3 - 1) / $3 ))
  seq 0 "$step" $(( $2 - 1 )) | xargs -P "$3" -I{} sh -c "e=\$(( {} + $step )); node scripts/store-art/render.mjs video:$1:{}:\$(( e < $2 ? e : $2 )):$work" >/dev/null
}
if [ "$1" = preview ]; then
  size=$([ "$2" = iphone ] && echo 886x1920 || echo 1200x1600)
  frames "end-$2" 84 2
  inputs=(); graph=""; last=""; at=0; i=0; fade=0.3
  for dir in "$FRAMES/$2"/{library,mood,rate,profile,calendar} "$work"; do
    n=$(find "$dir" -name '*.jpg' | wc -l)
    inputs+=(-framerate 30 -i "$dir/%04d.jpg")
    graph+="[$i:v]scale=${size/x/:}:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1,settb=1/30[v$i];"
    if [ $i = 0 ]; then last=v0; at=$(echo "scale=4;$n/30" | bc)
    else graph+="[$last][v$i]xfade=transition=fade:duration=$fade:offset=$(echo "scale=4;$at-$fade" | bc)[x$i];"; last=x$i; at=$(echo "scale=4;$at-$fade+$n/30" | bc); fi
    i=$((i + 1))
  done
  node scripts/store-art/music.mjs "$work/music.wav" "$at"
  mkdir -p $out/previews
  ffmpeg -v error -y "${inputs[@]}" -i "$work/music.wav" -filter_complex "${graph}[$i:a]aecho=0.8:0.6:90|170|260:0.32|0.22|0.14,lowpass=f=6500,loudnorm=I=-18:TP=-2,aresample=48000,afade=t=in:d=0.8,afade=t=out:st=$(echo "$at-1.8" | bc):d=1.8[a]" \
    -map "[$last]" -map "[a]" -t "$at" -r 30 -c:v libx264 -preset fast -profile:v high -level 4.0 -b:v 11M -minrate 11M -maxrate 11M -bufsize 11M -x264-params nal-hrd=cbr \
    "${colour[@]}" -c:a aac -b:a 256k -ar 48000 -ac 2 -movflags +faststart "$out/previews/$2-preview-$size.mp4"
else
  frames "$2" 300 4
  case $2 in header) f=creative/product-page-header-3840x1646;; search) f=creative/search-results-2880x1920;; event-card) f=in-app-event/event-card-3840x2160;; *) f=in-app-event/event-details-2160x3840;; esac
  size=${f##*-} # 3:2 at 3840 wide would need H.264 level 6, so search is delivered at 2880
  ffmpeg -v error -y -framerate 30 -i "$work/%04d.jpg" -vf "scale=${size/x/:}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1" -c:v libx264 -preset fast -crf 17 -profile:v high "${colour[@]}" -an -movflags +faststart "$out/$f.mp4"
fi
rm -rf "$work"
echo "$1 $2 done"
