import * as THREE from 'three'

/**
 * For water, drops, flakes and midges: they add to the last number of the picture how much of a place they cover. Everything solid leaves at most one
 * there, and leaves and twigs less at their edges, so what lies above one tells of the things in front. Then nothing gets the occlusion of what lies
 * behind it (post.ts), and nothing is mixed with pictures in which it was somewhere else (steadier.ts).
 */
export const SEE_THROUGH = {
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
} as const

/** `float solidIn(vec4 seen)`: the share of the solid forest at a place of the picture. */
export const GLSL_SOLID = /* glsl */ `float solidIn(vec4 seen){ return clamp(2.0 - seen.a, 0.0, 1.0); }`
