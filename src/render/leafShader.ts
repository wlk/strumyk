import { LEAF_ATLAS } from '../config/leafAtlas'
import { float, vec } from './glsl'

const { columns, rows } = LEAF_ATLAS

/**
 * What all loose leaves have in common, wherever they are. leafUv: the part of the picture that shows this kind of leaf,
 * a little inside of its cell because of smaller mipmaps.
 * leafBend and leafNormal: a leaf is no flat sheet; `p` is a place on it, `ripple` 0..1 is different for each one.
 * turnedBy: rotation by a quaternion.
 */
export const GLSL_LEAF = /* glsl */ `
vec2 leafUv(float kind, vec2 at){
  return (vec2(mod(kind, ${float(columns)}), floor(kind / ${float(columns)})) + at * 0.96 + 0.02) / vec2(${float(columns)}, ${float(rows)});
}
float leafBend(vec2 p, float curl, float ripple){ return curl * (p.x * p.x * 1.6 + p.y * p.y * 0.55) + 0.05 * sin(p.y * 5.0 + ripple * 6.0); }
vec3 leafNormal(vec2 p, float curl, float ripple){ return normalize(vec3(-3.2 * curl * p.x, 1.0, -1.1 * curl * p.y - 0.25 * cos(p.y * 5.0 + ripple * 6.0))); }
vec3 turnedBy(vec4 turn, vec3 v){ return v + 2.0 * cross(turn.xyz, cross(turn.xyz, v) + turn.w * v); }
`

/**
 * The forest floor as a whole. LOOSE_TONE: mean colour of a loose leaf, linear, measured in pictures of them. Where they are too far away to be
 * drawn the ground takes it on: otherwise a circle of another colour goes along with the player.
 * patchy(p): darker and paler stretches, in the leaves and in the picture below them. Needs GLSL_NOISE.
 */
export const GLSL_FLOOR = /* glsl */ `
const vec3 LOOSE_TONE = ${vec(0.168, 0.081, 0.039)};
float patchy(vec2 p){ return 0.78 + 0.46 * fbm(p * 0.35); }
`
