# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy"]
# ///
"""Make the heads of the walkers that others see: ten people who do not exist.

Run:  uv run tools/build_heads.py
      MAKEHUMAN=<folder> uv run ...    a copy of MakeHuman that is there already, instead of downloading it
Out:  public/heads.bin                 read by src/render/head/headData.ts, see `write` for what is in it

The shape of a head is the one thing here that is not made by hand. It comes from MakeHuman (www.makehumancommunity.org), whose
mesh and targets were put together from many real people and are free for everybody (CC0 1.0). A target moves the corners of the
mesh a little: toward a woman or a man, toward an age, toward a longer nose. A person below is a mixture of them.
"""
import hashlib
import io
import os
import random
import tarfile
import tempfile
import urllib.request
import zlib
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "heads.bin"
# The same version for everybody: another one may count its corners differently.
VERSION = "a8bc2d54ff0ac92e78ff71431b1023eda42bf482"
SOURCE = f"https://codeload.github.com/makehumancommunity/makehuman/tar.gz/{VERSION}"
# In this file the corners are counted. With another one every number of a corner below would mean something else.
BASE_SHA256 = "8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c"
CACHE = Path.home() / ".cache" / "strumyk"
# Seconds without an answer.
PATIENCE = 60

# --- the people ---

EUROPE, AFRICA, ASIA = np.eye(3)[2], np.eye(3)[0], np.eye(3)[1]
# Woman or man (0..1), age, where their ancestors lived, weight (0..1), and the seed of all that makes a face their own.
PEOPLE = [
    (0.05, 28, EUROPE, 0.46, 191),
    (0.95, 22, AFRICA, 0.44, 470),
    (0.05, 28, 0.6 * AFRICA + 0.4 * EUROPE, 0.46, 315),
    (0.95, 63, 0.6 * EUROPE + 0.4 * ASIA, 0.5, 284),
    (0.05, 22, ASIA, 0.46, 129),
    (0.95, 41, EUROPE, 0.46, 594),
    (0.05, 50, AFRICA, 0.5, 439),
    (0.95, 41, ASIA, 0.48, 160),
    (0.05, 52, EUROPE, 0.48, 253),
    (0.95, 36, 0.6 * AFRICA + 0.4 * EUROPE, 0.46, 718),
]
# Pairs of targets of which a face gets a little of one or the other, on both sides of a face nearly the same.
WHOLE = [
    "head/head-fat", "nose/nose-hump", "nose/nose-volume", "nose/nose-width2", "nose/nose-point-width", "nose/nose-scale-depth",
    "nose/nose-nostrils-width", "chin/chin-width", "chin/chin-height", "chin/chin-prominent", "chin/chin-bones", "mouth/mouth-scale-horiz",
    "mouth/mouth-upperlip-volume", "mouth/mouth-lowerlip-volume", "mouth/mouth-philtrum-volume", "forehead/forehead-temple",
]
SIDED = [
    "cheek/{}-cheek-bones", "cheek/{}-cheek-volume", "cheek/{}-cheek-inner", "ears/{}-ear-wing", "ears/{}-ear-scale", "eyes/{}-eye-height2",
    "eyes/{}-eye-bag",
]
OUTLINES = ["oval", "round", "rectangular", "square", "triangular", "invertedtriangular", "diamond"]
# No face is the same on both sides: one that is looks like a mask.
CROOKED = ["brown-1", "brown-2", "cheek-1", "cheek-2", "ear-1", "ear-2", "eye-1", "eye-2", "eye-3", "eye-4", "jaw-1", "jaw-2", "jaw-3", "mouth-1", "mouth-2", "nose-1", "nose-2", "nose-3", "nose-4"]
OWN, BOTH_SIDES, OUTLINE, CROOKEDNESS = 0.3, 0.06, (0.1, 0.4), (0.1, 0.35)
# Without this everybody looks a little cross: corners of the mouth, 0..1.
FRIENDLY = 0.22

# --- measures: metres, seen from the point between the eyes: x to the left, up, and ahead ---

# From eye to eye. With it the heads are as long and as wide as those of real people (about 0.195 and 0.15).
EYES_APART = 0.0605
EYE_RADIUS = 0.0147
# Above this line, which is lower at the back, the hat hides the head: all have the same skull there, so that one hat fits everybody.
SKULL = {"at": 0.03, "slope": 0.3, "soft": 0.03}
# Nobody sees the head this far above that line, at the back, and so high above the eyes.
HIDDEN = {"over": 0.03, "behind": -0.055, "top": 0.1}
# The neck ends inside of the scarf, and is the same for all there. Toward the shoulders it gets wide, for which a jacket has no
# room: so far down it is no wider than that, measured from the middle of the neck, which leans back.
NECK = {"same": (-0.13, -0.165), "ends": -0.195, "down": (0.1, 0.135, 0.17), "widest": (0.072, 0.0585, 0.057), "middle": (-0.085, -0.092, -0.1), "front": (-0.045, -0.02)}
# How high the edges of the lids are above the middle of the eye. In grown-ups who are awake the upper one is 3.5 to 4 mm above it,
# a little less with age, and the lower one 5 to 5.5 mm below, and lower with age. Lower ones look frightened.
LIDS = {"upper": (0.0036, 0.0029), "lower": (-0.0053, -0.0062)}
# From the eyes to the chin, for women and men. The mixtures are longer and shorter than that; so much of the difference is taken away.
FACE = {"long": (0.1045, 0.114), "share": 0.6, "begins": -0.012, "soft": 0.006}

# Corners of the mesh that mean something: the line where lip begins, and the edge of the lids of the left eye.
LIP_LINE, LIP_INSIDE = (466, 7222), 474
# A row around the slit of the mouth, right behind the lips. What is behind it is left out, and a dark patch closes it.
MOUTH = (474, 7229)
LID_EDGE, LID_OUTSIDE = (6785, 6838), (11465, 11483)
EYE_CORNERS = {1: range(13606, 13614), -1: range(13614, 13622)}
# The body comes first in the mesh. Behind it are clothes, hair and the bones.
BODY_CORNERS = 13380


class Mesh:
    """The mesh of MakeHuman: one corner for each line, the four corners of every face of the body, and where the features of a face are."""

    def __init__(self, folder):
        self.targets = folder / "targets"
        base = (folder / "3dobjs" / "base.obj").read_bytes()
        if hashlib.sha256(base).hexdigest() != BASE_SHA256:
            raise SystemExit(f"{folder} holds another version of MakeHuman. This tool needs {VERSION}.")
        corners, faces, group = [], [], ""
        for line in base.decode("utf-8").splitlines():
            kind, *rest = line.split() or [""]
            if kind == "v":
                corners.append([float(value) for value in rest])
            elif kind == "g":
                group = rest[0]
            elif kind == "f" and group == "body":
                faces.append([int(corner.split("/")[0]) - 1 for corner in rest])
        self.corners, self.faces = np.array(corners), np.array(faces)
        self.beside = {}
        for face in self.faces:
            for a, b in zip(face, np.roll(face, -1)):
                self.beside.setdefault(a, set()).add(b)
                self.beside.setdefault(b, set()).add(a)
        # Metres in one unit of the mesh.
        self.metres = EYES_APART / np.linalg.norm(self.corners[EYE_CORNERS[1]].mean(0) - self.corners[EYE_CORNERS[-1]].mean(0))
        # The corner on the other side. The mesh itself is the same on both sides.
        places = {tuple(np.round(corner, 3)): n for n, corner in enumerate(self.corners[:BODY_CORNERS])}
        self.mirror = np.arange(len(self.corners))
        for place, n in places.items():
            self.mirror[n] = places.get((-place[0] + 0.0, *place[1:]), n)
        self.find_mouth()
        self.find_lids()

    def find_mouth(self):
        self.mouth, self.lip_line = self.loop(*MOUTH), self.loop(*LIP_LINE)
        inside = self.within(set(self.lip_line), LIP_INSIDE)
        self.lips = inside | set(self.lip_line)
        self.lips_seen = self.within(set(self.mouth) | set(self.lip_line), min(self.beside[LIP_LINE[0]] & inside))

    def find_lids(self):
        """For each eye the rows of corners from the edge of its lids inward: the edge, and three more."""
        self.lid_rows = {}
        for side in (1, -1):
            on_side = lambda row: row if side > 0 else [int(self.mirror[corner]) for corner in row]
            rows, before = [on_side(self.loop(*LID_EDGE))], set(on_side(self.loop(*LID_OUTSIDE)))
            for _ in range(3):
                rows.append(sorted({n for corner in rows[-1] for n in self.beside[corner]} - set(rows[-1]) - before))
                before |= set(rows[-2])
            self.lid_rows[side] = rows
        self.inside_lids = {corner for rows in self.lid_rows.values() for row in rows[1:] for corner in row}

    def target(self, name):
        lines = [line.split() for line in (self.targets / f"{name}.target").read_text(encoding="utf-8").splitlines() if line.strip() and line[0] != "#"]
        # Some targets are empty: the mesh is that person already.
        return np.array([int(line[0]) for line in lines], int), np.array([[float(value) for value in line[1:4]] for line in lines]).reshape(-1, 3)

    def mixed(self, shares):
        corners = self.corners.copy()
        for name, share in shares:
            if share:
                which, way = self.target(name)
                corners[which] += way * share
        return corners

    def loop(self, a, b):
        """The closed row of edges that goes straight on from a to b."""
        row = [a, b]
        while True:
            crossed = {corner for face in self.faces if row[-2] in face and row[-1] in face for corner in face}
            (ahead,) = self.beside[row[-1]] - crossed
            if ahead == row[0]:
                return row
            row.append(ahead)

    def within(self, row, start):
        """All corners on the same side of a closed row as `start`."""
        found, new = {start}, [start]
        while new:
            new = [n for corner in new for n in self.beside[corner] if n not in found and n not in row and not found.add(n)]
        return found


def somebody(gender, age, race, weight, seed):
    """The targets of a person, each with its share."""
    chance = random.Random(seed)
    old = min(max((age - 25) / 65, 0), 1)
    heavy = {"minweight": max(0, 1 - 2 * weight), "averageweight": 1 - abs(2 * weight - 1), "maxweight": max(0, 2 * weight - 1)}
    shares = []
    for sex, of_sex in (("female", 1 - gender), ("male", gender)):
        for years, of_years in (("young", 1 - old), ("old", old)):
            of_both = of_sex * of_years
            shares += [(f"macrodetails/{name}-{sex}-{years}", of_both * share) for name, share in zip(("african", "asian", "caucasian"), race)]
            shares += [(f"macrodetails/universal-{sex}-{years}-averagemuscle-{name}", of_both * share) for name, share in heavy.items()]
    some = lambda: max(-1, min(1, chance.gauss(0, OWN)))
    toward = lambda name, share: (f"{name}-{'incr' if share > 0 else 'decr'}", abs(share))
    shares += [toward(name, some()) for name in WHOLE]
    for name in SIDED:
        share = some()
        shares += [toward(name.format(side), share + chance.gauss(0, BOTH_SIDES)) for side in "lr"]
    shares.append((f"head/head-{chance.choice(OUTLINES)}", chance.uniform(*OUTLINE)))
    shares += [(f"asym/asym-{name}-{chance.choice('lr')}", chance.uniform(*CROOKEDNESS)) for name in chance.sample(CROOKED, 6)]
    shares.append(("expression/units/caucasian/mouth-corner-puller", FRIENDLY))
    return shares


def smooth(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def seen_from_eyes(corners):
    """In metres, from the point between the eyes, as large as a head is."""
    left, right = (corners[EYE_CORNERS[side]].mean(0) for side in (1, -1))
    return (corners - (left + right) / 2) * EYES_APART / np.linalg.norm(left - right)


def under_hat(corners):
    """How far a corner is above the line of the hat, metres."""
    return corners[:, 1] - SKULL["at"] - SKULL["slope"] * (corners[:, 2] - 0.015)


def awake(corners, age, mesh):
    """With eyes that are open as far as those of people are. The mixtures look tired, and most men of them stare."""
    head = seen_from_eyes(corners)
    years = min(max((age - 25) / 50, 0), 1)
    opened = corners.copy()
    for side, name in ((1, "left"), (-1, "right")):
        edge = mesh.lid_rows[side][0]
        for lid, target, least in (("upper", "opened-up", -0.5), ("lower", "slit", 0)):
            which, way = mesh.target(f"expression/units/caucasian/eye-{name}-{target}")
            if lid == "lower":
                # Of eyes that squint only the lower lids, which go up.
                rises = way[:, 1] > 0
                which, way = which[rises], way[rises]
            young, old = LIDS[lid]
            moves = dict(zip(which, way[:, 1] * mesh.metres))
            middle = [corner for corner in edge if corner in moves and abs(abs(head[corner][0]) - EYES_APART / 2) < 0.006]
            corner = (max if lid == "upper" else min)(middle, key=lambda n: head[n][1])
            opened[which] += way * min(max((young + (old - young) * years - head[corner][1]) / moves[corner], least), 1)
    return opened


def with_chin(head, gender):
    """With a chin that is about as far below the eyes as those of people are. `head`: seen from the eyes."""
    is_chin = (np.abs(head[:, 0]) < 0.01) & (head[:, 2] > 0.015) & (head[:, 1] > -0.16)
    long = -head[is_chin, 1].min()
    wanted = FACE["long"][0] + (FACE["long"][1] - FACE["long"][0]) * gender
    below = FACE["begins"] - head[:, 1]
    below = (np.sqrt(below**2 + FACE["soft"] ** 2) + below) / 2
    return head - np.outer(below, [0, FACE["share"] * (wanted - long) / (long + FACE["begins"]), 0])


def fitted(corners, common, mesh):
    """A head that wears the same hat and the same scarf as everybody, and whose lids lie on its eyes."""
    skull = smooth(-SKULL["soft"], SKULL["soft"] / 2, under_hat(common))
    neck = smooth(*NECK["same"], common[:, 1])
    share = np.maximum(skull, neck)[:, None]
    fit = corners * (1 - share) + common * share
    axis = np.interp(-fit[:, 1], NECK["down"], NECK["middle"])
    across, along = fit[:, 0], fit[:, 2] - axis
    most = np.interp(-fit[:, 1], NECK["down"], NECK["widest"])
    held = np.minimum(1, most / (np.hypot(across, along) + 1e-9))
    # The chin hangs as low as that, but is no neck.
    held = 1 - (1 - held) * smooth(-NECK["down"][0] + 0.01, -NECK["down"][0] - 0.01, fit[:, 1]) * smooth(NECK["front"][1], NECK["front"][0], fit[:, 2])
    fit = np.stack([across * held, fit[:, 1], axis + along * held], 1)
    for side, rows in mesh.lid_rows.items():
        middle = np.array([side * EYES_APART / 2, 0, 0])
        # Skin lies on an eye and leaves no gap: the second row behind the edge never goes into the eye, and the third lies right on it.
        for row, least, most in ((rows[2], EYE_RADIUS + 0.0004, 1), (rows[3], EYE_RADIUS - 0.0002, EYE_RADIUS - 0.0002)):
            way = fit[row] - middle
            far = np.linalg.norm(way, axis=1, keepdims=True)
            fit[row] = middle + way / far * np.clip(far, least, most)
    return fit


def views(count):
    """Directions from all around, evenly spread."""
    n = np.arange(count) + 0.5
    up, turn = 1 - 2 * n / count, n * 2.399963
    return np.stack([np.cos(turn) * np.sqrt(1 - up * up), up, np.sin(turn) * np.sqrt(1 - up * up)], 1)


def seen(corners, faces, cell=0.0022, count=160):
    """For every face the share of the sky that it sees past the rest of the head: a coarse map of depths from many sides."""
    triangles = np.concatenate([faces[:, [0, 1, 2]], faces[:, [0, 2, 3]]])
    steps = [(i / 6, j / 6, 1 - (i + j) / 6) for i in range(7) for j in range(7 - i)]
    a, b, c = (corners[triangles[:, n]] for n in range(3))
    normal = np.cross(b - a, c - a)
    normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-12
    points = np.stack([a * u + b * v + c * w for u, v, w in steps], 1).reshape(-1, 3)
    light, all_light = np.zeros(len(points)), np.zeros(len(points))
    for way in views(count):
        across = np.cross(way, [0, 1, 0] if abs(way[1]) < 0.9 else [1, 0, 0])
        across /= np.linalg.norm(across)
        grid = [(points @ axis / cell).astype(int) for axis in (across, np.cross(way, across))]
        u, v = (line - line.min() for line in grid)
        place, depth = u * (v.max() + 1) + v, points @ way
        nearest = np.full(place.max() + 1, -np.inf)
        np.maximum.at(nearest, place, depth)
        facing = np.repeat(np.maximum(normal @ way, 0), len(steps))
        all_light += facing
        light += facing * (depth >= nearest[place] - cell * 1.6)
    share = (light / np.maximum(all_light, 1e-9)).reshape(len(triangles), -1).mean(1)
    return (share[: len(faces)] + share[len(faces):]) / 2


def off_row(points, row):
    """How far each point is from a closed row of points, metres."""
    best = np.full(len(points), np.inf)
    for a, b in zip(row, np.roll(row, -1, 0)):
        t = np.clip((points - a) @ (b - a) / max((b - a) @ (b - a), 1e-12), 0, 1)
        best = np.minimum(best, np.linalg.norm(points - a - t[:, None] * (b - a), axis=1))
    return best


def marks_of(head, mesh, faces, open_share):
    """
    What the shader has to know about a corner, and cannot see from its place. All faces have the same mesh, so a lip stays a lip in
    every one of them. 0..255 each: how far it goes along with the lid that closes the eye, how far it is outside of the edge of the
    lids and inside of the lips (128 is the line itself, 0.1 mm each), how much of the sky it sees, and whether it is on an ear.
    """
    lid = np.zeros(len(head))
    # The lid that closes the eye turns around the eye. The target says where each corner goes; the edge in the middle goes the whole way.
    for name in ("left", "right"):
        which, way = mesh.target(f"expression/units/caucasian/eye-{name}-closure")
        now, then = head[which], head[which] + way * mesh.metres
        turn = np.arctan2(now[:, 1], now[:, 2]) - np.arctan2(then[:, 1], then[:, 2])
        lid[which] = np.where(now[:, 2] > 0, turn, 0)
    lid = np.clip(lid / np.sort(lid)[-6], 0, 1)
    sided = lambda within, inside: np.where(np.isin(np.arange(len(head)), list(within)), inside, -inside)
    edge = np.minimum(*(off_row(head, head[rows[0]]) for rows in mesh.lid_rows.values())) * sided(mesh.inside_lids, -1)
    lip = off_row(head, head[mesh.lip_line]) * sided(mesh.lips, 1)
    # Ears that stand out more: their rims move most, their roots hardly at all.
    ear = np.zeros(len(head))
    for side in "lr":
        which, way = mesh.target(f"ears/{side}-ear-wing-incr")
        ear[which] = np.clip(4 * np.linalg.norm(way, axis=1) / np.linalg.norm(way, axis=1).max() - 0.4, 0, 1)
    around, count = np.zeros(len(head)), np.zeros(len(head))
    for n in range(4):
        np.add.at(around, faces[:, n], open_share)
        np.add.at(count, faces[:, n], 1)
    tenths = lambda metres: np.clip(128 + metres * 1e4, 0, 255)
    return np.stack([lid * 255, tenths(edge), tenths(lip), 255 * around / np.maximum(count, 1), 255 * ear]).round().astype(np.uint8)


def write(quads, marks, common, heads):
    """
    Four numbers: corners, faces, kinds of marks, people. Then the corners of the faces (16 bit), the marks (8 bit), the places of the
    common head, and how far each person is from it (16 bit, 0.02 mm), all of one kind after the other, so that they pack well.
    """
    fine = lambda metres: np.round(metres / 2e-5).astype("<i2")
    # One byte of a number after the other: the upper ones hardly ever change.
    planes = lambda numbers: np.frombuffer(numbers.tobytes(), np.uint8).reshape(-1, 2).T.tobytes()
    data = io.BytesIO()
    data.write(np.array([len(common), len(quads), len(marks), len(heads)], "<u4").tobytes())
    data.write(planes(np.diff(quads.astype("<i4").ravel(), prepend=0).astype("<i2")))
    data.write(marks.tobytes())
    data.write(planes(fine(common.T)))
    for head in heads:
        data.write(planes((fine(head.T) - fine(common.T)).astype("<i2")))
    packed = zlib.compressobj(9, zlib.DEFLATED, -15)
    OUT.write_bytes(packed.compress(data.getvalue()) + packed.flush())


def source():
    """The folder with the data of MakeHuman."""
    if "MAKEHUMAN" in os.environ:
        return Path(os.environ["MAKEHUMAN"]) / "makehuman" / "data"
    folder = CACHE / f"makehuman-{VERSION}"
    if not folder.exists():
        print(f"Downloading {SOURCE}")
        CACHE.mkdir(parents=True, exist_ok=True)
        # Unpacked beside its place and then moved there: whatever is in that place is complete.
        with tempfile.TemporaryDirectory(dir=CACHE) as unpacked:
            with urllib.request.urlopen(SOURCE, timeout=PATIENCE) as answer, tarfile.open(fileobj=io.BytesIO(answer.read())) as archive:
                wanted = [part for part in archive if "/data/targets/" in part.name or part.name.endswith("/3dobjs/base.obj")]
                archive.extractall(unpacked, wanted, filter="data")
            os.replace(Path(unpacked) / folder.name, folder)
    return folder / "makehuman" / "data"


def patch(row):
    """Faces that close a row around a slit: its corners are counted from the middle of the upper side, and lie in pairs."""
    n, half = len(row), len(row) // 2
    right = [(row[i], row[half - i], row[half - i - 1], row[i + 1]) for i in range(half // 2)]
    left = [(row[-i], row[-i - 1], row[half + i + 1 - n], row[half + i - n]) for i in range(half // 2)]
    return np.array(right + left)


def kept(common, mesh):
    """The faces of the mesh that can be seen below a hat and above a scarf, and how much of the sky each of them sees."""
    near = mesh.faces[(common[mesh.faces][:, :, 1] > NECK["ends"] - 0.02).all(1)]
    light = seen(common, near)
    rings = mesh.lid_rows
    lining = {n for side in rings for corner in rings[side][3] for n in mesh.beside[corner]} - {corner for side in rings for row in rings[side] for corner in row}
    behind = mesh.within(set(mesh.mouth), min(mesh.beside[mesh.mouth[0]] - mesh.lips_seen - set(mesh.mouth)))
    # Net by net the edges of what is seen: without one more row the light of the sky comes through the gaps.
    edge = np.zeros(len(mesh.corners), bool)
    edge[near[light > 0.004]] = True
    high = under_hat(common)
    unseen = ((high > HIDDEN["over"]) & (common[:, 2] < HIDDEN["behind"])) | (common[:, 1] > HIDDEN["top"]) | (common[:, 1] < NECK["ends"])
    is_mouth = np.isin(near, list(behind | set(mesh.mouth))).all(1) & np.isin(near, list(behind)).any(1)
    keep = (edge[near].sum(1) >= 2) & ~unseen[near].all(1) & ~np.isin(near, list(lining)).any(1) & ~is_mouth
    closed = patch(mesh.mouth)
    return np.concatenate([near[keep], closed]), np.concatenate([light[keep], np.zeros(len(closed))])


def main():
    mesh = Mesh(source())
    heads = [with_chin(seen_from_eyes(awake(mesh.mixed(somebody(*person)), person[1], mesh)), person[0]) for person in PEOPLE]
    # Nobody has the same face on both sides, but the one that all are painted on does.
    mean = np.mean(heads, 0)
    common = (mean + mean[mesh.mirror] * [-1, 1, 1]) / 2
    heads = [fitted(head, common, mesh) for head in heads]
    common = fitted(common, common, mesh)

    faces, light = kept(common, mesh)
    used = np.unique(faces)
    number = np.full(len(mesh.corners), -1)
    number[used] = np.arange(len(used))
    marks = marks_of(common, mesh, faces, light)[:, used]
    # MakeHuman counts x to the left and looks along +z: half a turn makes it x to the right and -z ahead.
    turned = lambda corners: corners[used] * [-1, 1, -1]
    write(number[faces], marks, turned(common), [turned(head) for head in heads])
    print(f"{len(used)} corners, {len(faces)} faces, {len(heads)} people: {OUT.stat().st_size / 1024:.0f} KB in {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
