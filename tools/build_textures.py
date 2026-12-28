# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy", "pillow>=11.3", "scipy"]
#
# [tool.uv]
# # Newer versions would write other bytes for the same picture, and the repository keeps every one of them.
# exclude-newer = "2026-12-28T00:00:00Z"
# ///
"""Turn the photos in resources/ into small tileable game textures.

Run:  uv run tools/build_textures.py                 all of them
      uv run tools/build_textures.py moss clay       only these
      STRUMYK_PHOTOS=<folder> uv run ...             photos that lie elsewhere, for example beside a git worktree
      STRUMYK_SCANS=<folder> uv run ...              the same for the scans of earth, which are downloaded once (see scans.py)
Out:  public/textures/<name>.avif      colours
      public/textures/<name>_h.avif    heights, grey; the game works out the slopes (src/render/reliefMaps.ts)
      public/textures/leaves.webp      leaf cut-outs with alpha (4 x 4 cells, see leaf_cutouts.py)

Where the tiles come from is told in ground_textures.py, grass_textures.py, bark_textures.py, wood_textures.py and
stone_textures.py.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import bark_textures  # noqa: E402
import grass_textures  # noqa: E402
import ground_textures  # noqa: E402
import leaf_cutouts  # noqa: E402
import stone_textures  # noqa: E402
import texture_lib as tl  # noqa: E402
import wood_textures  # noqa: E402
from photos import PHOTOS, ROOT, photo  # noqa: E402

OUT = ROOT / "public" / "textures"
# Every player downloads all of them before the walk begins. Below these numbers blocks show on smooth bark.
QUALITY = {"color": 60, "height": 55}
SURFACES = {**ground_textures.JOBS, **grass_textures.JOBS, **bark_textures.JOBS, **wood_textures.JOBS, **stone_textures.JOBS}
LEAVES = "leaves"


def build_surface(name):
    tile = SURFACES[name]()
    tl.save(tile.color, OUT / f"{name}.avif", QUALITY["color"])
    tl.save(tile.height, OUT / f"{name}_h.avif", QUALITY["height"])
    return f"wrote {name}, mean {tile.color.reshape(-1, 3).mean(0).round(3)}"


def build_leaves():
    data = Image.fromarray((np.clip(leaf_cutouts.atlas(photo), 0, 1) * 255).astype(np.uint8), "RGBA")
    data.save(OUT / "leaves.webp", quality=90, method=6, exact=True)
    return "wrote leaves"


def build(name):
    return build_leaves() if name == LEAVES else build_surface(name)


def main(names):
    known = [*SURFACES, LEAVES]
    unknown = [name for name in names if name not in known]
    if unknown:
        raise SystemExit(f"No such texture: {', '.join(unknown)}. There are: {', '.join(known)}")
    if not PHOTOS.is_dir():
        raise SystemExit(f"There are no photos in {PHOTOS}. STRUMYK_PHOTOS names another folder.")
    OUT.mkdir(parents=True, exist_ok=True)
    wanted = list(dict.fromkeys(names)) or known
    workers = max(1, min(len(wanted), (os.cpu_count() or 2) // 2))
    with ProcessPoolExecutor(max_workers=workers) as pool:
        try:
            for line in pool.map(build, wanted):  # raises again what went wrong in a worker
                print(line, flush=True)
        except FileNotFoundError as missing:
            pool.shutdown(cancel_futures=True)
            raise SystemExit(f"{missing}\nThe textures that were written are new, all others are as they were.") from None


if __name__ == "__main__":
    main(sys.argv[1:])
