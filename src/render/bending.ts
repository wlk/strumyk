import * as THREE from 'three'
import { BENDS, MOST_BENDS, PARTING, SOFT, YIELDS, type Bend } from '../sim/bentTwigs'

/** Places around which twigs and plants give way, for all shaders that draw them. */
export const bendUniforms = {
  /** The middle of all these places (x, z), the square of the radius around it in which anything moves, and how many there are. */
  uBentAround: { value: new THREE.Vector4() },
  /** Middle (x, z), and from which height to which. */
  uBentAt: { value: Array.from({ length: MOST_BENDS }, () => new THREE.Vector4()) },
  /** Along which way (x, z), how much they part, and nothing. */
  uBentBy: { value: Array.from({ length: MOST_BENDS }, () => new THREE.Vector4()) },
}

/**
 * Plants on the ground lean over as a whole, from the foot: who stands nearer than `reach` to it, metres, presses it down by up to `lean`,
 * radians. That goes for feet up to `step` above it, metres, but not for somebody on a bridge or for a camera.
 */
const PLANTS = { reach: 0.62, lean: 1.15, along: 0.7, step: 0.6 } as const

const number = (value: number): string => value.toFixed(3)

/**
 * Nearly every corner in the forest is far away from everybody: one comparison has to be enough for those.
 * - `bentAside(p, trunk, flex)`: how far wood or a leaf moves. The same as in `sim/bentTwigs.ts`, where the tests are.
 * - `bentOver(p, foot)`: how far a plant leans over that stands at `foot`, all of it to the same side.
 */
export const GLSL_BENDING = /* glsl */ `
uniform vec4 uBentAround, uBentAt[${MOST_BENDS}], uBentBy[${MOST_BENDS}];
bool nobodyNear(vec3 p){ vec2 away = p.xz - uBentAround.xy; return dot(away, away) >= uBentAround.z; }
vec3 bentAside(vec3 p, vec3 trunk, float flex){
  if (nobodyNear(p) || flex <= ${number(YIELDS.from)}) return vec3(0.0);
  vec2 moved = vec2(0.0);
  float luck = sin(trunk.x * 12.9898 + trunk.z * 78.233) > 0.0 ? ${number(PARTING.luck)} : -${number(PARTING.luck)};
  for (int n = 0; n < int(uBentAround.w); n++) {
    vec4 at = uBentAt[n], by = uBentBy[n];
    vec2 away = p.xz - at.xy, toTrunk = trunk.xz - at.xy;
    float near = (1.0 - smoothstep(0.1, 1.0, length(away) / ${number(BENDS.reach)})) * smoothstep(at.z, at.z + ${number(SOFT.low)}, p.y) * (1.0 - smoothstep(at.w, at.w + ${number(SOFT.high)}, p.y));
    float side = clamp((toTrunk.y * by.x - toTrunk.x * by.y) / ${number(PARTING.clear)} + luck, -1.0, 1.0) * ${number(PARTING.beside)};
    vec2 aside = away - by.xy * dot(away, by.xy) * ${number(1 - BENDS.lengthwise)} + vec2(-by.y, by.x) * side;
    moved += near * (aside * ${number(BENDS.out)} * by.z / max(length(aside), ${number(BENDS.core)}) + by.xy * ${number(BENDS.along)});
  }
  moved *= smoothstep(${number(YIELDS.from)}, ${number(YIELDS.all)}, flex);
  return vec3(moved.x, 0.0, moved.y);
}
vec3 bentOver(vec3 p, vec3 foot){
  if (nobodyNear(foot)) return vec3(0.0);
  vec2 lean = vec2(0.0);
  for (int n = 0; n < int(uBentAround.w); n++) {
    vec2 away = (foot.xz - uBentAt[n].xy) / ${number(PLANTS.reach)};
    float far = length(away);
    // Right below the feet it is pressed down along the way that they go.
    lean += (1.0 - smoothstep(0.2, 1.0, far)) * step(uBentAt[n].z, foot.y + ${number(PLANTS.step)}) * (away / max(far, 0.25) * uBentBy[n].z + uBentBy[n].xy * ${number(PLANTS.along)});
  }
  float much = length(lean);
  if (much < 0.001) return vec3(0.0);
  float up = max(p.y - foot.y, 0.0), angle = min(much, 1.0) * ${number(PLANTS.lean)};
  vec2 over = lean / much * sin(angle) * up;
  return vec3(over.x, (cos(angle) - 1.0) * up, over.y);
}
`

/** Metres from the eyes at which wood and leaves begin to fade, and at which nothing is left. Nearer still the camera would cut them open. */
const CLOSE = { from: 0.27, gone: 0.1 } as const
/** Twigs that brush the face are a blur to the eyes and not a thing with bark: `far` is the distance from them, metres. */
export const GLSL_CLOSE = /* glsl */ `
float seenFrom(float far){ return smoothstep(${number(CLOSE.gone)}, ${number(CLOSE.from)}, far); }
`

/** Once for every picture. */
export const bendTwigs = (bends: readonly Bend[]): void => {
  const { uBentAround: { value: around }, uBentAt: { value: at }, uBentBy: { value: by } } = bendUniforms
  const count = Math.min(bends.length, MOST_BENDS)
  let [x, z, radius] = [0, 0, 0]
  for (let n = 0; n < count; n++) {
    const bend = bends[n]!
    at[n]!.set(bend.x, bend.z, bend.low, bend.high)
    by[n]!.set(bend.alongX, bend.alongZ, bend.parts, 0)
    x += bend.x / count
    z += bend.z / count
  }
  for (let n = 0; n < count; n++) radius = Math.max(radius, Math.hypot(bends[n]!.x - x, bends[n]!.z - z) + BENDS.reach)
  around.set(x, z, radius * radius, count)
}
