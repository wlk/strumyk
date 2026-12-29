"""Photo scans of ground by others, for what no photo in resources/ shows from close by: earth that was just dug up.

All of them come from Poly Haven, who give everything away under CC0: https://polyhaven.com/license
Such a scan shows the ground from straight above and without light and shade, and brings its real heights with it.
"""
import hashlib
import os
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

import texture_lib as tl
from photos import ROOT

# They are fetched once and kept beside the photos, outside of git.
SCANS = Path(os.environ.get("STRUMYK_SCANS", ROOT / "resources" / "scans"))
SOURCE = "https://dl.polyhaven.org/file/ph-assets/Textures"
SECONDS = 60


@dataclass(frozen=True)
class Scan:
    """One scan: its name on the page of Poly Haven, who made it, and how wide the ground in it is, metres."""

    slug: str
    author: str
    metres: float
    # MD5 of both files, as Poly Haven tells them: nothing else gets into the game.
    colors: str
    heights: str

    @property
    def files(self):
        return (
            (f"jpg/4k/{self.slug}/{self.slug}_diff_4k.jpg", self.colors),
            (f"png/2k/{self.slug}/{self.slug}_disp_2k.png", self.heights),
        )

    def load(self, scale):
        """Colours and height above each other, in so many pixels for a metre. The scan repeats without a seam."""
        size = round(self.metres * scale)
        colors, heights = (_fetched(*file) for file in self.files)
        return np.dstack([tl.resize(tl.load(colors), size, size), _greys(heights, size)])


def _fetched(address, md5):
    path = SCANS / address.rsplit("/", 1)[-1]
    if not path.exists():
        SCANS.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(f"{SOURCE}/{address}", headers={"User-Agent": "texture-tool/1.0"})
        with urllib.request.urlopen(request, timeout=SECONDS) as answer:
            path.write_bytes(answer.read())
    if hashlib.md5(path.read_bytes()).hexdigest() != md5:
        raise SystemExit(f"{path} is not the file that this recipe was made for. Remove it to fetch it again.")
    return path


def _greys(path, size):
    """Heights 0..1. They have more shades than a photo, which would be lost on the way through one."""
    raw = np.asarray(Image.open(path), dtype=np.float32)
    grey = raw if raw.ndim == 2 else raw[..., 0]
    span = grey.max() - grey.min()
    small = Image.fromarray((grey - grey.min()) / span, mode="F").resize((size, size), Image.LANCZOS)
    return np.asarray(small, dtype=np.float32)


# https://polyhaven.com/a/brown_mud_02
FOREST_EARTH = Scan("brown_mud_02", "Rob Tuytel", 1.3, "b5a2c8a792a3e0dbc29e850bfee74eb2", "424a01299369299091f1b8193191e58a")
# https://polyhaven.com/a/brown_mud_dry
SANDY_EARTH = Scan("brown_mud_dry", "Rob Tuytel", 1.3, "38e71eb35e2ab4100f7e9f3cd4e16e66", "1b7de7b312b279652a8955cd2cad2a44")
