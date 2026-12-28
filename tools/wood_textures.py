"""Tiles of dead wood and of what grows on it. Grain runs along V. Each function makes one tile."""
import numpy as np

import texture_lib as tl
from bark_textures import bark_of
from photos import crop, photo

SIZE = 1024


def bark_flaked():
    """Wrinkled grey bark of a beech that has lain for years at location 8. Its pieces are turned upright."""
    trunk, foot = photo(8, "13.22.11"), photo(8, "13.22.08")
    quads = [
        (trunk, ((4180, 2145), (4230, 1880), (4730, 1975), (4680, 2240))),
        (trunk, ((4680, 2240), (4730, 1975), (5230, 2070), (5180, 2335))),
        (trunk, ((3560, 2430), (3560, 2165), (4060, 2260), (4060, 2500))),
        (trunk, ((4060, 2490), (4060, 2260), (4560, 2365), (4560, 2550))),
        (foot, ((3140, 1960), (3180, 1700), (3780, 1760), (3740, 2070))),
    ]
    pieces = [tl.warp_quad(img, quad, 300, 620) for img, quad in quads]
    return bark_of(pieces, (0.43, 0.42, 0.37), 260, 100, seed=29, reuse=0.4, coarse_weight=0.4)


def deadwood():
    """Black, crumbling wood of an old stump."""
    stump = photo(4, "12.58.22")
    pieces = [tl.resize(crop(stump, *corner, 430, 340), 500, 400) for corner in ((1920, 2095), (2430, 2110), (2440, 2470))]
    pieces = [tl.tame_highlights(piece, 0.5, 0.7) for piece in pieces]
    return bark_of(pieces, (0.31, 0.285, 0.26), 280, 100, seed=19, even=(45, 0.85), mirror=True, reuse=0.4, coarse_weight=0.45)


def wood_weathered():
    """Poles without bark that turned silver and cracked in the weather, at location 5."""
    heap, near = photo(5, "13.00.21"), photo(5, "13.00.16")
    pieces = [
        tl.warp_quad(heap, ((2760, 1590), (2790, 1440), (3740, 2150), (3600, 2290)), 300, 1000),
        tl.warp_quad(heap, ((3690, 1700), (3800, 1530), (4950, 2120), (4820, 2290)), 300, 1000),
        tl.warp_quad(near, ((880, 2390), (880, 2262), (1290, 2256), (1290, 2400)), 300, 860),
        tl.warp_quad(near, ((1290, 2400), (1290, 2262), (1690, 2305), (1690, 2440)), 300, 840),
        tl.warp_quad(near, ((2185, 2335), (2235, 2262), (2800, 2520), (2760, 2590)), 280, 1300),
    ]
    return bark_of(pieces, (0.42, 0.385, 0.335), 262, 110, seed=33, even=(40, 0.85), coarse_weight=0.4)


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
    color = face * (1 - bark) + np.array([0.2, 0.17, 0.14], np.float32) * bark
    return tl.Tile(color, tl.heights(color, coarse_weight=0.3, edges="nearest"))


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
    color = np.vstack([top, below])
    return tl.Tile(color, tl.heights(color, coarse_weight=0.4, edges=("nearest", "wrap")))


JOBS = {
    "bark_flaked": bark_flaked,
    "cut_wood": cut_wood,
    "deadwood": deadwood,
    "fungus": fungus,
    "wood_weathered": wood_weathered,
}
