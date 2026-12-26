#!/usr/bin/env bash
# services.sh [options of record.mjs]: films services.mjs with the stand-ins and a server with voices behind them
cd "$(dirname "$0")/../../../.."
F=tools/record/scenes/settings
exec env EV_PORT=0 node $F/film.mjs voices run env EV_PORT=8844 node $F/standin.mjs node $F/film.mjs none $F/services.mjs "$@"
