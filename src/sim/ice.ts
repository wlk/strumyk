import { lerp, smoothstep } from '../core/math'

/**
 * How much of the water surface is frozen at one spot, 0..1. Ice starts on calm shallow water along the
 * edges and closes over pools; only fast water stays open. `ice` is how far the frost has got.
 */
export const iceCover = (ice: number, speed: number, depth: number): number => {
  const fast = lerp(0.07, 0.5, ice)
  const deep = lerp(0.03, 0.8, ice * ice)
  return smoothstep(0, 0.12, ice) * (1 - smoothstep(fast * 0.6, fast * 1.4, speed)) * (1 - smoothstep(deep * 0.6, deep * 1.8, depth))
}

/** The same for the water shader. */
export const ICE_GLSL = /* glsl */ `
float iceCover(float ice, float speed, float depth) {
  float fast = mix(0.07, 0.5, ice);
  float deep = mix(0.03, 0.8, ice * ice);
  return smoothstep(0.0, 0.12, ice) * (1.0 - smoothstep(fast * 0.6, fast * 1.4, speed)) * (1.0 - smoothstep(deep * 0.6, deep * 1.8, depth));
}`
