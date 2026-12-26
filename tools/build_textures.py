# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Turn the photos in resources/ into small tileable game textures.

Run:  uv run tools/build_textures.py
Out:  public/textures/<name>.webp      albedo
      public/textures/<name>_n.webp    R,G = normal xy   B = height
      public/textures/leaves.webp      leaf cut-outs with alpha (4 x 2 cells)
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import texture_lib as tl  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "textures"
SIZE = 1024


def photo(location, time):
    path = ROOT / "resources" / f"location_{location}" / f"2026-12-26 {time}.jpg"
    if not path.exists():
        raise SystemExit(f"Missing photo: {path}")
    return tl.load(path)


def crop(img, x, y, w, h):
    return img[y : y + h, x : x + w]


def finish(name, albedo, strength, coarse_weight=0.6):
    height, normal = tl.relief(albedo, strength, coarse_weight=coarse_weight)
    tl.save(albedo, OUT / f"{name}.webp", 88)
    tl.save(np.dstack([normal, height]), OUT / f"{name}_n.webp", 90)
    print("wrote", name, "mean", albedo.reshape(-1, 3).mean(0).round(3))


def litter_a():
    red = crop(photo(1, "11.52.36"), 3700, 2440, 2000, 770)
    red = tl.resize(red, 960, 560)
    red = tl.tame_highlights(tl.delight(red, 90))
    finish("litter_a", tl.quilt(red, SIZE, 300, 90, seed=3, reuse_penalty=0.3), 1.7)


def litter_b():
    orange = crop(photo(2, "11.55.45"), 2700, 1720, 2900, 1480)
    orange = tl.resize(orange, 1305, 900)
    orange = tl.tame_highlights(tl.delight(orange, 90))
    finish("litter_b", tl.quilt(orange, SIZE, 340, 100, seed=5, reuse_penalty=0.3), 1.7)


def soil_tile():
    soil = crop(photo(1, "11.52.31"), 2150 + 540, 1650 + 80, 640, 330)
    soil = tl.delight(tl.resize(soil, 960, 495), 60)
    finish("soil", tl.quilt(soil, SIZE, 260, 80, seed=7, mirror=True, reuse_penalty=0.3), 2.2)


def sand_tile():
    sand = crop(photo(1, "11.52.36"), 3300 + 640, 1500 + 270, 700, 300)
    sand = tl.delight(tl.resize(sand, 900, 500), 50)
    sand = tl.tame_highlights(sand, 0.7, 0.7)
    sand = tl.match_mean(sand, (0.62, 0.53, 0.38), 0.8)
    finish("sand", tl.quilt(sand, SIZE, 260, 90, seed=9, mirror=True, reuse_penalty=0.3), 2.2)


def moss_tile():
    moss = crop(photo(1, "11.52.36"), 367, 2560 + 50, 690, 315)
    moss = tl.delight(tl.resize(moss, 800, 480), 50)
    finish("moss", tl.quilt(moss, SIZE, 220, 70, seed=11, mirror=True, reuse_penalty=0.3), 2.2)


def bark_furrowed():
    furrowed = crop(photo(2, "11.56.24"), 1180, 700, 700, 1500)
    furrowed = tl.unwrap_trunk(
        furrowed, [(0, 208, 490), (500, 123, 445), (1000, 58, 363), (1500, 6, 313)], 512, 1900
    )
    furrowed = tl.delight(furrowed, 70)
    furrowed = np.clip(furrowed * 1.35, 0, 1)
    finish("bark_furrowed", tl.quilt(furrowed, SIZE, 300, 90, seed=13, mirror=True, reuse_penalty=0.3), 2.6, 0.45)


def bark_mossy():
    mossy = crop(photo(1, "11.52.31"), 5050, 500, 660, 1500)
    mossy = tl.unwrap_trunk(mossy, [(0, 231, 517), (750, 175, 475), (1500, 96, 445)], 512, 1900)
    mossy = tl.delight(mossy, 70)
    finish("bark_mossy", tl.quilt(mossy, SIZE, 300, 90, seed=15, mirror=True, reuse_penalty=0.3), 2.6, 0.45)


def bark_smooth():
    smooth = crop(photo(2, "11.56.24"), 3800, 100, 900, 2700)
    smooth = tl.unwrap_trunk(smooth, [(900, 268, 505), (1000, 259, 500), (1900, 168, 416)], 440, 1500)
    smooth = tl.tame_highlights(np.clip(tl.delight(smooth, 60) * 1.7, 0, 1), 0.5, 0.7)
    finish("bark_smooth", tl.quilt(smooth, SIZE, 260, 80, seed=17, mirror=True, reuse_penalty=0.3), 1.6, 0.5)


def deadwood():
    log = crop(photo(1, "11.52.41"), 1500, 300, 3000, 1500)
    log = tl.warp_quad(log, [(1800, 790), (2360, 940), (2360, 1150), (1800, 1025)], 1000, 400)
    log = tl.tame_highlights(tl.delight(log, 60), 0.34, 0.85)
    log = np.rot90(np.clip(log * 1.25, 0, 1)).copy()  # grain runs along V, as on bark
    finish("deadwood", tl.quilt(log, SIZE, 260, 80, seed=19, mirror=True, reuse_penalty=0.3), 2.2, 0.45)


def rock_tile():
    rock = crop(photo(1, "11.52.41"), 1000 + 352, 2100 + 188, 105, 130)
    rock = tl.delight(tl.resize(rock, 420, 510), 60)
    rock = tl.match_mean(rock, (0.42, 0.44, 0.42), 0.7)
    finish("rock", tl.quilt(rock, SIZE, 200, 60, seed=21, mirror=True, reuse_penalty=0.3), 1.6, 0.4)


# Leaves picked by eye: photo, midrib base, midrib tip, width in photo pixels, outline.
LEAVES = [
    ("c", (185, 795), (180, 660), 112, "beech"),
    ("c", (1366, 798), (1484, 796), 92, "beech"),
    ("c", (357, 625), (438, 618), 66, "beech"),
    ("c", (240, 690), (140, 722), 112, "beech"),
    ("b", (538, 372), (574, 545), 104, "beech"),
    ("b", (1132, 325), (1184, 458), 86, "beech"),
    ("c", (1312, 268), (1376, 268), 50, "beech"),
    ("c", (185, 800), (180, 655), 118, "oak"),
]


def leaf_outline(kind, cell):
    """Alpha mask, base at the bottom, tip at the top."""
    v, u = np.meshgrid(np.linspace(1, 0, cell), np.linspace(-1, 1, cell), indexing="ij")
    if kind == "beech":
        half = np.sin(np.pi * np.clip(v, 0, 1) ** 0.86) ** 0.72
        half = half * (1 + 0.035 * np.sin(v * 58))
    else:
        lobes = 0.70 + 0.30 * np.cos(v * np.pi * 2 * 4.2 + 0.7)
        half = np.sin(np.pi * np.clip(v, 0, 1) ** 1.25) ** 0.62 * lobes
    edge = (np.clip(half, 0, 1) * 0.96 - np.abs(u)) * cell * 0.5
    return np.clip(edge + 0.5, 0, 1)


def leaves(cell=256):
    big_c = tl.resize(crop(photo(2, "11.55.55"), 1300, 1100, 2800, 1700), 2800, 1700)
    big_b = crop(photo(2, "11.55.48"), 3080, 950, 900, 700)
    scale = {"c": 2800 / 1800, "b": 900 / 1800}
    atlas = np.zeros((cell * 2, cell * 4, 4), dtype=np.float32)
    for index, (src, base, tip, width, kind) in enumerate(LEAVES):
        img = big_c if src == "c" else big_b
        k = scale[src]
        b, t = np.array(base, np.float32) * k, np.array(tip, np.float32) * k
        axis = t - b
        side = np.array([-axis[1], axis[0]]) / np.linalg.norm(axis) * width * k * 0.39
        b, t = b + axis * 0.09, t - axis * 0.09
        quad = [t - side, t + side, b + side, b - side]
        rgb = tl.warp_quad(img, quad, cell, cell)
        rgb = tl.tame_highlights(rgb, 0.6, 0.5)
        alpha = leaf_outline(kind, cell)
        row, col = divmod(index, 4)
        block = atlas[row * cell : (row + 1) * cell, col * cell : (col + 1) * cell]
        block[..., :3] = rgb  # colour is kept outside the outline: no dark halo in mipmaps
        block[..., 3] = alpha
    data = Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8), "RGBA")
    data.save(OUT / "leaves.webp", quality=90, method=6, exact=True)
    print("wrote leaves")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = [
        litter_a, litter_b, soil_tile, sand_tile, moss_tile,
        bark_furrowed, bark_mossy, bark_smooth, deadwood, rock_tile, leaves,
    ]
    workers = max(1, min(len(jobs), (os.cpu_count() or 2) // 2))
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for job in [pool.submit(job) for job in jobs]:
            job.result()  # re-raises any error from a worker
