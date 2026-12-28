"""Tiles of living bark. U goes around the trunk, V along it. Each function makes one tile."""
from dataclasses import dataclass

import numpy as np

import texture_lib as tl
from photos import photo

SIZE = 1024


@dataclass(frozen=True)
class Trunk:
    """A trunk in a photo by its edges, from top to bottom: (y, left, right) in pixels of the photo."""

    location: int
    time: str
    edges: tuple
    # Pixels across the visible half, and along the trunk, after unrolling.
    size: tuple
    half_angle: float = 58.0

    def unrolled(self):
        return tl.unwrap_trunk(photo(self.location, self.time), self.edges, *self.size, self.half_angle)


def halves(piece, count=2, overlap=0.12):
    """A long strip in pieces that overlap a little, so that light and shade are evened out for each."""
    height = piece.shape[0]
    step, extra = height / count, height * overlap / count
    return [piece[max(0, int(n * step - extra)) : min(height, int((n + 1) * step + extra))] for n in range(count)]


def bark_of(pieces, mean, block, overlap, seed, even=(55, 0.85), mirror=False, colours=1.0, reuse=0.3, **relief):
    evened = [tl.even_out(tl.tame_highlights(piece, 0.7, 0.6), *even) for piece in pieces]
    alike = [tl.match_mean(piece, mean, colours) for piece in tl.level(evened)]
    color = tl.match_mean(tl.quilt(alike, SIZE, block, overlap, seed=seed, mirror=mirror, reuse_penalty=reuse), mean, colours)
    # The game lays a tile around a trunk from the foot upward, so its first row is the lowest one.
    upright = color[::-1]
    return tl.Tile(upright, tl.heights(upright, **relief))


# Two old trunks at the edge of location 10, each only where the light falls from the side: the photo, corners as in BIRCH, and
# the size of the piece. The other sides are wet and glitter.
FURROWS = (
    ("13.41.36", ((10, 500), (255, 500), (380, 960), (130, 960)), (330, 600)),
    ("13.41.36", ((125, 940), (375, 940), (498, 1400), (250, 1400)), (330, 600)),
    ("13.41.36", ((0, 90), (172, 90), (262, 510), (85, 510)), (240, 560)),
    ("13.41.56", ((1120, 300), (1280, 300), (1370, 1200), (1200, 1200)), (270, 1050)),
    ("13.41.56", ((1200, 1180), (1368, 1180), (1500, 2000), (1325, 2000)), (280, 980)),
)


def bark_furrowed():
    """Long plates of bark with deep furrows between them."""
    pieces = [tl.tame_highlights(tl.warp_quad(photo(10, time), quad, *size), 0.45, 0.7) for time, quad, size in FURROWS]
    tile = bark_of(pieces, (0.33, 0.3, 0.265), 225, 80, seed=13, even=(55, 0.92), reuse=0.45, coarse_weight=0.45)
    # Shadows in the furrows are black in the photos. The game darkens hollows itself.
    mean = tile.color.reshape(-1, 3).mean(0)
    return tl.Tile(np.clip(mean + (tile.color - mean) * 0.8, 0, 1), tile.height)


# The dry side of the leaning oak at location 9, from top to bottom: corners as in BIRCH.
LICHEN = (((1570, 60), (1870, 60), (1735, 700), (1400, 700)), ((1400, 650), (1735, 650), (1650, 1180), (1270, 1180)), ((1265, 1180), (1600, 1200), (1520, 1800), (1120, 1800)))


def bark_lichen():
    """An oak whose ridges carry pale grey-green lichen."""
    oak = photo(9, "13.27.12")
    pieces = [tl.warp_quad(oak, quad, 330, 560) for quad in LICHEN]
    return bark_of(pieces, (0.405, 0.4, 0.32), 270, 95, seed=27, even=(70, 0.85), reuse=0.5, coarse_weight=0.45)


def bark_mossy():
    """An oak at location 3, half of it under moss."""
    trunk = Trunk(3, "12.48.43", ((0, 40, 1190), (700, 165, 1365), (1400, 330, 1465), (2100, 402, 1535), (2700, 405, 1645)), (900, 2050), 54.0)
    unrolled = trunk.unrolled()
    # The sun shines on its right side, which would be yellow spots.
    pieces = [tl.tame_highlights(half, 0.36, 0.72) for half in halves(unrolled[:, 60:640])]
    return bark_of(pieces, (0.29, 0.3, 0.165), 330, 110, seed=15, even=(80, 0.85), colours=0.9, coarse_weight=0.45)


def bark_smooth():
    """Two living beech trunks that lean against each other. Between their twigs there is not much clean bark."""
    trees = photo(6, "13.04.13")
    quads = [
        ((640, 1010), (860, 1010), (770, 1370), (560, 1370)),
        ((480, 1650), (700, 1650), (630, 2010), (410, 2010)),
        ((560, 2150), (770, 2150), (700, 2560), (480, 2560)),
        ((915, 1800), (1140, 1800), (1085, 2150), (860, 2150)),
        ((840, 2100), (1080, 2100), (980, 2560), (745, 2560)),
    ]
    pieces = [tl.warp_quad(trees, quad, 400, 700) for quad in quads]
    return bark_of(pieces, (0.385, 0.37, 0.305), 330, 140, seed=17, even=(50, 0.9), mirror=True, coarse_weight=0.5)


def bark_hornbeam():
    """Hornbeams: smooth grey bark, drawn over with pale lines that follow its muscles."""
    front = Trunk(11, "13.44.09", ((0, 3395, 3755), (600, 3315, 3650), (1200, 3205, 3535), (1800, 3060, 3405), (2400, 2905, 3330)), (560, 3300), 52.0)
    side = Trunk(11, "13.44.09", ((0, 2510, 2740), (600, 2430, 2665), (1200, 2340, 2575)), (460, 2100), 48.0)
    pieces = halves(front.unrolled(), 4) + halves(side.unrolled(), 3)
    return bark_of(pieces, (0.345, 0.335, 0.265), 330, 120, seed=53, even=(50, 0.9), coarse_weight=0.45)


def bark_plated():
    """Small upright plates, grey with lichen: the tree in front at location 10."""
    above = Trunk(10, "13.41.50", ((0, 1985, 2245), (500, 1990, 2230), (960, 1967, 2225)), (500, 1560), 52.0)
    below = Trunk(10, "13.41.50", ((1150, 1955, 2220), (1470, 1937, 2211)), (500, 540), 52.0)
    pieces = [*halves(above.unrolled(), 2), below.unrolled()]
    return bark_of(pieces, (0.385, 0.375, 0.315), 320, 120, seed=55, even=(60, 0.9), coarse_weight=0.45)


# The birch lies: corners of clean pieces of it, in the order top left, top right, bottom right, bottom left of the upright tile.
BIRCH = (
    ((2300, 1905), (2300, 1788), (2590, 1755), (2590, 1885)),
    ((2590, 1885), (2590, 1755), (2860, 1705), (2860, 1838)),
    ((2990, 1800), (2990, 1692), (3215, 1665), (3215, 1758)),
    ((3365, 1765), (3365, 1655), (3660, 1625), (3660, 1735)),
    ((3640, 1710), (3640, 1605), (3960, 1550), (3960, 1650)),
)


def bark_birch():
    """The white bark of a birch that fell at location 10, torn to black shreds in between."""
    trunk = photo(10, "13.41.46")
    pieces = [tl.warp_quad(trunk, quad, 380, 760) for quad in BIRCH]
    return bark_of(pieces, (0.55, 0.51, 0.435), 300, 110, seed=57, even=(110, 0.6), coarse_weight=0.5)


JOBS = {
    "bark_birch": bark_birch,
    "bark_furrowed": bark_furrowed,
    "bark_hornbeam": bark_hornbeam,
    "bark_lichen": bark_lichen,
    "bark_mossy": bark_mossy,
    "bark_plated": bark_plated,
    "bark_smooth": bark_smooth,
}
