#!/usr/bin/env bash
# Runs one heavy step (a capture or a long encode) while holding one of two machine-wide slots, so that
# several productions on one computer do not starve each other.
#
#   tools/record/withlock.sh <who> -- <command> [args...]
#
# Waits until a slot is free, runs the command at low priority, frees the slot when it ends (also on failure
# or Ctrl-C). First come, first served: who waits draws a ticket in videos/.queue, and only the oldest ticket may take
# a slot, so that a job of many short commands does not keep another one out. A slot whose holder has not refreshed it for 15 minutes counts as abandoned and is taken over.
set -uo pipefail
who=${1:?usage: withlock.sh <who> -- <command...>}; shift
[ "${1:-}" = "--" ] && shift
root=$(cd "$(dirname "$0")/../.." && pwd)
dir="$root/videos"; mkdir -p "$dir"
slots=("$dir/.busy-a" "$dir/.busy-b")
mine=""
queue="$dir/.queue"; mkdir -p "$queue"
ticket="$queue/$(date +%s%N)-$$"; : > "$ticket"
trap 'rm -f "$ticket"' EXIT
trap 'exit 130' INT TERM
my_turn() { # the oldest ticket whose owner still lives is mine
  local t
  for t in "$queue"/*; do
    [ "$t" = "$ticket" ] && return 0
    kill -0 "${t##*-}" 2>/dev/null && return 1
    rm -f "$t"
  done
  return 0
}
while [ -z "$mine" ]; do
  my_turn && for s in "${slots[@]}"; do
    if mkdir "$s" 2>/dev/null; then mine=$s; break; fi
    # abandoned: not refreshed for 15 minutes
    if [ -d "$s" ] && [ $(( $(date +%s) - $(stat -c %Y "$s" 2>/dev/null || date +%s) )) -gt 900 ]; then
      rm -rf "$s" && mkdir "$s" 2>/dev/null && { mine=$s; break; }
    fi
  done
  [ -z "$mine" ] && sleep 1
done
rm -f "$ticket"
echo "$who $(date '+%H:%M:%S') pid $$" > "$mine/owner"
( while sleep 60; do touch "$mine" 2>/dev/null || exit 0; done ) &
beat=$!
release() { kill "$beat" 2>/dev/null; rm -rf "$mine"; }
trap release EXIT
trap 'exit 130' INT TERM
nice -n 10 "$@"
