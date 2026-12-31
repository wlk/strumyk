import { CLAY_AT } from '../world/clay'
import { float } from './glsl'
import { GROUND_TILES } from './groundTiles'
import { layerIndex } from './surfaces'
import { GLSL_SKIN } from './surfaceShader'

type Tile = keyof typeof GROUND_TILES
/** `SOIL` in the shader: the layer, and the metres of ground that it covers. */
const TILES = Object.entries(GROUND_TILES).map(([name, { layer, metres }]) => `#define ${name} vec2(${layerIndex(layer)}.0, ${float(metres)})\n`).join('')
/** Kinds of litter in the order of litterKinds.ts, each up to this value. */
const LITTERS: readonly (readonly [tile: Tile, until: number])[] = [['LITTER_HORNBEAM', 0.17], ['LITTER_MIXED', 0.5], ['LITTER_ORANGE', 0.83], ['LITTER_PALE', Infinity]]
const CHOICE = LITTERS.map(([tile, until]) => (until === Infinity ? tile : `kind < ${until} ? ${tile} : `)).join('')

/**
 * Pictures on slopes and walls are laid from eight sides, this steeply, radians: from an upright wall to a slope of 37 degrees none is
 * drawn out by more than a sixth.
 */
const LAID = Math.PI / 3
/**
 * Stains on a wall of earth, metres from one to the next: level, and up and down. In each are smaller ones. And over which stretches of
 * the forest there is more loam or more clay.
 */
const STAINS = { broad: [1.8, 1.1], small: [0.42, 0.31], stretch: 23 } as const
/** The picture has the colour of the clay. These are shares of its red, green and blue: loam, what is rusty, and what black earth above has stained. */
const COLORS = { loam: [0.55, 0.485, 0.49], rust: [0.86, 0.62, 0.42], seeped: [0.55, 0.5, 0.48] } as const
const list = (values: readonly number[]): string => values.map(float).join()
/** Where clay comes to light for sure: the noise that chooses it everywhere else has its highest value up to half of the way out, and stains of loam are left. */
const SURE = CLAY_AT.map(({ x, z, reach }) => `  sandy = max(sandy, 1.0 - smoothstep(${float(reach / 2)}, ${float(reach)}, distance(p, vec2(${float(x)}, ${float(z)}))));\n`).join('')

/**
 * What lies on the ground, before snow, water and boots change it. `Soil` is one surface at a point: colour, height 0..1,
 * and how its relief leans the normal, in the axes of the world.
 *
 * The shader decides for one picture and seldom reads two of them. Every choice has a ragged edge as fine as a leaf, so that a
 * border looks like leaves that lie on each other, and where two pictures meet, whatever sticks out further wins.
 */
export const GLSL_GROUND = /* glsl */ `
${GLSL_SKIN}
${TILES}
struct Soil { vec3 color; float height; vec3 lean; };
// Where the pixel is, how the place changes to its neighbours, and whether it is so far away that no relief can be seen.
struct Spot { vec3 at, dx, dy; bool isFar; };

Skin groundSkin(Spot s, vec2 uv, vec2 dx, vec2 dy, float layer){
  if (!s.isFar) return skinAt(uv, dx, dy, layer);
  vec4 seen = textureGrad(uAlbedo, vec3(uv, layer), dx, dy);
  return Skin(seen.rgb, seen.a, vec2(0.0));
}
/** Seen from above. */
Soil fromAbove(Spot s, vec2 tile){
  Skin k = groundSkin(s, s.at.xz / tile.y, s.dx.xz / tile.y, s.dy.xz / tile.y, tile.x);
  return Soil(k.color, k.height, vec3(k.lean.x, 0.0, k.lean.y));
}
/** On a wall that runs along x, or along z if it is turned. The photos stand upright on it. */
Soil fromBeside(Spot s, bool turned, vec2 tile){
  vec2 uv = turned ? s.at.zy : s.at.xy, dx = turned ? s.dx.zy : s.dx.xy, dy = turned ? s.dy.zy : s.dy.xy;
  vec2 flip = vec2(1.0, -1.0) / tile.y;
  Skin k = groundSkin(s, uv * flip, dx * flip, dy * flip, tile.x);
  return Soil(k.color, k.height, turned ? vec3(0.0, -k.lean.y, k.lean.x) : vec3(k.lean.x, -k.lean.y, 0.0));
}
Soil mixSoils(Soil a, Soil b, float t){ return Soil(mix(a.color, b.color, t), mix(a.height, b.height, t), mix(a.lean, b.lean, t)); }
/** How much of b covers a. */
float covering(float share, Soil a, Soil b){ return smoothstep(0.36, 0.64, share + (b.height - a.height) * 0.32 * (1.0 - abs(share * 2.0 - 1.0))); }

// Where old leaves begin they are hardly darker than the others, or a slope would have stripes.
const vec2 FRESHER = vec2(1.5, 1.0);
vec2 litterTile(float kind, float rotten){ return rotten > 0.5 ? LITTER_DARK : ${CHOICE}; }
/**
 * Fallen leaves. Two shifted copies take turns by a slow noise, so that the picture does not repeat visibly. Both are only
 * read near the border between them. "hidden" is how much of them loose leaves hide that are too far away to be drawn: so far the picture keeps
 * its pattern, and has the colour of these, "loose". Its own mean is what its smallest copy shows. "below" is the light on what lies between them.
 */
Soil litterAt(Spot s, float kind, float rotten, float hidden, vec3 loose, vec3 below){
  vec2 tile = litterTile(kind, rotten), uv = s.at.xz / tile.y, dx = s.dx.xz / tile.y, dy = s.dy.xz / tile.y;
  float n = vnoise(uv * 0.72) * 7.0, i = floor(n), f = n - i;
  bool isBorder = f > 0.32 && f < 0.68;
  Skin k = groundSkin(s, uv + sin(vec2(3.0, 7.0) * (isBorder ? i : i + step(0.5, f))) * 3.7, dx, dy, tile.x);
  if (isBorder) {
    Skin next = groundSkin(s, uv + sin(vec2(3.0, 7.0) * (i + 1.0)) * 3.7, dx, dy, tile.x);
    k = mixSkins(k, next, smoothstep(0.42, 0.58, f + 0.3 * (next.height - k.height)));
  }
  vec3 tone = below * (rotten > 0.5 ? mix(FRESHER.x, FRESHER.y, smoothstep(0.5, 0.85, rotten)) : 1.0);
  if (hidden > 0.0) tone = mix(tone, loose / textureLod(uAlbedo, vec3(0.5, 0.5, tile.x), 99.0).rgb, hidden);
  return Soil(k.color * tone, k.height, vec3(k.lean.x, 0.0, k.lean.y));
}

/** Smooth noise in space, 0..1. On a wall, what depends on x and z alone would stand upright, and what depends on x + z would not change at all along some of them. */
float solidNoise(vec3 q){
  float i = floor(q.y), f = q.y - i;
  return mix(vnoise(q.xz + i * 17.3), vnoise(q.xz + (i + 1.0) * 17.3), f * f * (3.0 - 2.0 * f));
}

/** On a slope that falls toward the "eighth" of a full turn. Each "copy" of the picture is shifted, so that it does not repeat visibly. */
Soil fromEighth(Spot s, float eighth, float copy, vec2 tile){
  float turn = eighth * ${float(Math.PI / 4)};
  vec2 way = vec2(cos(turn), sin(turn));
  vec3 along = vec3(-way.y, 0.0, way.x), down = vec3(way.x * ${float(Math.cos(LAID))}, ${float(-Math.sin(LAID))}, way.y * ${float(Math.cos(LAID))});
  vec2 uv = vec2(dot(s.at, along), dot(s.at, down)) / tile.y + sin(vec2(3.0, 7.0) * (copy + eighth * 11.0)) * 3.7;
  Skin k = groundSkin(s, uv, vec2(dot(s.dx, along), dot(s.dx, down)) / tile.y, vec2(dot(s.dy, along), dot(s.dy, down)) / tile.y, tile.x);
  return Soil(k.color, k.height, along * k.lean.x + down * k.lean.y);
}
/** On a slope or a wall that looks toward "look". Where that turns, and where "patches" (0..1) change, a second picture takes over. */
Soil onWall(Spot s, vec3 look, float patches, vec2 tile){
  float turn = atan(look.z, look.x) * ${float(4 / Math.PI)} + 8.0, eighth = floor(turn), n = patches * 6.0, copy = floor(n);
  vec2 share = clamp((vec2(turn - eighth, n - copy) - 0.34) / 0.32, 0.0, 1.0), nearest = step(0.5, share);
  if (share.x > 0.0 && share.x < 1.0) {
    Soil a = fromEighth(s, mod(eighth, 8.0), copy + nearest.y, tile), b = fromEighth(s, mod(eighth + 1.0, 8.0), copy + nearest.y, tile);
    return mixSoils(a, b, covering(share.x, a, b));
  }
  eighth = mod(eighth + nearest.x, 8.0);
  bool isBorder = share.y > 0.0 && share.y < 1.0;
  Soil here = fromEighth(s, eighth, isBorder ? copy : copy + nearest.y, tile);
  if (!isBorder) return here;
  Soil next = fromEighth(s, eighth, copy + 1.0, tile);
  return mixSoils(here, next, covering(share.y, here, next));
}

/** Whether the earth is loam or clay, 0..1. */
float sandyAt(vec2 p){
  float sandy = vnoise(p / ${float(STAINS.stretch)} + 3.0);
${SURE}  return sandy;
}

/**
 * A cut through the ground. Below the edge the earth is black and full of roots, as in the bank of location 9, and stains what is below
 * it. Then comes one and the same rough wall, grey-brown loam as at location 1 or pale clay as at location 9, each with stains of the
 * other and rusty where they meet, and dark and damp at the foot. "place" is 1 at the upper edge, 0 at the foot.
 */
Soil cutAt(Spot s, vec3 look, float place){
  float broad = solidNoise(s.at / vec3(${list([STAINS.broad[0], STAINS.broad[1], STAINS.broad[0]])})), small = solidNoise(s.at / vec3(${list([STAINS.small[0], STAINS.small[1], STAINS.small[0]])}) + 7.0);
  Soil cut = onWall(s, look, broad, CLAY);
  float clay = smoothstep(0.45, 0.6, sandyAt(s.at.xz) * 0.5 + broad * 0.5 + (small - 0.5) * 0.3 + (cut.height - 0.5) * 0.12);
  cut.color *= mix(mix(vec3(${list(COLORS.loam)}), vec3(1.0), clay), vec3(${list(COLORS.rust)}), clay * (1.0 - clay) * 4.0 * small) * (0.8 + 0.25 * small + 0.15 * broad);
  place += (broad - 0.5) * 0.3 + (small - 0.5) * 0.35;
  cut.color *= mix(vec3(1.0), vec3(${list(COLORS.seeped)}), smoothstep(0.5, 0.7, place));
  float dark = smoothstep(0.6, 0.8, place);
  if (dark > 0.01) {
    Soil humus = onWall(s, look, broad, HUMUS);
    // From afar, its roots are a pattern as even as that of a carpet.
    humus.color *= 0.65 + 0.7 * small;
    cut = mixSoils(cut, humus, covering(dark, cut, humus));
  }
  cut.color *= mix(0.6, 1.0, smoothstep(0.06, 0.36, place));
  return cut;
}

/** Bare earth on level ground. "deep" is mud into which boots sink. */
Soil earthAt(Spot s, float mud, float deep, float trodden, float ragged){
  if (deep + ragged * 0.5 > 0.4) return fromAbove(s, MIRE);
  return fromAbove(s, trodden + ragged * 0.35 > 0.4 ? TRODDEN : mud + ragged * 0.4 > 0.5 ? MUD : SOIL);
}

/** The bed: clean sand, sand with rotting leaves, and silt where the water hardly moves. */
Soil bedAt(Spot s, float silt){
  return fromAbove(s, silt > 0.8 ? MUD : silt > 0.4 ? SAND_LEAVES : SAND);
}

/**
 * Low moss and thick cushions take turns. In the meadow it is grass, with moss where that is thin: green in summer, bleached in
 * winter, and over a few metres now a little more of the one, now of the other.
 */
Soil greenAt(Spot s, float turf, float ragged){
  if (turf + ragged * 0.6 > 0.5) {
    Soil grass = fromAbove(s, TURF);
    float lush = clamp(uHerbs + (vnoise(s.at.xz * 0.42 + 13.0) - 0.5) * 0.8, 0.0, 1.0);
    grass.color *= mix(vec3(1.36, 1.0, 1.4), vec3(0.95, 1.04, 0.85), lush) * (0.8 + 0.4 * vnoise(s.at.xz * 0.27 + 40.0));
    return grass;
  }
  return fromAbove(s, vnoise(s.at.xz * 0.8 + 31.0) + ragged * 0.25 > 0.5 ? CUSHION : MOSS);
}
`
