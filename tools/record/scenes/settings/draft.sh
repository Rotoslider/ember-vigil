#!/usr/bin/env bash
# draft.sh <ai> <scene> [options…]: a quarter-size take into videos/raw/settings/draft
cd "$(dirname "$0")/../../../.."; ai=$1; scene=$2; shift 2
exec tools/record/withlock.sh settings -- node tools/record/scenes/settings/film.mjs "$ai" "tools/record/scenes/settings/$scene.mjs" --size 1280x720 --out videos/raw/settings/draft "$@"
