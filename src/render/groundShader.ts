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

/**
 * A cut through the ground, as in the undercut bank of location 9: black earth full of roots below the edge, then grey earth with
 * layers of ochre sand in it, damp and dark at the foot. "place" is 1 at the upper edge, 0 at the foot.
 */
Soil cutAt(Spot s, vec3 normal, float place){
  // Along the wall and up. The same for both directions, or the layers would break off where the wall turns.
  vec2 on = vec2(s.at.x + s.at.z, s.at.y), dx = vec2(s.dx.x + s.dx.z, s.dx.y), dy = vec2(s.dy.x + s.dy.z, s.dy.y);
  float along = on.x;
  // What depends on the place on the ground alone would stand upright on the wall.
  float ragged = (fbm(on * 3.0, dx * 3.0, dy * 3.0) - 0.47) * 0.9;
  bool turned = abs(normal.x) + ragged * 0.25 > abs(normal.z);
  // The layers lie nearly level, rise and sink along the bank, and thin out.
  float level = s.at.y * 2.7 + fbm(vec2(along * 0.4, 7.0), vec2(dx.x * 0.4, 0.0), vec2(dy.x * 0.4, 0.0)) * 1.7 + ragged * 0.22;
  float sandy = smoothstep(0.4, 0.62, vnoise(vec2(level, 3.5)) + (vnoise(vec2(along * 0.31, 40.0)) - 0.5) * 0.4);
  place += (vnoise(vec2(along * 1.3, s.at.y * 1.9 + 5.0)) - 0.5) * 0.2 + ragged * 0.22;
  float dark = smoothstep(0.56, 0.8, place);
  Soil cut = fromBeside(s, turned, sandy > 0.5 ? CLAY : SOIL);
  if (dark > 0.01) {
    Soil humus = fromBeside(s, turned, HUMUS);
    cut = mixSoils(cut, humus, covering(dark, cut, humus));
  } else if (sandy > 0.02 && sandy < 0.98) {
    Soil next = fromBeside(s, turned, sandy > 0.5 ? SOIL : CLAY);
    cut = mixSoils(cut, next, sandy > 0.5 ? 1.0 - covering(sandy, next, cut) : covering(sandy, cut, next));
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
