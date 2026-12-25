#!/usr/bin/env bash
# Runs one heavy step (a capture or a long encode) while holding one of two machine-wide slots, so that
# several productions on one computer do not starve each other.
#
#   tools/record/withlock.sh <who> -- <command> [args...]
#
# Waits until a slot is free, runs the command at low priority, frees the slot when it ends (also on failure
# or Ctrl-C). A slot whose holder has not refreshed it for 15 minutes counts as abandoned and is taken over.
set -uo pipefail
who=${1:?usage: withlock.sh <who> -- <command...>}; shift
[ "${1:-}" = "--" ] && shift
root=$(cd "$(dirname "$0")/../.." && pwd)
dir="$root/videos"; mkdir -p "$dir"
slots=("$dir/.busy-a" "$dir/.busy-b")
mine=""
while [ -z "$mine" ]; do
  for s in "${slots[@]}"; do
    if mkdir "$s" 2>/dev/null; then mine=$s; break; fi
    # abandoned: not refreshed for 15 minutes
    if [ -d "$s" ] && [ $(( $(date +%s) - $(stat -c %Y "$s" 2>/dev/null || date +%s) )) -gt 900 ]; then
      rm -rf "$s" && mkdir "$s" 2>/dev/null && { mine=$s; break; }
    fi
  done
  [ -z "$mine" ] && sleep 15
done
echo "$who $(date '+%H:%M:%S') pid $$" > "$mine/owner"
( while sleep 60; do touch "$mine" 2>/dev/null || exit 0; done ) &
beat=$!
release() { kill "$beat" 2>/dev/null; rm -rf "$mine"; }
trap release EXIT
trap 'exit 130' INT TERM
nice -n 10 "$@"
