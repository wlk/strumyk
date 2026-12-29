/**
 * What comes to light where somebody digs is dark earth, below it the yellow one with its small stones, and here and there roots that
 * hang out under the edge. Fresh earth is damp: so much darker than the same earth in the pictures, which has lain in the wind, for each colour. At the
 * depths between `damp`, metres, up to `soaked` more of the light is taken away, and by rain up to `porous`.
 */
export const FRESH = { dark: [0.7, 0.6, 0.5], ochre: [0.72, 0.64, 0.58], damp: [0.1, 0.6], soaked: 0.2, porous: 0.45 } as const
/**
 * The black earth is about `top` deep, metres, and `uneven` more or less from place to place. Roots show on walls between the two
 * depths in `roots`.
 */
const LAYERS = { top: 0.15, uneven: 0.09, roots: [0.015, 0.04, 0.1, 0.17] } as const
/**
 * Slopes are measured over `near`, and how deep a place lies over `around`, metres. What lies between the two distances in `shade`
 * below its surroundings, metres, sees less of the sky, down to `least`.
 */
const LOOK = { near: 0.1, around: 0.26, shade: [0, 0.3], least: 0.52 } as const
/**
 * Loose soil lies at about 45 degrees, where a picture from above is as much too long as one from the side. So there is a third one between
 * them, for ground whose normal points up by less than `level` and more than `wall`.
 */
const SLOPES = { level: [0.88, 0.94], wall: [0.36, 0.44] } as const
/**
 * Where so much has changed that earth covers the leaves, metres. The edge moves by what crumbs and the ragged ground add to that, but not
 * where less than `least` has changed.
 */
const EDGE = { covers: [0.01, 0.028], crumbs: 0.06, ragged: 0.012, least: 0.007 } as const
const float = (value: number): string => value.toFixed(3)
const list = (values: readonly number[]): string => values.map(float).join()

/** After `GLSL_DUG`. */
export const GLSL_PIT = /* glsl */ `
/** The dug ground around a place: how it leans there, and how far the place lies below what is around it, metres. */
struct Pit { vec2 slope; float below; };
Pit pitAt(vec2 p, float change){
  const vec2 n = vec2(${float(LOOK.near)}, 0.0), a = vec2(${float(LOOK.around)}, 0.0);
  vec2 slope = vec2(dugAt(p + n.xy) - dugAt(p - n.xy), dugAt(p + n.yx) - dugAt(p - n.yx)) / (2.0 * n.x);
  return Pit(slope, (dugAt(p + a.xy) + dugAt(p - a.xy) + dugAt(p + a.yx) + dugAt(p - a.yx)) * 0.25 - change);
}
float skyIn(Pit pit){ return mix(1.0, ${float(LOOK.least)}, smoothstep(${list(LOOK.shade)}, pit.below)); }
`

/** After `GLSL_GROUND` and `GLSL_PIT`. */
export const GLSL_DUG_EARTH = /* glsl */ `
/** The normal of ground that leaned like "normal" before somebody changed it, as far as the points of the net know of that change. */
vec3 leaning(vec3 normal, vec2 known, vec2 slope){ return normalize(vec3(normal.xz / max(normal.y, 0.2) + known - slope, 1.0).xzy); }

/** How much of the ground is fresh earth. Crumbs of it lie on the leaves around, and leaves hang over the edge. */
float dugShare(vec2 p, float change, float ragged){
  float moved = abs(change), rough = (fbm(p * 11.0) - 0.47) * ${float(EDGE.crumbs)} + ragged * ${float(EDGE.ragged)};
  return smoothstep(${list(EDGE.covers)}, moved + rough * min(1.0, moved / ${float(EDGE.least)}));
}

/** On ground that falls by 45 degrees toward "way" (1 or -1) of x, or of z if it is not turned. */
Soil fromAslant(Spot s, bool turned, float way, vec2 tile){
  vec3 along = turned ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), down = (turned ? vec3(way, -1.0, 0.0) : vec3(0.0, -1.0, way)) * 0.7071;
  Skin k = groundSkin(s, vec2(dot(s.at, along), dot(s.at, down)) / tile.y, vec2(dot(s.dx, along), dot(s.dx, down)) / tile.y, vec2(dot(s.dy, along), dot(s.dy, down)) / tile.y, tile.x);
  return Soil(k.color, k.height, along * k.lean.x + down * k.lean.y);
}

/** The picture that is stretched least where the ground leans like that. */
Soil onSlope(Spot s, vec3 normal, float ragged, vec2 tile){
  float up = normal.y + ragged * 0.06, level = smoothstep(${list(SLOPES.level)}, up), wall = 1.0 - smoothstep(${list(SLOPES.wall)}, up);
  if (level > 0.99) return fromAbove(s, tile);
  bool turned = abs(normal.x) + ragged * 0.25 > abs(normal.z);
  if (wall > 0.99) return fromBeside(s, turned, tile);
  Soil slope = fromAslant(s, turned, sign(turned ? normal.x : normal.z), tile);
  if (max(level, wall) < 0.01) return slope;
  Soil other;
  if (level > 0.0) other = fromAbove(s, tile); else other = fromBeside(s, turned, tile);
  return mixSoils(slope, other, covering(max(level, wall), slope, other));
}

/** Dug or heaped earth. "change" is how far the ground is above what it was, metres. */
Soil dugEarthAt(Spot s, vec3 normal, float change, float ragged){
  vec2 p = s.at.xz;
  // Lumps as large as a fist, and crumbs.
  float lumps = vnoise(p * 8.0), crumbs = vnoise(p * 23.0 + 5.0);
  float mixed = (lumps - 0.5) * 0.7 + (crumbs - 0.5) * 0.3;
  float ochre = change < 0.0
    ? smoothstep(-0.05, 0.05, -change - ${float(LAYERS.top)} + (vnoise(p * 1.7) - 0.5) * ${float(LAYERS.uneven)} + mixed * 0.13)
    : smoothstep(-0.16, 0.16, mixed - 0.13);
  Soil earth = Soil(vec3(0.0), 0.5, vec3(0.0));
  if (ochre < 0.99) { earth = onSlope(s, normal, ragged, SOIL); earth.color *= vec3(${list(FRESH.dark)}); }
  if (ochre > 0.01) {
    Soil below = onSlope(s, normal, ragged, SUBSOIL);
    below.color *= vec3(${list(FRESH.ochre)});
    earth = mixSoils(earth, below, covering(ochre, earth, below));
  }
  float depth = -change + ragged * 0.03;
  float roots = (1.0 - smoothstep(0.76, 0.9, normal.y)) * smoothstep(${list(LAYERS.roots.slice(0, 2))}, depth) * (1.0 - smoothstep(${list(LAYERS.roots.slice(2))}, depth));
  roots *= smoothstep(0.42, 0.66, vnoise(vec2((p.x + p.y) * 5.0, (p.x - p.y) * 5.0)) + mixed * 0.3);
  if (roots > 0.01) {
    Soil humus = onSlope(s, normal, ragged, HUMUS);
    humus.color *= vec3(${list(FRESH.dark)});
    earth = mixSoils(earth, humus, covering(roots, earth, humus));
  }
  earth.color *= 1.0 - ${float(FRESH.soaked)} * smoothstep(${list(FRESH.damp)}, depth);
  return earth;
}
`
