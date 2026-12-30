import * as THREE from 'three'
import { lerp, type Vec3 } from '../core/math'
import { BODY, type Bone, type FigurePose } from '../player/skeleton'
import { float } from './glsl'

/**
 * The sun is not the only light that a body keeps away. Under clouds and in fog the light comes from the whole sky,
 * and somebody who stands there darkens the ground around their feet. The body is taken as three upright columns.
 */
export interface Column { readonly x: number; readonly z: number; readonly radius: number; readonly bottom: number; readonly top: number }

const TRUNK = { radius: 0.2, crotch: 0.08, height: 1.77 - BODY.waist } as const
const LEG = { radius: 0.085, ahead: 0.35 } as const
const COLUMNS = 3
/** Further away than this the shade is too weak to be seen, metres. */
const REACH = 3
/** Eyes notice this shade more than it measures: thick clothes, arms and backpack are not part of the columns. */
const STRENGTH = 2.5

export const columnsOf = (pose: FigurePose): readonly Column[] => {
  const at = (bone: Bone): Vec3 => pose.get(bone)!.position
  const [pelvis, chest] = [at('pelvis'), at('chest')]
  const legs = (['left', 'right'] as const).map((side) => {
    const [foot, knee] = [at(`${side}:foot`), at(`${side}:shin`)]
    return { x: lerp(foot.x, knee.x, LEG.ahead), z: lerp(foot.z, knee.z, LEG.ahead), radius: LEG.radius, bottom: foot.y - BODY.ankle, top: pelvis.y }
  })
  // The joint of the chest is at the waist.
  return [{ x: (pelvis.x + chest.x) / 2, z: (pelvis.z + chest.z) / 2, radius: TRUNK.radius, bottom: pelvis.y - TRUNK.crotch, top: chest.y + TRUNK.height }, ...legs]
}

/** Seen by every shader: place and radius of the columns, and where they begin and end. */
export const shadeUniforms = {
  uShadeAt: { value: Array.from({ length: COLUMNS }, () => new THREE.Vector3()) },
  uShadeSpan: { value: Array.from({ length: COLUMNS }, () => new THREE.Vector2()) },
}

export const castSkyShade = (pose: FigurePose): void =>
  columnsOf(pose).forEach(({ x, z, radius, bottom, top }, n) => {
    shadeUniforms.uShadeAt.value[n]!.set(x, z, radius)
    shadeUniforms.uShadeSpan.value[n]!.set(bottom, top)
  })

/** Without a player there is no shade. */
export const clearSkyShade = (): void => shadeUniforms.uShadeAt.value.forEach((column) => column.set(0, 0, 0))

/** skyShade(p): share of the sky light that reaches world position p past the body of the player. */
export const GLSL_SKY_SHADE = /* glsl */ `
uniform vec3 uShadeAt[${COLUMNS}];
uniform vec2 uShadeSpan[${COLUMNS}];
float skyShade(vec3 p){
  if (distance(p.xz, uShadeAt[0].xy) > ${float(REACH)}) return 1.0;
  float hidden = 0.0;
  for (int i = 0; i < ${COLUMNS}; i++) {
    float r = uShadeAt[i].z, d = distance(p.xz, uShadeAt[i].xy);
    if (r <= 0.0) continue;
    // Share of all directions around, times the share of the light between the lower and the upper end.
    float around = d > r ? asin(r / d) / PI : 1.0 - 0.5 * d / r;
    vec2 up = max(uShadeSpan[i] - p.y, 0.0);
    up *= up;
    vec2 share = up / (up + max(d * d, r * r));
    hidden += around * (share.y - share.x);
  }
  return 1.0 - min(hidden * ${float(STRENGTH)}, 0.8) * (1.0 - smoothstep(${float(REACH * 0.6)}, ${float(REACH)}, distance(p.xz, uShadeAt[0].xy)));
}
`
