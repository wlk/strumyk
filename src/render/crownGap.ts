import * as THREE from 'three'
import { smoothstep, type Vec3 } from '../core/math'
import { float } from './glsl'
import type { Above } from './parts/studio'

/**
 * A camera above the crowns would see nothing but leaves in summer. Those between it and what it looks at make way, one by one, as if somebody
 * had parted the twigs: in a cone from the eye to the place below. It is so wide at the camera, metres, and covers this share of the picture there.
 */
const CONE = { eye: 2.4, share: 0.86 } as const
/** From the edge of the cone to where all of them are gone: shares of its width. */
const EDGE = 0.45
/** Just above the ground they stay: there they are bushes that belong to the place. As shares of the way from the eye. */
const STAY = { from: 0.8, all: 0.96 } as const
/** The gap opens while the camera rises: shares of its way. */
const OPENS = { from: 0.12, to: 0.6 } as const

/** Where the eye is, what it looks at, how wide the cone is there, metres, and how far it is open, 0..1. */
export const gapUniforms = {
  uGapEye: { value: new THREE.Vector3() },
  uGapMiddle: { value: new THREE.Vector4(0, 0, 0, 1) },
  uGapOpen: { value: 0 },
}

/** inTheWay(p): 0..1, how much a leaf at a place in the world hides what the camera shows. */
export const GLSL_CROWN_GAP = /* glsl */ `
uniform vec3 uGapEye; uniform vec4 uGapMiddle; uniform float uGapOpen;
float inTheWay(vec3 p){
  if (uGapOpen <= 0.0) return 0.0;
  vec3 way = uGapMiddle.xyz - uGapEye, from = p - uGapEye;
  float along = dot(from, way) / max(dot(way, way), 0.01);
  float wide = mix(${float(CONE.eye)}, uGapMiddle.w, clamp(along, 0.0, 1.0));
  float aside = length(from - way * clamp(along, 0.0, 1.0));
  return uGapOpen * (1.0 - smoothstep(wide * ${float(1 - EDGE)}, wide, aside)) * (1.0 - smoothstep(${float(STAY.from)}, ${float(STAY.all)}, along));
}
`

/** Once for every picture. Without `above` there is no gap. */
export const openCrowns = (eye: Vec3, above?: Above): void => {
  gapUniforms.uGapOpen.value = above ? smoothstep(OPENS.from, OPENS.to, above.share) : 0
  if (!above) return
  const { middle: { x, y, z }, reach } = above
  gapUniforms.uGapEye.value.set(eye.x, eye.y, eye.z)
  gapUniforms.uGapMiddle.value.set(x, y, z, reach * CONE.share)
}
