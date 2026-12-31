"""Tiles of the forest floor: leaves, earth, sand, moss. Each function makes one tile."""
from dataclasses import dataclass

import numpy as np

import scans
import texture_lib as tl
from photos import crop, photo

SIZE = 1024
# A dark place in a tile would show from afar as rows of spots: how wide they are, pixels, and how much of them is taken out.
SPOTS = (75, 0.75)
# How many metres one tile covers; the same numbers stand in src/render/groundTiles.ts.
LITTER, SAND = 1.55, 1.2
# Mud is only seen from close by in one photo. The game lays it out larger: nobody knows how large a clod is.
MIRE = 0.55
# Earth that was dug up is looked at from half a metre away.
EARTH = 0.8


@dataclass(frozen=True)
class Floor:
    """Ground in a photo: how far down the camera looked, and which parts of it are free of twigs and trunks."""

    location: int
    time: str
    pitch: float
    box: tuple
    # Height of the camera above the ground, metres: guessed from the size of the leaves.
    high: float
    parts: tuple = ((0, 0, 1, 1),)

    def pieces(self, metres):
        """What a tile of so many metres shows, at its scale."""
        ground = tl.above(photo(self.location, self.time), self.pitch, self.box, self.high * SIZE / metres)
        return [tl.part(ground, *part) for part in self.parts]


def tile_of(pieces, mean, block, overlap, seed, even=(110, 0.75), shine=(0.62, 0.55), mirror=False, reuse=0.3, colours=1.0, **relief):
    """The usual way from pieces of photos to a tile: no light and shade, no shine, one average colour, one contrast."""
    evened = [tl.even_out(tl.tame_highlights(piece, *shine), *even) for piece in pieces]
    alike = [tl.match_mean(piece, mean, colours) for piece in tl.level(evened)]
    tile = tl.quilt(alike, SIZE, block, overlap, seed=seed, mirror=mirror, reuse_penalty=reuse)
    color = tl.match_mean(tl.even_out(tile, *SPOTS, edges="wrap"), mean, colours)
    return tl.Tile(color, tl.heights(color, **relief))


def dug_up(scan, parts, mean, block, overlap, seed, even=(110, 0.6), slow=55.0):
    """A tile from parts of a photo scan, with its real heights. What rises over more than a hand's breadth is left out of them."""
    whole = scan.load(SIZE / EARTH)
    pieces = []
    for box in parts:
        piece = tl.part(whole, *box)
        color = tl.match_mean(tl.even_out(piece[..., :3], *even), mean)
        # Nothing in it shows where the light came from: it may be turned over.
        pieces += [tl.with_slopes(color, piece[..., 3]), tl.with_slopes(color[:, ::-1], piece[:, ::-1, 3])]
    tile = tl.quilt(pieces, SIZE, block, overlap, seed=seed)
    color = tl.match_mean(tl.even_out(tile[..., :3], *SPOTS, edges="wrap"), mean)
    return tl.Tile(color, tl.spread(tl.without_slow(tl.from_slopes(tile[..., 3], tile[..., 4]), slow)))


def seen(floors, metres):
    return [piece for floor in floors for piece in floor.pieces(metres)]


def litter_mixed():
    """Brown beech and oak leaves together, as they lie nearly everywhere."""
    floors = [
        Floor(7, "13.16.59", 64, (300, 300, 5200, 2913), 1.15, ((0, 0, 0.63, 1),)),
        Floor(7, "13.16.57", 60, (200, 1150, 5300, 2063), 1.2, ((0, 0, 0.455, 1), (0.48, 0, 0.52, 1))),
        Floor(7, "13.16.41", 22, (1500, 2300, 3400, 913), 1.5),
        Floor(3, "12.49.32", 48, (0, 1950, 3250, 1263), 1.3),
    ]
    return tile_of(seen(floors, LITTER), (0.5, 0.41, 0.355), 300, 90, seed=3)


def litter_orange():
    """Fresh leaves of beech and hornbeam, orange on the floodplain."""
    floors = [
        Floor(2, "11.55.45", 32, (2700, 1720, 2900, 1480), 1.45, ((0, 0.03, 0.93, 0.97),)),
        Floor(2, "11.55.36", 17, (600, 2660, 1250, 553), 1.6),
    ]
    return tile_of(seen(floors, LITTER), (0.53, 0.395, 0.3), 290, 90, seed=5)


def litter_pale():
    """Bleached leaves of oak and aspen between brown ones."""
    floors = [
        Floor(2, "11.56.28", 36, (300, 900, 5000, 900), 1.5, ((0.32, 0, 0.68, 0.55), (0, 0, 0.27, 1), (0.44, 0.42, 0.3, 0.42))),
        Floor(8, "13.22.44", 32, (0, 2420, 2150, 793), 1.55),
    ]
    return tile_of(seen(floors, LITTER), (0.5, 0.425, 0.36), 290, 90, seed=23, shine=(0.5, 0.6))


def litter_dark():
    """Leaves of oak and maple that have rotted for a while, on the damp slope of location 9."""
    floors = [
        Floor(9, "13.27.08", 36, (300, 1300, 4800, 1900), 2.2, ((0.45, 0.52, 0.42, 0.46), (0.635, 0.28, 0.2, 0.26), (0, 0.42, 0.36, 0.3))),
        Floor(9, "13.27.06", 32, (900, 1500, 2400, 1700), 2.0, ((0.3, 0.14, 0.42, 0.42),)),
    ]
    return tile_of(seen(floors, LITTER), (0.375, 0.305, 0.262), 290, 90, seed=41)


def litter_hornbeam():
    """Small ribbed leaves with dark earth between them."""
    floors = [
        Floor(10, "13.41.16", 28, (50, 1870, 2150, 1300), 1.5, ((0, 0.02, 0.74, 0.44), (0, 0.45, 0.9, 0.55))),
        Floor(2, "11.56.29", 60, (300, 1500, 4800, 1700), 1.3, ((0, 0, 0.35, 1), (0.62, 0, 0.38, 1))),
        Floor(10, "13.41.48", 38, (2250, 1500, 1650, 700), 1.7),
    ]
    return tile_of(seen(floors, LITTER), (0.45, 0.365, 0.305), 280, 90, seed=43)


def litter_trodden():
    """What feet leave of the leaves on the path of location 11: flat, broken and dark."""
    floors = [Floor(11, "13.45.08", 20, (1250, 2300, 1650, 900), 2.1)]
    return tile_of(seen(floors, LITTER), (0.35, 0.28, 0.24), 270, 90, seed=45)


def mud():
    """Black mud with sunken leaves, beside the stream of location 10."""
    floors = [
        Floor(10, "13.41.48", 38, (2380, 2120, 1450, 700), 1.9),
        Floor(10, "13.41.48", 38, (2500, 1560, 1400, 560), 1.9),
    ]
    pieces = [tl.without_sky(piece) for piece in seen(floors, LITTER)]
    return tile_of(pieces, (0.315, 0.275, 0.235), 230, 80, seed=47, mirror=True, reuse=0.6)


def mire():
    """Wet clods of mud that feet have churned: the two places at the trickle of location 10 where no leaf lies on them."""
    floors = [
        Floor(10, "13.41.48", 38, (4010, 2655, 445, 230), 1.9),
        # A seedling stands in the lower right corner.
        Floor(10, "13.41.48", 38, (4715, 2530, 390, 255), 1.9, ((0, 0, 0.7, 1), (0.3, 0, 0.7, 0.66))),
    ]
    return tile_of(seen(floors, MIRE), (0.3, 0.26, 0.215), 190, 80, seed=61, even=(60, 0.9), shine=(0.45, 0.7), mirror=True, reuse=0.35, coarse=9.0, coarse_weight=0.7)


def soil():
    """Clods and crumbs of dark forest earth, as a shovel leaves them. The colour is that of the earth around a stump at location 3."""
    parts = ((0.03, 0.265, 0.265, 0.375), (0.31, 0.3, 0.66, 0.45))
    return dug_up(scans.FOREST_EARTH, parts, (0.45, 0.4, 0.335), 230, 80, seed=7)


def subsoil():
    """Sandy earth with small stones, from below the dark one. It is as yellow as the bank of location 9 and the clay of location 8."""
    return dug_up(scans.SANDY_EARTH, ((0, 0, 1, 1),), (0.52, 0.435, 0.32), 230, 80, seed=13)


def humus():
    """Dark earth full of fine roots, as it hangs under the edge of a bank."""
    plot = photo(3, "12.49.02")
    boxes = ((2460, 985, 640, 225), (2480, 1275, 330, 330), (2800, 1330, 400, 390), (1830, 1190, 220, 300))
    pieces = [tl.resize(crop(plot, *box), box[2] * 0.95, box[3] * 0.95) for box in boxes]
    return tile_of(pieces, (0.3, 0.255, 0.215), 200, 70, seed=49, even=(45, 0.85), mirror=True, coarse=8.0)


# The wall of loam across the stream of location 1 in three photos: the time, how much larger it is here than in the photo, and its parts
# without branches and without ochre.
LOAM = (
    ("11.52.31", 2.0, ((2560, 1735, 480, 275), (3040, 1735, 310, 200))),
    ("11.52.32", 1.82, ((1440, 1530, 560, 290), (2000, 1530, 330, 200))),
    ("11.53.02", 1.82, ((1760, 2390, 520, 310), (2280, 2390, 290, 250))),
)
# Whatever is finer than so many pixels comes from a scan: how strong it is in the colours, and in the heights.
GRAIN = (7, 0.6, 0.11)


def clay():
    """A wall of earth that a stream has cut, with its slumps and cracks. It has the colour of the clay of location 9: the game stains it.

    The photos were taken from the other bank, so everything finer than a pea comes from a scan. No part is turned over: cracks that
    all lean one way look like a wall, and two that meet in a V look like a mistake.
    """
    mean = (0.545, 0.49, 0.395)
    pieces = [tl.resize(crop(photo(1, time), *box), box[2] * scale, box[3] * scale) for time, scale, boxes in LOAM for box in boxes]
    evened = [tl.calm(tl.even_out(tl.tame_highlights(piece, 0.4, 0.8), 110, 0.8), 0.7) for piece in pieces]
    wall = tl.quilt([tl.match_mean(piece, mean) for piece in tl.level(evened)], SIZE, 250, 80, seed=44, reuse_penalty=0.6)
    color = tl.match_mean(tl.even_out(wall, *SPOTS, edges="wrap"), mean)
    coarsest, strong, high = GRAIN
    # The scan repeats after its own width, and so it does here after one tile.
    factor, rough = tl.fine_grain(scans.FOREST_EARTH.load(SIZE / scans.FOREST_EARTH.metres), coarsest)
    heights = tl.heights(color, fine=1.5, coarse=13.0, coarse_weight=0.7, slow=90.0) + rough * high
    return tl.Tile(tl.match_mean(np.clip(color * (1 + (factor[..., None] - 1) * strong), 0, 1), mean), np.clip(heights, 0, 1))


def sand():
    """Ripples that the current drew into yellow sand."""
    floors = [
        Floor(1, "11.52.36", 32, (3500, 1650, 2100, 450), 1.6, ((0.3, 0.03, 0.5, 0.94), (0.08, 0.38, 0.6, 0.6), (0.44, 0.2, 0.52, 0.6))),
        Floor(1, "11.52.38", 40, (2195, 1740, 3125, 890), 1.9, ((0.3, 0.22, 0.44, 0.5), (0.14, 0.46, 0.4, 0.44))),
    ]
    return tile_of(seen(floors, SAND), (0.63, 0.55, 0.41), 205, 75, seed=9, even=(60, 0.6), shine=(0.84, 0.7), coarse=5.0)


def sand_leaves():
    """Sand where the current is weak: black crumbs of leaves lie on it."""
    floors = [
        Floor(10, "13.41.43", 42, (1500, 1900, 1250, 310), 2.2),
        Floor(10, "13.41.48", 45, (2280, 2660, 900, 460), 2.0),
        Floor(1, "11.52.36", 32, (3500, 1650, 2100, 450), 1.7, ((0.1, 0.02, 0.86, 0.5),)),
    ]
    pieces = [tl.without_sky(piece) for piece in seen(floors, SAND)]
    return tile_of(pieces, (0.5, 0.44, 0.345), 205, 75, seed=51, even=(80, 0.8), shine=(0.72, 0.7), coarse=5.0)


def moss():
    """Feathery moss, as it covers old trunks."""
    trunk = photo(8, "13.21.52")
    boxes = ((420, 2140, 1080, 560), (1480, 2420, 860, 480), (980, 2480, 1000, 420), (1760, 2700, 640, 420))
    pieces = [tl.resize(crop(trunk, *box), box[2] * 0.75, box[3] * 0.75) for box in boxes]
    return tile_of(pieces, (0.345, 0.38, 0.235), 270, 90, seed=11, even=(70, 0.75), mirror=True, coarse=8.0)


def moss_cushion():
    """Short upright moss that grows in cushions on the stump of location 4."""
    stump = photo(4, "12.58.16")
    boxes = ((3480, 1140, 640, 480), (3820, 1080, 820, 780), (2540, 2300, 620, 420), (2920, 1560, 560, 520), (3980, 1560, 560, 560))
    pieces = [tl.resize(crop(stump, *box), box[2] * 0.6, box[3] * 0.6) for box in boxes]
    return tile_of(pieces, (0.335, 0.383, 0.205), 240, 80, seed=25, even=(90, 0.6), mirror=True, coarse=14.0, coarse_weight=0.7)


JOBS = {
    "clay": clay,
    "humus": humus,
    "litter_dark": litter_dark,
    "litter_hornbeam": litter_hornbeam,
    "litter_mixed": litter_mixed,
    "litter_orange": litter_orange,
    "litter_pale": litter_pale,
    "litter_trodden": litter_trodden,
    "mire": mire,
    "moss": moss,
    "moss_cushion": moss_cushion,
    "mud": mud,
    "sand": sand,
    "sand_leaves": sand_leaves,
    "soil": soil,
    "subsoil": subsoil,
}
