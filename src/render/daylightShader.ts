import { LIGHT, NEAR } from '../world/daylight'
import { TOWER } from '../world/site'
import { SITE_LEVEL } from '../world/terrain'

const f = (value: number): string => (Number.isInteger(value) ? `${value}.0` : String(value))
/** Turns a place in the world into the axes of a building, like localOf in world/site.ts. */
const local = ({ x, z, yaw }: { readonly x: number; readonly z: number; readonly yaw: number }): string => {
  const [c, s] = [f(Math.cos(yaw)), f(Math.sin(yaw))]
  return `vec2((p.x - ${f(x)}) * ${c} + (p.z - ${f(z)}) * ${s}, (p.z - ${f(z)}) * ${c} - (p.x - ${f(x)}) * ${s})`
}
const { inner, floors } = TOWER

/**
 * daylight(p): how much of the sky's light reaches a place, the same as daylightAt in world/daylight.ts.
 * snowReaches(p): 1 where snow can lie, 0 under a floor.
 */
export const GLSL_DAYLIGHT = /* glsl */ `
float daylight(vec3 p){
  if (abs(p.x - ${f(TOWER.x)}) > ${f(NEAR)}) return 1.0;
  vec2 t = ${local(TOWER)};
  float y = p.y - ${f(SITE_LEVEL)};
  float inside = 1.0 - smoothstep(${f(inner + 0.1)}, ${f(inner + 0.5)}, max(abs(t.x), abs(t.y)));
  float hall = mix(${f(LIGHT.hall)}, ${f(LIGHT.well)}, smoothstep(1.2, 1.9, t.y));
  float above = mix(${f(LIGHT.upper)}, 1.0, smoothstep(${f(floors[1] + 1)}, ${f(floors[2] + 0.4)}, y));
  return mix(1.0, mix(hall, above, smoothstep(${f(floors[1] - 0.15)}, ${f(floors[1] + 0.25)}, y)), inside);
}
float snowReaches(vec3 p){ return smoothstep(0.55, 0.9, daylight(p)); }
`
