#!/usr/bin/env bash
# Publishes the relay for rooms, but only if it differs from the one that runs: publishing ends all rooms that are open.
# CI runs this after every change of main. ROOMS_ADDRESS is the address of the relay, as the game is built with it.
set -euo pipefail

: "${ROOMS_ADDRESS:?is the address of the relay, for example wss://strumyk-rooms.example.workers.dev}"
cd "$(git rev-parse --show-toplevel)/server"

# The bundle holds everything that the relay imports, also from the game: a list of files would miss something one day.
npm run check
source=$(cat dist/index.js wrangler.jsonc | git hash-object --stdin)

# wss:// becomes https://. A relay that does not answer is published again, but not because of one lost request.
running=$(curl --silent --show-error --fail --max-time 20 --retry 3 --retry-delay 1 --retry-connrefused "${ROOMS_ADDRESS/#ws/http}") || running=''
if grep --quiet --line-regexp --fixed-strings "Source: $source" <<< "$running"; then
  echo "The relay runs this code already: the open rooms stay."
  exit 0
fi
npm run deploy -- --var "SOURCE:$source"
