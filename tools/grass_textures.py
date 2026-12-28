"""Short grass. The photos only show single tufts: their blades give the colours, and the tile is drawn from them."""
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

import texture_lib as tl
from ground_textures import Floor
from photos import crop, photo

SIZE = 1024
# Drawn larger and then made smaller, so that the edges of the blades are soft.
FINE = 2
# Metres that the tile covers, as in src/render/groundTiles.ts.
TURF = 1.0
TUFTS = ((10, "13.41.48", (60, 2080, 200, 150)), (10, "13.41.48", (500, 1950, 140, 170)), (10, "13.41.46", (560, 2880, 170, 140)), (10, "13.41.46", (1260, 2520, 230, 100)))
BLADES = 15000
# Length and width of a blade, metres, and how far it bends, radians.
LENGTH, WIDTH, BEND = (0.05, 0.16), (0.0016, 0.0032), 0.35
# Straight pieces of a blade.
JOINTS = 5
# A blade grows only where the noise of the tufts is above a limit that is drawn from here: thick ones, and gaps between them.
GAPS = (0.2, 0.75)
# Tufts are no larger than this, pixels. One thin place in the whole tile would show as rows of hollows in the meadow.
TUFT = 45
# Out of 255: the ground, the lowest blade, how much higher the last one lies, and the lighter end of each.
GROUND_HIGH, BLADE_HIGH, PILED_HIGH, TIP_HIGH = 40, 60, 150, 30
MEAN = (0.31, 0.34, 0.185)


def _blade_colours():
    """All greens and straw yellows in the tufts, from dark to pale."""
    pixels = np.concatenate([crop(photo(location, time), *box).reshape(-1, 3) for location, time, box in TUFTS])
    red, green, blue = pixels.T
    grassy = pixels[(green > red * 0.96) & (green > blue * 1.22) & (green > 0.2)]
    return grassy[np.argsort(tl.luminance(grassy))]


def _tufts():
    """How thick the grass grows, 0..1."""
    noise = tl.tiling_noise(SIZE, 1.1, 74)
    noise = noise - ndimage.gaussian_filter(noise, TUFT, mode="wrap")
    return np.clip(0.5 + noise / (4 * noise.std()), 0, 1)


def _below():
    """Dead leaves and earth between the blades."""
    floor = Floor(9, "13.27.08", 36, (300, 1300, 4800, 1900), 2.2, ((0.45, 0.52, 0.42, 0.46), (0, 0.42, 0.36, 0.3)))
    pieces = [tl.even_out(tl.tame_highlights(piece, 0.5, 0.6), 80, 0.8) for piece in floor.pieces(TURF)]
    return tl.match_mean(tl.quilt(pieces, SIZE, 280, 90, seed=71), (0.2, 0.18, 0.13))


def _bent(start, way, bend, length):
    """The joints of a blade from its foot to its tip."""
    points = [start]
    for _ in range(JOINTS):
        x, y = points[-1]
        points.append((x + np.cos(way) * length / JOINTS, y + np.sin(way) * length / JOINTS))
        way += bend / JOINTS * 2
    return points


def _line(canvases, start, end, width, big):
    """Draws on every canvas in its own tone, and again on the opposite side where the line leaves the tile."""
    for dx in (-big, 0, big):
        for dy in (-big, 0, big):
            line = [(x + dx, y + dy) for x, y in (start, end)]
            if any(-20 < x < big + 20 and -20 < y < big + 20 for x, y in line):
                for canvas, tone in canvases:
                    canvas.line(line, fill=tone, width=width)


def turf():
    """Blades lie over each other in all directions, thicker in tufts, and the later ones cover the earlier ones."""
    rng = np.random.default_rng(73)
    big = SIZE * FINE
    metre = big / TURF
    ground = Image.fromarray((np.clip(_below(), 0, 1) * 255).astype(np.uint8)).resize((big, big), Image.LANCZOS)
    relief = Image.new("L", (big, big), GROUND_HIGH)
    paint, raised = ImageDraw.Draw(ground), ImageDraw.Draw(relief)
    colours, thick = _blade_colours(), _tufts()
    for n in range(BLADES):
        x, y = rng.uniform(0, big, 2)
        if thick[int(y / FINE), int(x / FINE)] < rng.uniform(*GAPS):
            continue
        order = n / BLADES
        way, bend = rng.uniform(0, 2 * np.pi), rng.normal(0, BEND)
        length, width = rng.uniform(*LENGTH) * metre, rng.uniform(*WIDTH) * metre
        # Early blades lie below in the shade.
        colour = colours[int(len(colours) * np.clip(rng.beta(2, 2.4) * (0.45 + 0.65 * order), 0, 0.999))]
        points = _bent((x, y), way, bend, length)
        for s in range(JOINTS):
            outward = (s + 1) / JOINTS
            shade = 0.55 + 0.5 * outward
            tone = tuple(int(255 * min(1, c * shade)) for c in colour)
            high = min(255, int(BLADE_HIGH + PILED_HIGH * order * (0.5 + 0.5 * outward) + TIP_HIGH * shade))
            wide = max(1, round(width * (1 if s < JOINTS - 1 else 0.6)))
            _line(((paint, tone), (raised, high)), points[s], points[s + 1], wide, big)
    color = tl.resize(np.asarray(ground, dtype=np.float32) / 255, SIZE, SIZE)
    height = np.asarray(relief.resize((SIZE, SIZE), Image.LANCZOS), dtype=np.float32) / 255
    return tl.Tile(tl.match_mean(color, MEAN), height)


JOBS = {"turf": turf}
