import * as THREE from 'three'
import { SHELTERED } from '../world/daylight'
import { GLSL_DAYLIGHT } from './daylightShader'
import { manyOf, square } from './geometry'
import { vec } from './glsl'
import { GLSL_ROOF } from './mud/roofMap'
import { SEE_THROUGH } from './seeThrough'
import { shared } from './shaderKit'

/** So many drops and flakes there are at the best quality, and the numbers that their places are drawn from. */
const MOST = { rain: 14000, snow: 26000 } as const
const SEEDS = { rain: 3, snow: 8 } as const
/** They stay in a box around the camera, metres: whatever falls out of it comes in again on the other side. */
const BOX = { x: 20, y: 11, z: 20 } as const

const VERTEX = /* glsl */ `
attribute vec4 aSeed; varying vec2 vUv; varying float vAlpha;
uniform float uTime, uWind, uPixel, uAmount;
${GLSL_DAYLIGHT}
${GLSL_ROOF}
#include <fog_pars_vertex>
void main(){
  vUv = uv;
  vec3 box = ${vec(BOX.x, BOX.y, BOX.z)};
  #ifdef RAIN
    vec3 fall = vec3(uWind * 2.2, -8.6 - aSeed.w * 1.6, uWind * 1.1);
  #else
    vec3 fall = vec3(uWind * 1.6, -0.75 - aSeed.w * 0.55, uWind * 0.8);
  #endif
  vec3 p = aSeed.xyz * box + fall * uTime;
  #ifndef RAIN
    p += vec3(sin(uTime * (0.7 + aSeed.x) + aSeed.y * 40.0), 0.0, cos(uTime * (0.6 + aSeed.z) + aSeed.x * 40.0)) * 0.28;
  #endif
  p = cameraPosition + mod(p - cameraPosition, box) - box * 0.5;
  vec3 eye = normalize(cameraPosition - p);
  float away = length(cameraPosition - p);
  vAlpha = step(fract(aSeed.w * 7.7), uAmount) * smoothstep(0.35, 1.2, away) * smoothstep(9.9, 6.0, away);
  // It stays outside where a floor is above.
  vAlpha *= step(${SHELTERED}, daylight(p)) * step(roofAt(p.xz), p.y);
  #ifdef RAIN
    vec3 along = normalize(fall), side = normalize(cross(along, eye));
    float width = max(0.0013, away * uPixel * 0.8);
    vAlpha *= clamp(0.0013 / width, 0.3, 1.0);
    p += side * position.x * width * 2.0 + along * position.y * 0.2;
  #else
    vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), eye)), u = cross(eye, r);
    float s = max(0.005 + aSeed.x * 0.0065, away * uPixel * 0.9);
    p += (r * position.x + u * position.y) * s * 2.0;
  #endif
  vec4 mvPosition = vec4(mat3(viewMatrix) * (p - cameraPosition), 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`

const FRAGMENT = /* glsl */ `
varying vec2 vUv; varying float vAlpha;
#include <common>
#include <fog_pars_fragment>
void main(){
  vec2 q = vUv * 2.0 - 1.0;
  #ifdef RAIN
    float a = (1.0 - abs(q.x)) * (1.0 - q.y * q.y) * 0.6;
    vec3 c = fogColor * 1.25 + 0.08;
  #else
    float a = 1.0 - smoothstep(0.2, 1.0, dot(q, q));
    vec3 c = vec3(0.95, 0.97, 1.0);
  #endif
  gl_FragColor = vec4(c, a * vAlpha);
  if (gl_FragColor.a < 0.01) discard;
  #include <fog_fragment>
}`

/** Four numbers for each of them, 0..1. Drawn faster than with `createRandom`: there are a hundred thousand. */
const seedsFor = (count: number, first: number): Float32Array => {
  const seeds = new Float32Array(count * 4)
  let seed = first
  for (let i = 0; i < seeds.length; i++) seeds[i] = (seed = (seed * 16807) % 2147483647) / 2147483647
  return seeds
}

const createFalling = (kind: 'rain' | 'snow', amount: number): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> => {
  const count = Math.floor(MOST[kind] * amount)
  const material = new THREE.ShaderMaterial({
    ...SEE_THROUGH, fog: true, defines: kind === 'rain' ? { RAIN: 1 } : {}, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: shared.uTime, uWind: shared.uWind, uPixel: shared.uPixel, uRoofMap: shared.uRoofMap, uRoofCorner: shared.uRoofCorner, uAmount: { value: 0 } },
  })
  const mesh = new THREE.Mesh(manyOf(square(), { aSeed: new THREE.InstancedBufferAttribute(seedsFor(count, SEEDS[kind]), 4) }, count), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 9
  return mesh
}

/** Rain and snowfall around the camera, moved entirely on the graphics card. */
export class Precipitation {
  readonly rain: ReturnType<typeof createFalling>
  readonly snow: ReturnType<typeof createFalling>

  /** `amount`: share of what there is at the best quality. */
  constructor(amount: number) {
    this.rain = createFalling('rain', amount)
    this.snow = createFalling('snow', amount)
  }

  update(rainRate: number, snowRate: number): void {
    for (const [mesh, rate] of [[this.rain, rainRate], [this.snow, snowRate]] as const) {
      mesh.visible = rate > 0.01
      mesh.material.uniforms.uAmount!.value = rate
    }
  }
}
