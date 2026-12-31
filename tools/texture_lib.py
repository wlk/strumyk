"""Image helpers for the scripts that make textures: rectifying, de-lighting, quilting, heights."""
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage


def load(path):
    """The numbers in the photo, 0..1. They stand for the wider colours of Display P3, and are used as if they were sRGB.

    That makes everything a sixth paler, which the average colours in the recipes make good: measured in the game, leaves are as
    strong in colour as in the photos. Translated here, moss would lose its blue, and matching the average would turn it purple.
    """
    image = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    return np.asarray(image, dtype=np.float32) / 255.0


def resize(img, width, height):
    data = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    return np.asarray(data.resize((int(width), int(height)), Image.LANCZOS), dtype=np.float32) / 255.0


def luminance(img):
    return img @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def sample(img, xs, ys):
    return np.stack(
        [ndimage.map_coordinates(img[..., c], [ys, xs], order=1, mode="nearest") for c in range(3)],
        axis=-1,
    )


# Pixels of the photos that one unit at a distance of one unit fills: a lens like 26 mm on 35 mm film, 5712 pixels wide.
FOCAL = 4125.0


def above(img, pitch, box, scale):
    """Ground as it looks from straight above, from a photo that looks down at a slant.

    pitch is how far down the camera looked, degrees; leaves come out as long as they are wide if it is right.
    box is the part of the photo, scale the number of pixels for one height of the camera above the ground.
    """
    x, y, w, h = box
    middle_x, middle_y = img.shape[1] / 2, img.shape[0] / 2
    down, ahead = np.sin(np.radians(pitch)), np.cos(np.radians(pitch))

    def distance(row):
        slant = (row - middle_y) / FOCAL
        return (ahead - slant * down) / (down + slant * ahead)

    near, far = distance(y + h), distance(y)
    # As wide as the photo shows at its lower edge. Farther away it shows more, which is left out.
    edges = [(column - middle_x) / FOCAL * (down + near * ahead) for column in (x, x + w)]
    columns, rows = int((edges[1] - edges[0]) * scale), int((far - near) * scale)
    across, along = np.meshgrid(edges[0] + np.arange(columns) / scale, far - np.arange(rows) / scale)
    depth = down + along * ahead
    # Several pixels of the photo become one: without a blur the tile would glitter.
    blur = 0.35 * FOCAL / (down + (near + far) / 2 * ahead) / scale
    soft = np.dstack([ndimage.gaussian_filter(img[..., c], blur) for c in range(3)])
    return sample(soft, middle_x + FOCAL * across / depth, middle_y + FOCAL * (ahead - along * down) / depth)


def part(img, x, y, w, h):
    """A piece of a picture, in shares of its size."""
    height, width = img.shape[:2]
    return img[int(y * height) : int((y + h) * height), int(x * width) : int((x + w) * width)]


def unwrap_trunk(img, edges, out_w, out_h, half_angle=62.0):
    """Unroll the visible part of a trunk. edges = [(y, left, right), ...] in pixels."""
    rows = np.array(edges, dtype=np.float32)
    ys = np.linspace(rows[0, 0], rows[-1, 0], out_h)
    left = np.interp(ys, rows[:, 0], rows[:, 1])
    right = np.interp(ys, rows[:, 0], rows[:, 2])
    theta = np.radians(np.linspace(-half_angle, half_angle, out_w))
    u = 0.5 + 0.5 * np.sin(theta)
    xs = left[:, None] + (right - left)[:, None] * u[None, :]
    return sample(img, xs, np.repeat(ys[:, None], out_w, axis=1))


def warp_quad(img, quad, out_w, out_h):
    """Bilinear warp of a quad (tl, tr, br, bl) into a rectangle."""
    tl, tr, br, bl = [np.array(p, dtype=np.float32) for p in quad]
    u, v = np.meshgrid(np.linspace(0, 1, out_w), np.linspace(0, 1, out_h))
    u, v = u[..., None], v[..., None]
    pts = (tl * (1 - u) + tr * u) * (1 - v) + (bl * (1 - u) + br * u) * v
    return sample(img, pts[..., 0], pts[..., 1])


def delight(img, sigma, strength=0.85):
    """Remove slow brightness changes so that a tile has no visible light gradient."""
    lum = luminance(img)
    slow = ndimage.gaussian_filter(lum, sigma, mode="reflect")
    gain = (lum.mean() / np.maximum(slow, 1e-3)) ** strength
    return np.clip(img * gain[..., None], 0, 1)


def even_out(img, sigma, strength=0.85, edges="reflect"):
    """Like `delight`, but for each colour by itself: shade is bluer than sun. edges is "wrap" for a finished tile."""
    slow = np.dstack([ndimage.gaussian_filter(img[..., c], sigma, mode=edges) for c in range(3)])
    return np.clip(img * (img.reshape(-1, 3).mean(0) / np.maximum(slow, 1e-3)) ** strength, 0, 1)


def tame_highlights(img, start=0.62, amount=0.55):
    """Compress white sky sheen baked into wet leaves."""
    lum = luminance(img)
    over = np.maximum(lum - start, 0)
    target = lum - over * amount
    return np.clip(img * (target / np.maximum(lum, 1e-3))[..., None], 0, 1)


def without_sky(img):
    """Wet things mirror the sky and look blue. What lies there is brown: keep blue below green and green below red."""
    red, green, blue = img[..., 0], img[..., 1], img[..., 2]
    green = np.minimum(green, red * 0.97)
    return np.dstack([red, green, np.minimum(blue, green * 0.92)])


def calm(img, amount):
    """Pull every colour toward the one of the whole picture, and leave it as bright as it is: a stain would show each time the tile repeats."""
    mean = img.reshape(-1, 3).mean(0)
    even = luminance(img)[..., None] * (mean / max(float(luminance(mean)), 1e-3))
    return np.clip(img * (1 - amount) + even * amount, 0, 1)


def level(sources):
    """Pieces of the same thing from several photos: give all of them one average colour and one contrast."""
    means = np.array([piece.reshape(-1, 3).mean(0) for piece in sources])
    contrasts = np.array([luminance(piece).std() for piece in sources])
    return [
        np.clip((piece - mean) * (contrasts.mean() / max(contrast, 1e-3)) + means.mean(0), 0, 1)
        for piece, mean, contrast in zip(sources, means, contrasts)
    ]


def tiling_noise(size, falloff, seed, stretch=1.0):
    """Clouds without a seam, 0..1. A large `falloff` gives large soft shapes; `stretch` draws them out along v."""
    rng = np.random.default_rng(seed)
    v, u = np.meshgrid(np.fft.fftfreq(size) * size * stretch, np.fft.fftfreq(size) * size, indexing="ij")
    radius = np.hypot(u, v)
    radius[0, 0] = 1
    spectrum = np.fft.fft2(rng.standard_normal((size, size))) / radius**falloff
    spectrum[0, 0] = 0
    noise = np.fft.ifft2(spectrum).real
    low, high = np.percentile(noise, [1, 99])
    return np.clip((noise - low) / (high - low), 0, 1).astype(np.float32)


def _seam(cost):
    """Min-cost top-to-bottom path. Returns column index per row."""
    acc = cost.copy()
    for y in range(1, acc.shape[0]):
        prev = np.pad(acc[y - 1], 1, constant_values=np.inf)
        acc[y] += np.minimum(np.minimum(prev[:-2], prev[1:-1]), prev[2:])
    path = np.zeros(acc.shape[0], dtype=int)
    path[-1] = int(np.argmin(acc[-1]))
    for y in range(acc.shape[0] - 2, -1, -1):
        lo = max(path[y + 1] - 1, 0)
        path[y] = lo + int(np.argmin(acc[y, lo : path[y + 1] + 2]))
    return path


def _seam_mask(err, flip):
    """1 where the new block wins. flip=True keeps the new block on the low side."""
    e = err[:, ::-1] if flip else err
    path = _seam(e)
    cols = np.arange(e.shape[1])[None, :]
    mask = (cols >= path[:, None]).astype(np.float32)
    return mask[:, ::-1] if flip else mask


def _mirrored(pieces):
    """Flipped copies as pieces of their own: a block across a mirror line would look like a kaleidoscope."""
    return pieces + [piece[:, ::-1] for piece in pieces]


def _blend_mask(err, have, overlap):
    """1 where the new block wins: cut along the line where old and new differ least, on every side that is taken."""
    block, middle = err.shape[0], err.shape[0] // 2
    mask = np.ones((block, block), dtype=np.float32)
    if have[middle, : overlap // 2].mean() > 0.5:
        mask[:, :overlap] = np.minimum(mask[:, :overlap], _seam_mask(err[:, :overlap], False))
    if have[middle, -overlap // 2 :].mean() > 0.5:
        mask[:, -overlap:] = np.minimum(mask[:, -overlap:], _seam_mask(err[:, -overlap:], True))
    if have[: overlap // 2, middle].mean() > 0.5:
        mask[:overlap] = np.minimum(mask[:overlap], _seam_mask(err[:overlap].T, False).T)
    if have[-overlap // 2 :, middle].mean() > 0.5:
        mask[-overlap:] = np.minimum(mask[-overlap:], _seam_mask(err[-overlap:].T, True).T)
    return np.where(have > 0, ndimage.gaussian_filter(mask, 1.6), 1.0)[..., None]


class _Quarry:
    """Blocks to choose from. An area that was already used is less likely to be picked again, which hides repetition."""

    def __init__(self, pieces, block, candidates, reuse_penalty, rng):
        too_small = [piece.shape[:2] for piece in pieces if min(piece.shape[:2]) <= block]
        if too_small:
            raise ValueError(f"pieces of {too_small} are too small for a block of {block}")
        self.pieces, self.block, self.candidates, self.reuse_penalty, self.rng = pieces, block, candidates, reuse_penalty, rng
        self.used = [np.zeros(piece.shape[:2], dtype=np.float32) for piece in pieces]
        # Large pieces offer more different blocks than small ones.
        room = np.array([(piece.shape[0] - block) * (piece.shape[1] - block) for piece in pieces], dtype=np.float64) ** 0.7
        self.shares = room / room.sum()

    def best(self, here, have, stride=4):
        """The block that fits best to what is there already."""
        block, rng = self.block, self.rng
        which = rng.choice(len(self.pieces), self.candidates, p=self.shares)
        places = [(n, rng.integers(0, self.pieces[n].shape[0] - block), rng.integers(0, self.pieces[n].shape[1] - block)) for n in which]
        small, weight = here[::stride, ::stride], have[::stride, ::stride, None]
        costs = np.array([
            np.sum(((self.pieces[n][y : y + block : stride, x : x + block : stride] - small) ** 2) * weight) for n, y, x in places
        ])
        reuse = np.array([self.used[n][y : y + block : 16, x : x + block : 16].mean() for n, y, x in places])
        costs = costs + reuse * self.reuse_penalty * max(float(np.median(costs)), 1.0)
        n, y, x = places[rng.choice(np.argsort(costs)[:3])]
        self.used[n][y : y + block, x : x + block] += 1.0
        return self.pieces[n][y : y + block, x : x + block]


def quilt(pieces, size, block, overlap, seed=1, candidates=900, mirror=False, reuse_penalty=0.35):
    """Toroidal image quilting: a seamless size x size tile grown from pieces of photos.

    mirror adds copies of small pieces, flipped from left to right. Whatever else a piece has beside its colours comes along.
    """
    rng = np.random.default_rng(seed)
    quarry = _Quarry(_mirrored(pieces) if mirror else pieces, block, candidates, reuse_penalty, rng)
    count = int(np.ceil(size / (block - overlap)))
    out = np.zeros((size, size, pieces[0].shape[2]), dtype=np.float32)
    filled = np.zeros((size, size), dtype=np.float32)
    for row in range(count):
        for column in range(count):
            rows = (np.arange(block) + int(round(row * size / count))) % size
            cols = (np.arange(block) + int(round(column * size / count))) % size
            here, have = out[np.ix_(rows, cols)], filled[np.ix_(rows, cols)]
            patch = quarry.best(here, have)
            soft = _blend_mask(np.sum((patch - here) ** 2, axis=-1), have, overlap)
            out[np.ix_(rows, cols)] = here * (1 - soft) + patch * soft
            filled[np.ix_(rows, cols)] = 1.0
    return out


@dataclass(frozen=True)
class Tile:
    """One surface: its colours, and how high each pixel lies, 0..1."""

    color: np.ndarray
    height: np.ndarray


def without_slow(height, slow, edges="wrap"):
    """Heights without what rises and falls over more than so many pixels."""
    return height - ndimage.gaussian_filter(height, slow, mode=edges)


def with_slopes(color, height):
    """A piece for `quilt` whose heights come along as slopes: heights of two pieces would meet in a step, slopes do not."""
    down, across = np.gradient(height)
    return np.dstack([color, across, down])


def from_slopes(across, down):
    """The heights of a finished tile that fit its slopes best."""
    rows, columns = np.meshgrid(*(np.fft.fftfreq(size) * 2j * np.pi for size in across.shape), indexing="ij")
    square = columns * columns + rows * rows
    square[0, 0] = 1
    return np.fft.ifft2((columns * np.fft.fft2(across) + rows * np.fft.fft2(down)) / square).real.astype(np.float32)


def fine_grain(scan, coarsest, edges="wrap"):
    """What in the colours and heights of a scan is finer than so many pixels: a factor around 1, and heights around 0, most of them within 1."""
    light = luminance(scan[..., :3])
    factor = np.clip(light / np.maximum(ndimage.gaussian_filter(light, coarsest, mode=edges), 1e-3), 0.4, 1.8)
    rough = without_slow(scan[..., 3], coarsest, edges)
    return factor, rough / np.percentile(np.abs(rough), 95)


def spread(height):
    """Any heights as 0..1, with the middle one at a half. Cut off at a limit, the highest places would be flat."""
    return 0.5 + 0.5 * np.tanh((height - np.median(height)) / max(np.percentile(np.abs(height), 95), 1e-4))


def heights(albedo, fine=1.0, coarse=7.0, coarse_weight=0.6, slow=70.0, edges="wrap"):
    """Height from brightness: dark is a crevice. What is pale over a hand's breadth is not high, only pale.

    fine, coarse and slow are the sizes of grain, clods and of what is only pale, pixels. edges is what lies beyond the picture,
    as in scipy: "wrap" for a tile that goes on there, "nearest" for one that ends, or one of them for each axis.
    """
    light = without_slow(luminance(albedo), slow, edges)
    small = ndimage.gaussian_filter(light, fine, mode=edges)
    large = ndimage.gaussian_filter(light, coarse, mode=edges)
    return spread(small * (1 - coarse_weight) + large * coarse_weight)


def match_mean(img, target, amount=1.0):
    """Shift the average colour toward target, keep the contrast."""
    gain = np.array(target, dtype=np.float32) / np.maximum(img.reshape(-1, 3).mean(0), 1e-3)
    return np.clip(img * (1 + (gain - 1) * amount), 0, 1)


def save(img, path, quality):
    """One channel becomes a grey picture. A fresh image: no metadata of the photo gets into it."""
    data = Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8))
    data.save(path, quality=quality, speed=2, subsampling="4:0:0" if img.ndim == 2 else "4:2:0")
