"""Stone. No photo shows one from close enough for a whole tile."""
import numpy as np
from scipy import ndimage

import texture_lib as tl
from photos import crop, photo

SIZE = 1024
# A clean part of the slab at location 1: about 17 cm across, which is a quarter of the tile.
SLAB = (4048, 765, 160, 150)
# The stone between its grains, the dirt in its pits and cracks, and the crusts of lichen on it.
STONE, DIRT, LICHEN = (0.47, 0.475, 0.445), (0.15, 0.14, 0.115), (0.6, 0.62, 0.53)


def _like(sample, size, share, seed):
    """Grain without a seam that is spread over fine and coarse like that of the sample, which covers `share` of the tile."""
    rng = np.random.default_rng(seed)
    fade = np.outer(np.hanning(sample.shape[0]), np.hanning(sample.shape[1]))[..., None]
    spectrum = np.abs(np.fft.fftshift(np.fft.fft2((sample - sample.mean((0, 1))) * fade, axes=(0, 1)), axes=(0, 1)))
    spectrum = np.dstack([ndimage.gaussian_filter(spectrum[..., c], 1.2) for c in range(3)])
    along, across = np.meshgrid(np.fft.fftfreq(size) * size, np.fft.fftfreq(size) * size, indexing="ij")
    at = [along * share + sample.shape[0] // 2, across * share + sample.shape[1] // 2]
    size_of = np.stack([ndimage.map_coordinates(spectrum[..., c], at, order=1, mode="constant") for c in range(3)], -1)
    # The photo ends at grains of a millimetre: go on from there in the same way, finer and weaker.
    radius = np.hypot(along, across)
    limit = 0.42 * sample.shape[1] / share
    edge = size_of[(radius > limit * 0.9) & (radius < limit)].mean(0)
    size_of = np.where((radius > limit)[..., None], edge * (limit / np.maximum(radius, 1))[..., None] ** 1.3, size_of)
    phases = np.exp(1j * np.angle(np.fft.fft2(rng.standard_normal((size, size)))))
    grain = np.fft.ifft2(size_of * phases[..., None], axes=(0, 1)).real
    return (grain / grain.std() * sample.std()).astype(np.float32)


def _cracks(seed, falloff, width):
    """Thin lines where two slow noises are equal, 1 in the middle of a line."""
    difference = tl.tiling_noise(SIZE, falloff, seed) - tl.tiling_noise(SIZE, falloff, seed + 1)
    slope = np.hypot(*(np.roll(difference, -1, axis) - np.roll(difference, 1, axis) for axis in (0, 1))) / 2
    return np.exp(-((difference / np.maximum(slope, 1e-4) / width) ** 2))


def _specks(seed, share, soft):
    """Grains of one mineral: `share` of the stone, each a few pixels wide."""
    noise = ndimage.gaussian_filter(np.random.default_rng(seed).standard_normal((SIZE, SIZE)), 1.1, mode="wrap")
    limit = np.quantile(noise, 1 - share)
    return np.clip((noise - limit) / (noise.std() * soft), 0, 1).astype(np.float32)


def rock():
    """Grey-green stone that ice carried here: its colours and its stains are those of the slab at location 1, its grain is drawn."""
    slab = tl.even_out(tl.resize(crop(photo(1, "11.52.36"), *SLAB), 320, 300), 60, 0.8)
    stains = _like(slab, SIZE, 0.26, 41)
    pits, clouds, crust = tl.tiling_noise(SIZE, 0.95, 43), tl.tiling_noise(SIZE, 1.9, 44), tl.tiling_noise(SIZE, 1.3, 45)
    light = tl.luminance(stains)
    stone = np.array(STONE, np.float32) + (light * 0.42 + (clouds - 0.5) * 0.16)[..., None] + (stains - light[..., None]) * 0.35
    # Pale and dark minerals between a finer mass.
    pale, dark = _specks(51, 0.13, 0.5), _specks(52, 0.17, 0.5)
    stone = stone * (1 + 0.24 * pale - 0.34 * dark + 0.1 * (tl.tiling_noise(SIZE, 0.15, 53) - 0.5))[..., None]
    # Pits and a few cracks hold dirt.
    hollow = np.clip((0.17 - pits) * 7, 0, 1) * 0.7
    crack = _cracks(61, 1.9, 1.5) * np.clip((clouds - 0.6) * 6, 0, 1)
    dirt = np.maximum(hollow, crack * 0.75)[..., None]
    stone = stone * (1 - dirt) + np.array(DIRT, np.float32) * dirt
    # Crusts of lichen: paler, with a sharp ragged edge.
    lichen = np.clip((crust + (pits - 0.5) * 0.3 - 0.8) * 16, 0, 1) * 0.75
    grey = np.array(LICHEN, np.float32) * (0.8 + 0.4 * tl.tiling_noise(SIZE, 0.45, 46))[..., None]
    color = np.clip(stone * (1 - lichen[..., None]) + grey * lichen[..., None], 0, 1)
    height = 0.55 + (ndimage.gaussian_filter(light, 2, mode="wrap")) * 0.5 + (clouds - 0.5) * 0.3 - dirt[..., 0] * 0.35 + (pale - dark) * 0.05 + lichen * 0.06
    return tl.Tile(color, np.clip(height, 0, 1))


JOBS = {"rock": rock}
