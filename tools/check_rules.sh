#!/usr/bin/env bash
# Checks the rules of CLAUDE.md that neither the compiler nor a test can see. CI runs this for every pull request.
# Files that git ignores are left out; new files that are not committed yet are checked too.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

failed=0

# Shows every line that breaks a rule. Arguments: the rule, the pattern, then where to look, as `git grep` takes it.
forbid() {
  local rule=$1 pattern=$2
  shift 2
  local found
  # git grep ends with 1 when it finds nothing. Anything higher is a mistake in this script and must not pass as "nothing".
  found=$(git grep --untracked -n -E "$pattern" -- "$@") || [[ $? -eq 1 ]]
  if [[ -z "$found" ]]; then
    return 0
  fi
  failed=1
  printf '%s\n%s\n\n' "$rule" "$found" >&2
  # On GitHub the rule also appears next to the line in the pull request.
  if [[ -n "${GITHUB_ACTIONS:-}" ]]; then
    while IFS=: read -r file line _; do
      echo "::error file=$file,line=$line::$rule"
    done <<< "$found"
  fi
}

forbid 'Layers: config, core, world, sim, physics and player must not import from game, render, audio or ui.' \
  "(from|import)[ (]*['\"](\.\./)+(game|render|audio|ui)/" \
  src/config src/core src/world src/sim src/physics src/player ':!src/player/input.ts'

forbid 'Layers: in game/ only shell/, game.ts and testApi.ts know picture, sound and page.' \
  "(from|import)[ (]*['\"](\.\./)+(render|audio|ui)/" \
  src/game ':!src/game/shell' ':!src/game/game.ts' ':!src/game/testApi.ts'

forbid 'Things are put to sleep with PhysicsWorld.rest or layStill. With body.sleep() alone they sink into the ground, see docs/design/things.md.' \
  '\.sleep\(\)|setSleeping\(' \
  src ':!src/physics/slumber.ts'

forbid 'Randomness is seeded with createRandom. Math.random is only for sound and the place of the shovel.' \
  'Math\.random' \
  src ':!src/audio' ':!src/main.ts'

forbid 'Page elements are built with el() from ui/dom.ts, never with markup strings.' \
  'innerHTML|outerHTML|insertAdjacentHTML' \
  src

forbid 'Named exports only.' \
  '^export default' \
  src

exit "$failed"
