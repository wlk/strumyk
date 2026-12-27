# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Turn the photos in resources/ into small tileable game textures.

Run:  uv run tools/build_textures.py                 all of them
      uv run tools/build_textures.py moss clay       only these
      STRUMYK_PHOTOS=<folder> uv run ...             photos that lie elsewhere, for example beside a git worktree
Out:  public/textures/<name>.webp      albedo
      public/textures/<name>_n.webp    R,G = normal xy   B = height
      public/textures/leaves.webp      leaf cut-outs with alpha (4 x 4 cells, see leaf_cutouts.py)
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import leaf_cutouts  # noqa: E402
import texture_lib as tl  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PHOTOS = Path(os.environ.get("STRUMYK_PHOTOS", ROOT / "resources"))
OUT = ROOT / "public" / "textures"
SIZE = 1024
# Every player downloads all of them before the walk begins. Below these numbers blocks show on smooth bark.
QUALITY = {"albedo": 80, "relief": 80}


def photo(location, time):
    """A photo by its folder and the time in its name. No two photos of a folder were taken at the same time."""
    found = sorted((PHOTOS / f"location_{location}").glob(f"* {time}.jpg"))
    if not found:
        raise FileNotFoundError(f"Missing photo: {PHOTOS}/location_{location}/… {time}.jpg")
    return tl.load(found[0])


def crop(img, x, y, w, h):
    return img[y : y + h, x : x + w]


def finish(name, albedo, strength, coarse_weight=0.6):
    height, normal = tl.relief(albedo, strength, coarse_weight=coarse_weight)
    tl.save(albedo, OUT / f"{name}.webp", QUALITY["albedo"])
    tl.save(np.dstack([normal, height]), OUT / f"{name}_n.webp", QUALITY["relief"])
    print("wrote", name, "mean", albedo.reshape(-1, 3).mean(0).round(3))


def floor(location, time, box, scale, upright=1.25):
    """Leaves on the ground, photographed at a slant: `upright` stretches them to what they look like from above."""
    x, y, w, h = box
    piece = tl.resize(crop(photo(location, time), x, y, w, h), w * scale, h * scale * upright)
    return tl.tame_highlights(tl.delight(piece, 90))


def litter_a():
    pieces = [
        floor(7, "13.16.59", (1000, 300, 2350, 2913), 0.19),
        floor(7, "13.16.59", (3350, 300, 2350, 2913), 0.19),
        floor(7, "13.16.57", (2750, 1150, 2350, 2063), 0.19, 1.6),
        floor(7, "13.16.57", (200, 1150, 2350, 2063), 0.19, 1.6),
    ]
    pieces = [tl.match_mean(piece, (0.532, 0.442, 0.386)) for piece in tl.level(pieces)]
    finish("litter_a", tl.quilt(pieces, SIZE, 300, 90, seed=3, reuse_penalty=0.3), 1.7)


def litter_b():
    orange = crop(photo(2, "11.55.45"), 2700, 1720, 2900, 1480)
    orange = tl.resize(orange, 1305, 900)
    orange = tl.tame_highlights(tl.delight(orange, 90))
    finish("litter_b", tl.quilt(orange, SIZE, 340, 100, seed=5, reuse_penalty=0.3), 1.7)


def litter_c():
    """Bleached oak leaves."""
    pieces = [
        floor(3, "12.49.32", (0, 1950, 3250, 1263), 0.27, 1.4),
        floor(8, "13.22.44", (0, 2420, 2150, 793), 0.4, 1.5),
        floor(3, "12.49.02", (3000, 2150, 2712, 1063), 0.32, 1.4),
    ]
    pieces = [tl.match_mean(piece, (0.545, 0.47, 0.405)) for piece in tl.level(pieces)]
    finish("litter_c", tl.quilt(pieces, SIZE, 300, 90, seed=23, reuse_penalty=0.3), 1.7)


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
    """Feathery moss, as it covers old trunks."""
    pieces = [
        crop(photo(8, "13.22.08"), 5080, 1690, 560, 400),
        crop(photo(8, "13.22.11"), 5290, 1440, 420, 420),
        crop(photo(8, "13.22.48"), 4640, 1760, 1000, 640)[::2, ::2],
    ]
    pieces = [tl.even_out(tl.resize(piece, piece.shape[1] * 1.15, piece.shape[0] * 1.15), 45) for piece in pieces]
    pieces = [tl.match_mean(piece, (0.329, 0.363, 0.237)) for piece in tl.level(pieces)]
    finish("moss", tl.quilt(pieces, SIZE, 220, 70, seed=11, mirror=True, reuse_penalty=0.3), 2.2)


def moss_cushion():
    """Short upright moss that grows in cushions on stumps."""
    clump = photo(4, "12.58.12")
    pieces = [crop(clump, 3040, 1330, 430, 460), crop(clump, 3450, 1340, 430, 460)]
    pieces = [tl.match_mean(piece, (0.32, 0.365, 0.17)) for piece in tl.level([tl.even_out(piece, 45) for piece in pieces])]
    finish("moss_cushion", tl.quilt(pieces, SIZE, 230, 70, seed=25, mirror=True, reuse_penalty=0.3), 2.2)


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
    """Two living beech trunks that lean against each other."""
    trees = photo(6, "13.04.13")
    left = tl.unwrap_trunk(trees, [(1150, 575, 1040), (1643, 456, 930), (2010, 385, 835)], 440, 760)
    right = tl.unwrap_trunk(trees, [(1354, 1000, 1232), (1643, 942, 1194), (2028, 865, 1137), (2560, 740, 1000)], 440, 1520)
    pieces = [tl.even_out(piece, 40) for piece in (left, right[:760], right[760:])]
    pieces = [tl.match_mean(piece, (0.354, 0.34, 0.275)) for piece in tl.level(pieces)]
    finish("bark_smooth", tl.quilt(pieces, SIZE, 280, 100, seed=17, mirror=True, reuse_penalty=0.3), 1.6, 0.5)


def bark_lichen():
    """An oak with grey-green lichen on its ridges."""
    quads = [
        ("13.27.17", [(560, 0), (1240, 0), (640, 1700), (0, 1700)]),
        ("13.27.18", [(820, 0), (1370, 0), (650, 1600), (110, 1600)]),
    ]
    pieces = tl.level([tl.delight(tl.warp_quad(photo(9, time), quad, 340, 850), 60) for time, quad in quads])
    pieces = [tl.match_mean(piece, (0.36, 0.365, 0.3)) for piece in pieces]
    finish("bark_lichen", tl.quilt(pieces, SIZE, 280, 90, seed=27, mirror=True, reuse_penalty=0.3), 2.6, 0.45)


def bark_flaked():
    """Wrinkled grey bark of a beech that has lain for years. The trunk lies: turned, its grain runs along V."""
    trunk, foot = photo(8, "13.22.11"), photo(8, "13.22.08")
    pieces = [
        tl.warp_quad(trunk, [(4230, 1880), (4730, 1975), (4680, 2240), (4180, 2145)], 620, 300),
        tl.warp_quad(trunk, [(4730, 1975), (5230, 2070), (5180, 2335), (4680, 2240)], 620, 300),
        tl.warp_quad(trunk, [(3560, 2165), (4060, 2260), (4060, 2500), (3560, 2430)], 620, 300),
        tl.warp_quad(trunk, [(4060, 2260), (4560, 2365), (4560, 2550), (4060, 2490)], 620, 300),
        tl.warp_quad(foot, [(3180, 1700), (3780, 1760), (3740, 2070), (3140, 1960)], 620, 300),
    ]
    pieces = tl.level([tl.even_out(np.rot90(piece).copy(), 55) for piece in pieces])
    pieces = [tl.match_mean(piece, (0.43, 0.42, 0.37)) for piece in pieces]
    finish("bark_flaked", tl.quilt(pieces, SIZE, 260, 100, seed=29, reuse_penalty=0.4), 2.4, 0.4)


def clay():
    """Yellow sandy clay between the roots of a tree that fell."""
    plate = photo(8, "13.21.33")
    pieces = [crop(plate, *corner, 430, 215) for corner in ((3140, 1395), (3160, 1490), (3530, 1285))]
    pieces = tl.level([tl.even_out(tl.resize(piece, 645, 322), 55) for piece in pieces])
    pieces = [tl.match_mean(piece, (0.62, 0.52, 0.35), 0.85) for piece in pieces]
    finish("clay", tl.quilt(pieces, SIZE, 250, 90, seed=31, mirror="u", reuse_penalty=0.4), 2.2)


def deadwood():
    """Black, crumbling wood of an old stump."""
    stump = photo(4, "12.58.22")
    pieces = [crop(stump, *corner, 430, 340) for corner in ((1920, 2095), (2430, 2110), (2440, 2470))]
    pieces = tl.level([tl.even_out(tl.resize(piece, 500, 400), 45) for piece in pieces])
    pieces = [tl.tame_highlights(tl.match_mean(piece, (0.33, 0.31, 0.29)), 0.5, 0.7) for piece in pieces]
    finish("deadwood", tl.quilt(pieces, SIZE, 280, 100, seed=19, mirror="u", reuse_penalty=0.4), 2.2, 0.45)


def wood_weathered():
    """Poles without bark that turned silver and cracked in the weather."""
    poles = photo(5, "13.00.21")
    quads = [
        [(2790, 1440), (3740, 2150), (3600, 2290), (2760, 1590)],
        [(3800, 1530), (4950, 2120), (4820, 2290), (3690, 1700)],
    ]
    pieces = [np.rot90(tl.warp_quad(poles, quad, 1000, 300)).copy() for quad in quads]
    pieces = tl.level([tl.even_out(tl.tame_highlights(piece, 0.6, 0.6), 40) for piece in pieces])
    pieces = [tl.match_mean(piece, (0.47, 0.435, 0.39)) for piece in pieces]
    finish("wood_weathered", tl.quilt(pieces, SIZE, 260, 110, seed=33, mirror=True, reuse_penalty=0.3), 2.0, 0.4)


# Edge of the sawn face, its bark included, in pixels of the photo; the ground hides its lowest part.
SAWN_EDGE = [
    (2852, 2571), (2825, 2690), (2720, 2745), (2560, 2765), (2375, 2745), (2160, 2690), (2040, 2620), (1955, 2500),
    (1933, 2393), (1945, 2330), (2027, 2295), (2107, 2183), (2259, 2147), (2393, 2161), (2482, 2205), (2607, 2268),
    (2723, 2357), (2799, 2438),
]
SAWN_HEART = (2365, 2540)


def cut_wood():
    """One sawn face that fills the tile: its heart in the middle, the edge at a distance of 0.47."""
    edge = np.array(SAWN_EDGE, np.float32) - SAWN_HEART
    order = np.argsort(np.arctan2(edge[:, 1], edge[:, 0]))
    angles, reach = np.arctan2(edge[:, 1], edge[:, 0])[order], np.hypot(edge[:, 0], edge[:, 1])[order]
    v, u = np.meshgrid(np.linspace(-0.5, 0.5, SIZE), np.linspace(-0.5, 0.5, SIZE), indexing="ij")
    angle, radius = np.arctan2(v, u), np.minimum(np.hypot(u, v) / 0.47, 1.05)
    out = radius * np.interp(angle, angles, reach, period=2 * np.pi)
    face = tl.sample(photo(3, "12.49.02"), SAWN_HEART[0] + out * np.cos(angle), SAWN_HEART[1] + out * np.sin(angle))
    face = tl.match_mean(tl.delight(face, 110, 0.7), (0.5, 0.42, 0.31))
    # Beyond the edge there is only bark: leaves of the forest floor showed there.
    bark = np.clip((np.hypot(u, v) - 0.462) / 0.012, 0, 1)[..., None]
    finish("cut_wood", face * (1 - bark) + np.array([0.2, 0.17, 0.14], np.float32) * bark, 1.4, 0.3)


# A clean piece of one bracket seen from the front: the middle of its upper side, and points on its rim.
BRACKET_HEART = (1810, 1080)
BRACKET_RIM = [(1412, 1480), (1470, 1640), (1580, 1735), (1690, 1775), (1800, 1782)]
# Shares of the tile along v: the upper side down to the rim, then the pores below.
BRACKET_TOP = 0.7
# The piece is repeated this often around the whole bracket, every second time mirrored.
BRACKET_REPEATS = 6


def fungus():
    """Tinder bracket. U goes around it, V from the middle of its upper side over the rim to the pores below."""
    rim = np.array(BRACKET_RIM, np.float32) - BRACKET_HEART
    angles, reach = np.arctan2(rim[:, 1], rim[:, 0]), np.hypot(rim[:, 0], rim[:, 1])
    order = np.argsort(angles)
    rows = round(SIZE * BRACKET_TOP)
    v, u = np.meshgrid(np.linspace(0.14, 0.95, rows), np.arange(SIZE) / SIZE, indexing="ij")
    # Neither the zones nor the repeats look the same all around.
    drift = tl.tiling_noise(SIZE, 2.2, 47)[SIZE // 2]
    there = np.abs(((u + 0.05 * (drift - 0.5)) * BRACKET_REPEATS + 1) % 2 - 1)
    turn = angles.max() + (angles.min() - angles.max()) * there
    out = v ** (1 + 0.35 * (np.roll(drift, SIZE // 3) - 0.5)) * np.interp(turn, angles[order], reach[order])
    top = tl.sample(photo(8, "13.22.02"), BRACKET_HEART[0] + out * np.cos(turn), BRACKET_HEART[1] + out * np.sin(turn))
    # It grew in the shade, where the sky makes everything blue.
    top = np.clip(top * np.array([1.0, 0.94, 0.82], np.float32), 0, 1)
    grain = tl.tiling_noise(SIZE, 0.6, 48)[: SIZE - rows, :, None]
    pores = np.array([0.6, 0.48, 0.37], np.float32) * (0.86 + 0.28 * grain)
    fade = np.linspace(0, 1, SIZE - rows, dtype=np.float32)[:, None, None] ** 0.6
    below = np.broadcast_to(top[-6:].mean((0, 1)), pores.shape) * (1 - fade) + pores * fade
    finish("fungus", np.vstack([top, below]), 1.8, 0.4)


def rock_tile():
    """No photo shows a stone from close enough: granite that ice carried here, with lichen."""
    grains = [tl.tiling_noise(SIZE, 0.75, seed) for seed in (41, 42)]
    pits, clouds, crust = tl.tiling_noise(SIZE, 1.1, 43), tl.tiling_noise(SIZE, 1.9, 44), tl.tiling_noise(SIZE, 1.35, 45)
    light = 0.4 + 0.16 * (clouds - 0.5) + 0.2 * (pits - 0.5)
    stone = light[..., None] * np.array([1.0, 1.02, 0.98], np.float32)
    feldspar = np.clip((grains[0] - 0.68) * 9, 0, 1)[..., None]
    mica = np.clip((grains[1] - 0.74) * 9, 0, 1)[..., None]
    stone = stone * (1 - feldspar * 0.55) + np.array([0.62, 0.55, 0.49], np.float32) * feldspar * 0.55
    stone = stone * (1 - 0.6 * mica)
    lichen = np.clip((crust - 0.72) * 7 + (pits - 0.5) * 1.2, 0, 1)[..., None]
    stone = stone * (1 - lichen * 0.6) + np.array([0.55, 0.6, 0.5], np.float32) * lichen * 0.6
    finish("rock", tl.match_mean(stone, (0.434, 0.467, 0.451)), 1.5, 0.35)


def leaves():
    data = Image.fromarray((np.clip(leaf_cutouts.atlas(photo), 0, 1) * 255).astype(np.uint8), "RGBA")
    data.save(OUT / "leaves.webp", quality=90, method=6, exact=True)
    print("wrote leaves")


JOBS = {
    "litter_a": litter_a, "litter_b": litter_b, "litter_c": litter_c, "soil": soil_tile, "sand": sand_tile,
    "clay": clay, "moss": moss_tile, "moss_cushion": moss_cushion, "bark_furrowed": bark_furrowed,
    "bark_mossy": bark_mossy, "bark_smooth": bark_smooth, "bark_lichen": bark_lichen, "bark_flaked": bark_flaked,
    "deadwood": deadwood, "wood_weathered": wood_weathered, "cut_wood": cut_wood, "fungus": fungus,
    "rock": rock_tile, "leaves": leaves,
}


def main(names):
    unknown = [name for name in names if name not in JOBS]
    if unknown:
        raise SystemExit(f"No such texture: {', '.join(unknown)}. There are: {', '.join(JOBS)}")
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = [JOBS[name] for name in names or JOBS]
    workers = max(1, min(len(jobs), (os.cpu_count() or 2) // 2))
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for job in [pool.submit(job) for job in jobs]:
            job.result()  # re-raises any error from a worker


if __name__ == "__main__":
    main(sys.argv[1:])
