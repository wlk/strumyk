import type { IUniform } from 'three'
import { EYE } from '../../player/skeleton'

export const number = (value: number): string => value.toFixed(5)

/** Height of the edge of the hat above the eyes, metres. At the back it sits lower: `lean` for each metre, counted from `ahead` of the middle of the neck. */
export const HAT_EDGE = { up: 0.031, lean: 0.3, ahead: 0.1 } as const

/** What is worn on a head and shades it, for all shaders of that head, 0..1 each: the hood while it is up, the peak of a cap, and a scarf. */
export interface OnHead { readonly uHood: IUniform<number>; readonly uPeak: IUniform<number>; readonly uScarfOn: IUniform<number> }

/** What all shaders of a head share. */
export const GLSL_FACE = /* glsl */ `
/** Seen from between the eyes: to the side, up, and ahead from the middle of the neck. Metres. */
vec3 onFace(){ return vec3(abs(vRest.x), vRest.y - ${number(EYE.y)}, -vRest.z); }
/** 1 while details of this size are larger than two pixels: smaller ones would flicker. Metres. */
float near(float size){ return smoothstep(size * 0.5, size * 0.2, length(fwidth(vRest))); }
/** 1 with the hood up, with a cap, and with a scarf. */
uniform float uHood, uPeak, uScarfOn;
/** In a hood only the front of a face sees the sky, and its lower half more of it than the forehead. */
float hooded(vec3 p){ return mix(1.0, mix(0.3, 0.92, smoothstep(0.0, 0.13, p.z - 0.35 * max(p.y + 0.02, 0.0))), uHood); }
/** What is worn keeps the light away: 1 in the open, less right below the hat and its peak, above the scarf and in a hood. */
float worn(vec3 p){
  float hat = p.y - ${number(HAT_EDGE.up)} - ${number(HAT_EDGE.lean)} * (p.z - ${number(HAT_EDGE.ahead)});
  float peak = mix(1.0, mix(0.62, 1.0, smoothstep(0.02, -0.055, p.y)), uPeak * smoothstep(0.05, 0.09, p.z));
  return mix(0.35, 1.0, smoothstep(0.004, -0.016, hat)) * mix(1.0, mix(0.3, 1.0, smoothstep(-0.142, -0.112, p.y + 0.32 * (p.z + 0.018) - 0.02)), uScarfOn) * peak * hooded(p);
}
`
