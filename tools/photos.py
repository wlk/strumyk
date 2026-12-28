"""The photos in resources/, by place and time."""
import os
from pathlib import Path

import texture_lib as tl

ROOT = Path(__file__).resolve().parent.parent
# Photos that lie elsewhere, for example beside a git worktree.
PHOTOS = Path(os.environ.get("STRUMYK_PHOTOS", ROOT / "resources"))


def photo(location, time):
    """A photo by its folder and the time in its name. No two photos of a folder were taken at the same time."""
    found = sorted((PHOTOS / f"location_{location}").glob(f"* {time}.jpg"))
    if not found:
        raise FileNotFoundError(f"Missing photo: {PHOTOS}/location_{location}/… {time}.jpg")
    return tl.load(found[0])


def crop(img, x, y, w, h):
    return img[y : y + h, x : x + w]
