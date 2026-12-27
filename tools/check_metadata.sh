#!/usr/bin/env bash
# Fails if a picture still carries what a camera or an editing program wrote into it: place, time, device, author.
# The textures are cut from photos of real places, and the repository and the game are public.
# CI runs this for every pull request. Files that git ignores are left out, so the photos in resources/ keep their data.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

if ! command -v exiftool > /dev/null; then
  echo "exiftool is missing: brew install exiftool, or apt-get install libimage-exiftool-perl" >&2
  exit 1
fi

# Kinds of pictures that can carry such data. Letter case is ignored: cameras write .JPG.
KINDS=(webp png jpg jpeg avif heic gif tif tiff ico svg)
# EXIF holds the place, the time and the camera. The other groups repeat that or name the author and the program.
CAMERA_DATA=(-EXIF:all -XMP:all -IPTC:all -MakerNotes:all -Photoshop:all)

pictures=()
for kind in "${KINDS[@]}"; do pictures+=(":(icase)*.$kind"); done

failed=0
while IFS= read -r -d '' picture; do
  # Deleted, but the deletion is not committed yet.
  if [[ ! -e "$picture" ]]; then
    continue
  fi
  if ! found=$(exiftool -q -q -a -G1 -s "${CAMERA_DATA[@]}" "$picture"); then
    echo "exiftool cannot read $picture" >&2
    exit 1
  fi
  if [[ -n "$found" ]]; then
    failed=1
    printf '%s\n%s\n\n' "$picture" "$found" >&2
    # On GitHub the file is also marked in the pull request.
    if [[ -n "${GITHUB_ACTIONS:-}" ]]; then
      echo "::error file=$picture::This picture carries metadata. Save it again without, as tools/texture_lib.py does."
    fi
  fi
done < <(git ls-files -z --cached --others --exclude-standard -- "${pictures[@]}")

exit "$failed"
