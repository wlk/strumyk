"""Image helpers used by build_textures.py: rectifying, de-lighting, quilting, relief."""
import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage


def load(path):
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


def even_out(img, sigma, strength=0.85):
    """Like `delight`, but for each colour by itself: shade is bluer than sun."""
    slow = np.dstack([ndimage.gaussian_filter(img[..., c], sigma, mode="reflect") for c in range(3)])
    return np.clip(img * (img.reshape(-1, 3).mean(0) / np.maximum(slow, 1e-3)) ** strength, 0, 1)


def tame_highlights(img, start=0.62, amount=0.55):
    """Compress white sky sheen baked into wet leaves."""
    lum = luminance(img)
    over = np.maximum(lum - start, 0)
    target = lum - over * amount
    return np.clip(img * (target / np.maximum(lum, 1e-3))[..., None], 0, 1)


def level(sources):
    """Pieces of the same thing from several photos: give all of them one average colour and one contrast."""
    means = np.array([piece.reshape(-1, 3).mean(0) for piece in sources])
    contrasts = np.array([luminance(piece).std() for piece in sources])
    return [
        np.clip((piece - mean) * (contrasts.mean() / max(contrast, 1e-3)) + means.mean(0), 0, 1)
        for piece, mean, contrast in zip(sources, means, contrasts)
    ]


def stack(sources):
    """Several pieces as one source for `quilt`, cut to the size of the smallest."""
    height, width = min(p.shape[0] for p in sources), min(p.shape[1] for p in sources)
    return np.concatenate([p[:height, :width] for p in sources], axis=0), height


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


def quilt(src, size, block, overlap, seed=1, candidates=900, mirror=False, reuse_penalty=0.35):
    """Toroidal image quilting: a seamless size x size tile grown from a photo patch, or from a list of them.

    mirror adds flipped copies of a small source, with "u" only from left to right: grain that runs at a slant
    would meet its own mirror image. reuse_penalty makes an area that was
    already used less likely to be picked again, which hides repetition.
    """
    rng = np.random.default_rng(seed)
    src, cell_h = stack(src) if isinstance(src, list) else (src, src.shape[0])
    cell_w = src.shape[1]
    if mirror:
        src = np.concatenate([src, src[:, ::-1]], axis=1)
    if mirror is True:
        src = np.concatenate([src, src[::-1]], axis=0)
    used = np.zeros(src.shape[:2], dtype=np.float32)
    step = block - overlap
    count = int(np.ceil(size / step))
    step_exact = size / count
    out = np.zeros((size, size, 3), dtype=np.float32)
    filled = np.zeros((size, size), dtype=np.float32)
    h, w = src.shape[:2]
    if cell_h <= block or cell_w <= block:
        raise ValueError(f"source {cell_w}x{cell_h} is too small for block {block}")
    stride = 4
    for gy in range(count):
        for gx in range(count):
            rows = (np.arange(block) + int(round(gy * step_exact))) % size
            cols = (np.arange(block) + int(round(gx * step_exact))) % size
            here = out[np.ix_(rows, cols)]
            have = filled[np.ix_(rows, cols)]
            # stay inside one flipped copy: a block across the mirror line looks like a kaleidoscope
            oy = rng.integers(0, cell_h - block, candidates) + cell_h * rng.integers(0, h // cell_h, candidates)
            ox = rng.integers(0, cell_w - block, candidates) + cell_w * rng.integers(0, w // cell_w, candidates)
            small, weight = here[::stride, ::stride], have[::stride, ::stride, None]
            costs = np.array([
                np.sum(((src[y : y + block : stride, x : x + block : stride] - small) ** 2) * weight)
                for y, x in zip(oy, ox)
            ])
            reuse = np.array([used[y : y + block : 16, x : x + block : 16].mean() for y, x in zip(oy, ox)])
            costs = costs + reuse * reuse_penalty * max(float(np.median(costs)), 1.0)
            best = rng.choice(np.argsort(costs)[:3])
            used[oy[best] : oy[best] + block, ox[best] : ox[best] + block] += 1.0
            patch = src[oy[best] : oy[best] + block, ox[best] : ox[best] + block]
            err = np.sum((patch - here) ** 2, axis=-1)
            mask = np.ones((block, block), dtype=np.float32)
            mid = block // 2
            if have[mid, : overlap // 2].mean() > 0.5:
                mask[:, :overlap] = np.minimum(mask[:, :overlap], _seam_mask(err[:, :overlap], False))
            if have[mid, -overlap // 2 :].mean() > 0.5:
                mask[:, -overlap:] = np.minimum(mask[:, -overlap:], _seam_mask(err[:, -overlap:], True))
            if have[: overlap // 2, mid].mean() > 0.5:
                mask[:overlap] = np.minimum(mask[:overlap], _seam_mask(err[:overlap].T, False).T)
            if have[-overlap // 2 :, mid].mean() > 0.5:
                mask[-overlap:] = np.minimum(mask[-overlap:], _seam_mask(err[-overlap:].T, True).T)
            soft = ndimage.gaussian_filter(mask, 1.6)
            soft = np.where(have > 0, soft, 1.0)[..., None]
            out[np.ix_(rows, cols)] = here * (1 - soft) + patch * soft
            filled[np.ix_(rows, cols)] = 1.0
    return out


def relief(albedo, strength, fine=1.0, coarse=7.0, coarse_weight=0.6):
    """Height from brightness (dark = crevice) plus a tangent-space normal, both tiling."""
    lum = luminance(albedo)
    small = ndimage.gaussian_filter(lum, fine, mode="wrap")
    large = ndimage.gaussian_filter(lum, coarse, mode="wrap")
    height = small * (1 - coarse_weight) + large * coarse_weight
    lo, hi = np.percentile(height, [1, 99])
    height = np.clip((height - lo) / max(hi - lo, 1e-4), 0, 1)
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    nz = 1.0 / np.sqrt(dx * dx + dy * dy + 1.0)
    return height, np.stack([-dx * nz * 0.5 + 0.5, dy * nz * 0.5 + 0.5], axis=-1)


def match_mean(img, target, amount=1.0):
    """Shift the average colour toward target, keep the contrast."""
    gain = np.array(target, dtype=np.float32) / np.maximum(img.reshape(-1, 3).mean(0), 1e-3)
    return np.clip(img * (1 + (gain - 1) * amount), 0, 1)


def save(img, path, quality=90):
    data = Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8))
    data.save(path, quality=quality, method=6)  # a fresh image: no EXIF from the photo
