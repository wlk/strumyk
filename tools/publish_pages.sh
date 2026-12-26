#!/usr/bin/env bash
# Publishes dist/ as the only commit of the branch gh-pages, which GitHub Pages serves.
# CI runs this after every change of main. Run `npm run build` first when calling it by hand.
set -euo pipefail

root=$(git rev-parse --show-toplevel)
git_dir=$(git rev-parse --absolute-git-dir)
source=$(git rev-parse --short HEAD)

if [[ ! -f "$root/dist/index.html" ]]; then
  echo "dist/index.html is missing: run 'npm run build' first" >&2
  exit 1
fi

# A separate index: neither the working tree nor staged changes are touched.
index_dir=$(mktemp -d)
trap 'rm -rf "$index_dir"' EXIT
export GIT_INDEX_FILE="$index_dir/index"

# Without this file GitHub would run the site through Jekyll.
touch "$root/dist/.nojekyll"
(cd "$root/dist" && git --git-dir="$git_dir" --work-tree=. add --all --force .)

tree=$(git write-tree)
commit=$(git commit-tree "$tree" -m "Publish $source")
# The branch holds build output only, so its history is replaced instead of growing by 5 MB each time.
git push --force origin "$commit:refs/heads/gh-pages"
