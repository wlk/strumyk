"""Single leaves, cut out of the photos along their real edge, for the atlas `leaves.webp`."""
from typing import NamedTuple, Optional

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

import texture_lib as tl

# The game reads the same numbers from src/config/leafAtlas.ts.
COLUMNS, ROWS, CELL = 4, 4, 256
# Width of the sheet that carries a leaf in the game, as a share of its length.
SHEET = 0.62
# Room around a leaf, as a share of its cell: smaller mipmaps must not mix neighbours.
MARGIN = 0.03
SUPERSAMPLE = 4
STEM_WIDTH = 0.022  # share of the length of the leaf
GAP = 0.45  # darker than this share of the usual brightness of a leaf is a gap beside it

Point = tuple[float, float]


class Leaf(NamedTuple):
    location: int
    time: str
    # Everything in pixels of the photo. A stem that something covers is None.
    stem: Optional[Point]
    base: Point
    tip: Point
    outline: tuple[Point, ...]


# Drawn by hand around leaves that lie nearly flat. Twigs carry cells 0, 1, 2, 4 and 5 (src/render/textures.ts):
# keep beech leaves there. src/sim/leafKinds.ts says how common each of them is on the ground.
LEAVES = (
    # beech, whole, orange brown
    Leaf(7, "13.16.59", stem=(2240, 2664), base=(2282, 2665), tip=(2662, 2604), outline=(
        (2280, 2645), (2300, 2620), (2300, 2592), (2331, 2565), (2355, 2534), (2410, 2512), (2450, 2512),
        (2480, 2522), (2505, 2535), (2548, 2550), (2572, 2555), (2600, 2572), (2625, 2589), (2652, 2598),
        (2662, 2604), (2652, 2628), (2630, 2650), (2615, 2682), (2598, 2720), (2575, 2742), (2558, 2758),
        (2520, 2782), (2485, 2790), (2450, 2786), (2410, 2772), (2365, 2748), (2332, 2734), (2305, 2702),
        (2282, 2668),
    )),
    # beech, red brown, one side folded over
    Leaf(7, "13.16.59", stem=(4732, 2359), base=(4760, 2368), tip=(5138, 2506), outline=(
        (4759, 2368), (4800, 2350), (4838, 2342), (4835, 2315), (4865, 2314), (4900, 2292), (4950, 2284),
        (4995, 2290), (5045, 2320), (5085, 2348), (5115, 2388), (5138, 2430), (5142, 2480), (5135, 2506),
        (5100, 2520), (5065, 2538), (5030, 2534), (5000, 2529), (4950, 2514), (4930, 2514), (4900, 2512),
        (4875, 2498), (4845, 2488), (4815, 2465), (4790, 2432), (4770, 2405),
    )),
    # beech, red with dark spots
    Leaf(4, "12.58.12", stem=None, base=(4385, 2039), tip=(4853, 2836), outline=(
        (4370, 2024), (4445, 2051), (4581, 2066), (4656, 2096), (4702, 2156), (4740, 2247), (4838, 2292),
        (4875, 2383), (4943, 2436), (4948, 2481), (4928, 2549), (4958, 2624), (4981, 2730), (4928, 2805),
        (4838, 2843), (4747, 2813), (4641, 2760), (4566, 2685), (4490, 2609), (4400, 2549), (4324, 2481),
        (4309, 2428), (4264, 2330), (4279, 2262), (4309, 2187), (4324, 2096),
    )),
    # oak, long lobes
    Leaf(7, "13.16.57", stem=(5089, 878), base=(5052, 924), tip=(4934, 1207), outline=(
        (5052, 925), (5018, 927), (4994, 942), (4960, 951), (4943, 968), (4956, 972), (4909, 989), (4870, 1009),
        (4866, 1017), (4879, 1024), (4909, 1030), (4900, 1051), (4857, 1077), (4827, 1103), (4829, 1111),
        (4870, 1107), (4857, 1129), (4853, 1141), (4827, 1148), (4825, 1163), (4851, 1171), (4857, 1189),
        (4874, 1197), (4887, 1193), (4896, 1169), (4917, 1169), (4921, 1193), (4934, 1208), (4945, 1210),
        (4956, 1184), (4977, 1141), (4986, 1150), (4999, 1167), (5011, 1165), (5018, 1141), (5016, 1107),
        (5029, 1081), (5031, 1060), (5041, 1077), (5054, 1088), (5061, 1056), (5054, 1013), (5061, 979),
        (5063, 944),
    )),
    # beech, golden, worn tip
    Leaf(4, "12.58.22", stem=None, base=(2411, 1463), tip=(2329, 1982), outline=(
        (2411, 1463), (2486, 1471), (2525, 1479), (2529, 1577), (2552, 1656), (2572, 1758), (2552, 1868),
        (2529, 1927), (2454, 2001), (2407, 2013), (2321, 1986), (2203, 1974), (2140, 1915), (2093, 1829),
        (2054, 1711), (2069, 1648), (2203, 1546), (2297, 1475), (2376, 1458),
    )),
    # beech, orange
    Leaf(4, "12.58.22", stem=None, base=(4675, 2604), tip=(4366, 2941), outline=(
        (4457, 2595), (4622, 2598), (4675, 2604), (4705, 2661), (4726, 2727), (4721, 2793), (4680, 2859),
        (4639, 2933), (4592, 2971), (4473, 2963), (4399, 2933), (4341, 2826), (4305, 2727), (4374, 2644),
    )),
    # oak, long, blue grey
    Leaf(7, "13.16.57", stem=(673, 1581), base=(637, 1653), tip=(540, 1942), outline=(
        (636, 1642), (622, 1658), (601, 1664), (575, 1669), (551, 1679), (556, 1685), (540, 1701), (514, 1712),
        (503, 1727), (514, 1733), (516, 1756), (504, 1769), (488, 1807), (472, 1838), (475, 1842), (490, 1842),
        (488, 1865), (475, 1875), (472, 1884), (479, 1904), (501, 1916), (511, 1936), (530, 1939), (543, 1944),
        (556, 1936), (564, 1907), (575, 1888), (598, 1883), (614, 1899), (618, 1884), (617, 1846), (626, 1838),
        (649, 1833), (662, 1817), (654, 1801), (649, 1762), (662, 1749), (678, 1762), (686, 1756), (684, 1736),
        (675, 1704), (675, 1679), (659, 1646), (651, 1642),
    )),
    # oak, grey, pale specks
    Leaf(7, "13.16.59", stem=(5440, 1690), base=(5396, 1752), tip=(5248, 2040), outline=(
        (5395, 1752), (5350, 1748), (5290, 1742), (5280, 1750), (5300, 1768), (5310, 1780), (5250, 1769),
        (5235, 1772), (5242, 1795), (5255, 1820), (5215, 1825), (5200, 1835), (5150, 1850), (5145, 1865),
        (5165, 1875), (5200, 1885), (5158, 1895), (5142, 1912), (5150, 1930), (5160, 1938), (5140, 1960),
        (5155, 1982), (5185, 1995), (5202, 2030), (5225, 2022), (5250, 2042), (5265, 2035), (5280, 2012),
        (5320, 1995), (5335, 1978), (5350, 1992), (5362, 1985), (5375, 1945), (5355, 1905), (5338, 1885),
        (5332, 1850), (5355, 1835), (5370, 1835), (5390, 1849), (5410, 1825), (5418, 1795), (5418, 1760),
    )),
    # red oak, wide
    Leaf(4, "12.58.22", stem=None, base=(699, 1510), tip=(712, 2514), outline=(
        (524, 1633), (569, 1542), (647, 1504), (705, 1523), (757, 1504), (802, 1510), (809, 1562), (899, 1527),
        (941, 1555), (938, 1601), (899, 1640), (906, 1672), (1055, 1685), (1126, 1739), (1106, 1788), (1029, 1821),
        (1029, 1866), (1158, 1879), (1242, 1957), (1223, 1996), (1139, 2028), (1152, 2073), (1204, 2125),
        (1230, 2183), (1210, 2203), (1139, 2235), (1171, 2306), (1165, 2358), (1094, 2391), (1081, 2488),
        (1035, 2501), (1009, 2475), (977, 2410), (873, 2404), (757, 2410), (699, 2507), (627, 2540), (576, 2514),
        (563, 2436), (511, 2423), (414, 2417), (459, 2306), (459, 2268), (368, 2268), (317, 2255), (342, 2203),
        (433, 2151), (472, 2106), (465, 2060), (394, 2060), (342, 2048), (349, 2009), (433, 1944), (491, 1912),
        (498, 1853), (478, 1827), (414, 1782), (427, 1750), (498, 1743), (550, 1704), (588, 1659), (576, 1633),
    )),
    # oak, short, bleached
    Leaf(4, "12.58.22", stem=None, base=(1119, 2753), tip=(757, 2423), outline=(
        (699, 2527), (705, 2475), (750, 2417), (802, 2397), (848, 2400), (886, 2423), (951, 2423), (1009, 2462),
        (1022, 2540), (1016, 2598), (1061, 2602), (1113, 2637), (1122, 2695), (1117, 2753), (1061, 2857),
        (1003, 2876), (938, 2876), (919, 2844), (919, 2805), (873, 2805), (796, 2837), (718, 2831), (708, 2799),
        (731, 2760), (718, 2727), (653, 2695), (656, 2663), (690, 2637), (679, 2604), (653, 2572),
    )),
    # oak, violet grey
    Leaf(4, "12.58.12", stem=None, base=(2250, 2118), tip=(1707, 2325), outline=(
        (1703, 2322), (1758, 2352), (1831, 2356), (1831, 2298), (1910, 2280), (1916, 2243), (1976, 2255),
        (2104, 2219), (2122, 2176), (2171, 2182), (2207, 2152), (2256, 2152), (2268, 2213), (2231, 2249),
        (2231, 2334), (2159, 2365), (2134, 2407), (2074, 2431), (2055, 2462), (2001, 2522), (1940, 2522),
        (1928, 2504), (1825, 2510), (1806, 2468), (1758, 2456),
    )),
    # oak, grey, broad
    Leaf(4, "12.58.12", stem=None, base=(5117, 1892), tip=(4400, 1372), outline=(
        (4400, 1417), (4407, 1319), (4445, 1308), (4506, 1349), (4656, 1387), (4717, 1432), (4807, 1440),
        (4815, 1492), (4898, 1523), (4951, 1553), (4973, 1621), (4981, 1704), (5064, 1711), (5049, 1772),
        (5064, 1840), (5109, 1885), (5019, 1892), (4928, 1847), (4883, 1824), (4807, 1794), (4777, 1749),
        (4709, 1704), (4611, 1681), (4596, 1658), (4521, 1628), (4506, 1568), (4415, 1515), (4397, 1477),
    )),
    # aspen, nearly bleached
    Leaf(7, "13.16.59", stem=(1588, 2677), base=(1558, 2623), tip=(1420, 2396), outline=(
        (1512, 2354), (1518, 2371), (1516, 2384), (1546, 2393), (1554, 2407), (1564, 2436), (1580, 2457),
        (1588, 2479), (1597, 2511), (1597, 2557), (1593, 2582), (1586, 2600), (1573, 2627), (1557, 2630),
        (1536, 2630), (1500, 2643), (1471, 2639), (1450, 2625), (1429, 2600), (1400, 2561), (1373, 2539),
        (1368, 2526), (1368, 2500), (1380, 2482), (1400, 2479), (1421, 2457), (1412, 2450), (1407, 2439),
        (1418, 2418), (1416, 2396), (1450, 2384), (1486, 2370),
    )),
    # beech, torn on one side
    Leaf(4, "12.58.12", stem=None, base=(1585, 2592), tip=(1439, 1856), outline=(
        (1581, 2586), (1439, 2620), (1303, 2450), (1282, 2409), (1520, 2314), (1520, 2151), (1472, 2097),
        (1357, 2050), (1411, 1921), (1432, 1856), (1561, 1900), (1629, 1896), (1662, 1968), (1703, 1941),
        (1764, 2009), (1825, 2118), (1805, 2233), (1710, 2369), (1649, 2491), (1601, 2572),
    )),
    # oak, pale
    Leaf(7, "13.16.57", stem=(4458, 1916), base=(4539, 1882), tip=(4805, 1850), outline=(
        (4540, 1890), (4520, 1860), (4522, 1820), (4545, 1822), (4552, 1765), (4570, 1750), (4590, 1760),
        (4595, 1780), (4630, 1742), (4650, 1740), (4658, 1768), (4690, 1768), (4700, 1752), (4722, 1748),
        (4725, 1775), (4765, 1780), (4772, 1800), (4830, 1810), (4805, 1842), (4808, 1870), (4818, 1885),
        (4750, 1896), (4775, 1920), (4770, 1935), (4730, 1930), (4702, 1895), (4680, 1935), (4675, 1952),
        (4640, 1948), (4605, 1918), (4600, 1938), (4555, 1925), (4548, 1900),
    )),
    # oak, stretched, seen from below
    Leaf(4, "12.58.22", stem=None, base=(4639, 2099), tip=(4107, 2248), outline=(
        (4102, 2231), (4209, 2165), (4292, 2079), (4328, 2074), (4341, 2116), (4432, 2083), (4482, 2046),
        (4506, 2074), (4614, 2058), (4642, 2099), (4639, 2157), (4523, 2264), (4449, 2297), (4506, 2314),
        (4490, 2355), (4374, 2363), (4292, 2347), (4267, 2297), (4110, 2256),
    )),
)


def smooth(outline, steps=6):
    """A closed curve through all points (Catmull-Rom)."""
    p = np.array(outline, dtype=np.float32)
    before, after, later = np.roll(p, 1, 0), np.roll(p, -1, 0), np.roll(p, -2, 0)
    curve = [
        0.5 * (2 * p + (after - before) * t + (2 * before - 5 * p + 4 * after - later) * t**2 + (3 * p - before - 3 * after + later) * t**3)
        for t in np.arange(steps, dtype=np.float32) / steps
    ]
    return np.stack(curve, axis=1).reshape(-1, 2)


def spread_colour(rgb, alpha):
    """Continue the colours of the leaf beyond its edge: no dark halo in mipmaps."""
    inside = ndimage.binary_erosion(alpha > 0.99, iterations=2).astype(np.float32)
    result, known = np.zeros_like(rgb), np.zeros_like(inside)
    for sigma in (2, 5, 12, 40):
        weight = ndimage.gaussian_filter(inside, sigma)
        colour = np.dstack([ndimage.gaussian_filter(rgb[..., c] * inside, sigma) for c in range(3)])
        take = (known == 0) & (weight > 0.02)
        result[take] = (colour / np.maximum(weight, 1e-4)[..., None])[take]
        known[take] = 1
    result[known == 0] = (rgb * inside[..., None]).sum((0, 1)) / inside.sum()
    return np.where(inside[..., None] > 0, rgb, result)


def trim_gaps(rgb, alpha):
    """The dark gaps between leaves are not part of one: take them off where the outline ran across them."""
    lum = tl.luminance(rgb)
    gap = (lum < GAP * np.median(lum[alpha > 0.5])) & (alpha > 0)
    labels, _ = ndimage.label(gap | (alpha == 0))
    outside = np.unique(labels[alpha == 0])
    leaf = ndimage.binary_opening(~np.isin(labels, outside[outside > 0]), iterations=1)
    return np.minimum(alpha, np.clip(ndimage.gaussian_filter(leaf.astype(np.float32), 0.7) * 2 - 0.5, 0, 1))


# The leaves lay in the shade below a blue sky. This gives them the colours that they have in plain daylight.
OPEN_SHADE = np.array([1.05, 0.92, 0.68], np.float32)


def cut(photo, leaf):
    """One cell: the stem at the bottom, the tip at the top, in its true proportions."""
    base, tip = np.array(leaf.base, np.float32), np.array(leaf.tip, np.float32)
    along = (tip - base) / np.linalg.norm(tip - base)
    across = np.array([-along[1], along[0]])
    curve = smooth(leaf.outline)
    ends = curve if leaf.stem is None else np.vstack([curve, np.array(leaf.stem, np.float32)])
    u, v = (ends - base) @ across, (ends - base) @ along
    room = 1 - 2 * MARGIN
    length = max(np.ptp(v) / room, np.ptp(u) / (SHEET * room))  # photo pixels from the bottom to the top of the cell
    middle = base + across * (u.min() + u.max()) / 2 + along * (v.min() + v.max()) / 2

    def to_cell(points):
        offset = np.atleast_2d(np.array(points, np.float32)) - middle
        return np.column_stack([(offset @ across) / (length * SHEET) + 0.5, 0.5 - (offset @ along) / length])

    size = CELL * SUPERSAMPLE
    mask = Image.new("L", (size, size))
    draw = ImageDraw.Draw(mask)
    draw.polygon([tuple(p) for p in to_cell(curve) * size], fill=255)
    blade = np.asarray(mask.resize((CELL, CELL), Image.BOX), np.float32) / 255
    stem = np.zeros_like(blade)
    if leaf.stem is not None:
        mask = Image.new("L", (size, size))
        ImageDraw.Draw(mask).line([tuple(p) for p in to_cell([leaf.stem, leaf.base]) * size], fill=255, width=round(STEM_WIDTH / SHEET * size))
        stem = np.asarray(mask.resize((CELL, CELL), Image.BOX), np.float32) / 255

    grid = (np.arange(CELL, dtype=np.float32) + 0.5) / CELL - 0.5
    x, y = np.meshgrid(grid * length * SHEET, -grid * length)
    places = middle + x[..., None] * across + y[..., None] * along
    # Several pixels of the photo fall on one of the cell: blur first, or fine veins turn into noise.
    reach = int(length)
    left, top = np.maximum(middle.astype(int) - reach, 0)
    part = photo[top : top + 2 * reach, left : left + 2 * reach]
    blurred = ndimage.gaussian_filter(part, (length / CELL * 0.4, length / CELL * 0.4, 0))
    rgb = tl.sample(blurred, places[..., 0] - left, places[..., 1] - top)
    rgb = tl.tame_highlights(rgb, 0.68, 0.5)
    alpha = np.maximum(trim_gaps(rgb, blade), stem)
    return np.dstack([spread_colour(rgb * OPEN_SHADE, alpha), alpha])


def atlas(photo):
    """All leaves side by side. `photo` loads a picture by its location and time."""
    if len(LEAVES) != COLUMNS * ROWS:
        raise ValueError(f"{len(LEAVES)} leaves do not fill {COLUMNS} x {ROWS} cells")
    pictures = {key: photo(*key) for key in {(leaf.location, leaf.time) for leaf in LEAVES}}
    cells = [cut(pictures[leaf.location, leaf.time], leaf) for leaf in LEAVES]
    return np.vstack([np.hstack(cells[row * COLUMNS : (row + 1) * COLUMNS]) for row in range(ROWS)])
