import { LIGHT, NEAR } from '../world/daylight'
import { TOWER } from '../world/site'
import { SITE_LEVEL } from '../world/terrain'
import { float } from './glsl'

/** Turns a place in the world into the axes of a building, like localOf in world/site.ts. */
const local = ({ x, z, yaw }: { readonly x: number; readonly z: number; readonly yaw: number }): string => {
  const [c, s] = [float(Math.cos(yaw)), float(Math.sin(yaw))]
  return `vec2((p.x - ${float(x)}) * ${c} + (p.z - ${float(z)}) * ${s}, (p.z - ${float(z)}) * ${c} - (p.x - ${float(x)}) * ${s})`
}
const { inner, floors } = TOWER

/**
 * daylight(p): how much of the sky's light reaches a place, the same as daylightAt in world/daylight.ts.
 * snowReaches(p): 1 where snow can lie, 0 under a floor.
 */
export const GLSL_DAYLIGHT = /* glsl */ `
float daylight(vec3 p){
  if (abs(p.x - ${float(TOWER.x)}) > ${float(NEAR)}) return 1.0;
  vec2 t = ${local(TOWER)};
  float y = p.y - ${float(SITE_LEVEL)};
  float inside = 1.0 - smoothstep(${float(inner + 0.1)}, ${float(inner + 0.5)}, max(abs(t.x), abs(t.y)));
  float hall = mix(${float(LIGHT.hall)}, ${float(LIGHT.well)}, smoothstep(1.2, 1.9, t.y));
  float above = mix(${float(LIGHT.upper)}, 1.0, smoothstep(${float(floors[1] + 1)}, ${float(floors[2] + 0.4)}, y));
  return mix(1.0, mix(hall, above, smoothstep(${float(floors[1] - 0.15)}, ${float(floors[1] + 0.25)}, y)), inside);
}
float snowReaches(vec3 p){ return smoothstep(0.55, 0.9, daylight(p)); }
`
