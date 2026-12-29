import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { fbm2 } from '../../core/noise'
import { WORLD } from '../../world/stream'
import { FRESH, GLSL_DUG_EARTH, GLSL_PIT } from '../dugShader'
import { GLSL_GROUND } from '../groundShader'
import { GROUND_TILES } from '../groundTiles'
import { GLSL_DUG, GLSL_NOISE, patchMaterial, shared } from '../shaderKit'
import { GLSL_COVER, GLSL_SKIN, glslLayers } from '../surfaceShader'
import { NUMBERS } from './clodNumbers'

/** How far a clod is from a ball, as a share of its size, and in how many bumps along each axis. A crumb of few faces cannot have deep ones. */
const BUMPS = { deep: [0.22, 0.42, 0.7], along: 1.5 } as const
/** Each clod in the air shows another piece of the picture of its earth, up to so far away along each axis, metres. */
const PIECES = [0.8, 1.7, 2.9] as const
/** The middle of a clod on the ground is above it by a share of its height between these two. Clods get smaller toward the edge of what is drawn, from the share `fades` of the way on, and where they touch the ground they have `shade` of its light. */
const LYING = { above: [-0.15, 0.5], fades: 0.8, shade: 0.72 } as const
/** The lower side of a clod in the air gets this share of the light. */
const LOOSE_SHADE = 0.5

/** How finely a clod is drawn: crumbs of some pixels, clods on the ground, and those on the blade right in front of the eyes. */
export type Detail = 0 | 1 | 2
/** A lump of earth, about 1 in radius. */
export const clodGeometry = (detail: Detail): THREE.BufferGeometry => {
  const raw = new THREE.IcosahedronGeometry(1, detail)
  raw.deleteAttribute('normal')
  raw.deleteAttribute('uv')
  const geometry = mergeVertices(raw, 1e-5)
  const position = geometry.getAttribute('position')
  for (let n = 0; n < position.count; n++) {
    const [x, y, z] = [position.getX(n), position.getY(n), position.getZ(n)]
    const far = 1 + BUMPS.deep[detail]! * fbm2((x + y * 0.8) * BUMPS.along + 3.1, (z - y * 0.7) * BUMPS.along - 5.7, 3)
    position.setXYZ(n, x * far, y * far, z * far)
  }
  geometry.computeVertexNormals()
  return geometry
}

/** Many clods of one shape. `rows`: their numbers, `NUMBERS` for each. */
export const clodMesh = (detail: Detail, material: THREE.Material, most: number): { readonly mesh: THREE.Mesh; readonly rows: THREE.InstancedInterleavedBuffer } => {
  const shape = clodGeometry(detail)
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setIndex(shape.index)
  for (const name of ['position', 'normal']) geometry.setAttribute(name, shape.getAttribute(name))
  const rows = new THREE.InstancedInterleavedBuffer(new Float32Array(most * NUMBERS), NUMBERS, 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer
  ;['aAt', 'aTurn', 'aSize'].forEach((name, n) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(rows, 4, n * 4)))
  geometry.instanceCount = 0
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  return { mesh, rows }
}

const VERTEX_HEAD = /* glsl */ `
attribute vec4 aAt, aTurn, aSize;
varying float vHigh; // from -1 at the lowest point of a clod to 1 at the highest one
vec3 turnedBy(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`
const LUMP = /* glsl */ `
  vec3 place = aAt.xyz, lump = turnedBy(aTurn, position * aSize.xyz);
  vHigh = lump.y / max(aSize.x, max(aSize.y, aSize.z));`
const VERTEX_WORLD = 'transformedNormal = (viewMatrix * vec4(normalize(turnedBy(aTurn, normal / aSize.xyz)), 0.0)).xyz;'

/** On ground that was dug or heaped: they go up and down with it, and are not in the water. */
const LYING_VERTEX = {
  head: 'varying float vChange, vSky;',
  local: /* glsl */ `
  float change = dugAt(place.xz), sky = 1.0;
  float grown = smoothstep(aAt.w, aAt.w + 0.012, abs(change)) * (1.0 - smoothstep(${LYING.fades.toFixed(2)}, 1.0, distance(cameraPosition.xz, place.xz) / uReach));
  if (grown > 0.0) {
    place.y += dugOnNet(place.xz) + aSize.y * mix(${LYING.above.map((v) => v.toFixed(2)).join()}, fract(aTurn.x * 17.0));
    sky = skyIn(pitAt(place.xz, change));
    vec2 wuv = vec2((place.z - uWaterRect.y) / uWaterRect.w, (place.x - uWaterRect.x) / uWaterRect.z);
    vec4 water = all(lessThan(abs(wuv - 0.5), vec2(0.5))) ? smoothTexel(uWaterMap, wuv) : vec4(0.0);
    if (water.g > 0.001 && water.r > place.y) grown = 0.0;
  }
  vChange = change; vSky = sky;
  transformed = place + lump * grown;`,
} as const
/** dugOnNet(p): the same as dugAt, but between the points of the net of the ground, which is drawn with straight edges. */
const GLSL_NET = /* glsl */ `
uniform float uNet, uReach;
uniform sampler2D uWaterMap;
uniform vec4 uWaterRect;
float dugOnNet(vec2 p){
  const vec2 corner = vec2(${WORLD.farMinX.toFixed(1)}, ${(-WORLD.halfZ).toFixed(1)});
  vec2 at = (p - corner) / uNet, cell = floor(at), f = at - cell, a = corner + cell * uNet, d = a + uNet;
  float b = dugAt(vec2(a.x, d.y)), c = dugAt(vec2(d.x, a.y));
  if (f.x + f.y <= 1.0) { float here = dugAt(a); return here + (c - here) * f.x + (b - here) * f.y; }
  float there = dugAt(d);
  return there + (b - there) * (1.0 - f.x) + (c - there) * (1.0 - f.y);
}
`
/** Like the ground does it, or they would not belong together: `color`, `height` and `lean` of the earth, and `sky`, the share of light that gets there. */
const LIKE_THE_GROUND = /* glsl */ `
  color *= mix(1.0, ${(1 - FRESH.porous).toFixed(2)}, uWet);
  float cavity = mix(1.0, 0.55 + 0.6 * height, 0.75);
  sAlbedo = color * mix(1.0, cavity, 0.6);
  sRough = mix(0.88, 0.36 + 0.3 * (1.0 - height), uWet * 0.8);
  sNormal = normalize(gNormal + lean);
  sOcclusion = sky * mix(cavity, 1.0, 0.45);`

/** The same earth as around them, as if the ground bulged there. */
const LYING_FRAGMENT = {
  head: /* glsl */ `
varying float vHigh, vChange, vSky;
uniform float uWet, uHerbs;
${GLSL_NOISE}
${GLSL_GROUND}
${GLSL_DUG_EARTH}`,
  surface: /* glsl */ `
  Spot spot = Spot(vWorldPos, dFdx(vFromEye), dFdy(vFromEye), false);
  Soil earth = dugEarthAt(spot, gNormal, vChange, (fbm(vWorldPos.xz * 3.0) - 0.47) * 0.9);
  vec3 color = earth.color, lean = earth.lean; float height = earth.height;
  // They stand in their own shade where they touch the ground.
  float sky = vSky * mix(${LYING.shade.toFixed(2)}, 1.0, smoothstep(-0.4, 0.4, vHigh));
  ${LIKE_THE_GROUND}`,
} as const

const LOOSE_VERTEX = {
  head: 'varying vec3 vOn, vOnN; varying float vOchre; flat varying vec4 vTurn;',
  local: /* glsl */ `
  vOn = position * aSize.xyz + aAt.w * vec3(${PIECES.join()});
  vOnN = normal / aSize.xyz; vTurn = aTurn; vOchre = aSize.w;
  transformed = place + lump;`,
} as const
const LOOSE_FRAGMENT = {
  head: /* glsl */ `
varying float vHigh, vOchre; varying vec3 vOn, vOnN; flat varying vec4 vTurn;
uniform float uWet;
${glslLayers({ DARK: GROUND_TILES.SOIL.layer, OCHRE: GROUND_TILES.SUBSOIL.layer })}
${GLSL_SKIN}
${GLSL_COVER}
vec3 turnedBy(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`,
  surface: /* glsl */ `
  vec3 at = vOn / ${GROUND_TILES.SOIL.metres.toFixed(2)};
  Cover earth = coverAt(at, dFdx(at), dFdy(at), normalize(vOnN), vOchre > 0.5 ? OCHRE : DARK);
  vec3 color = earth.color * (vOchre > 0.5 ? vec3(${FRESH.ochre.join()}) : vec3(${FRESH.dark.join()})), lean = turnedBy(vTurn, earth.lean);
  float height = earth.height, sky = mix(${LOOSE_SHADE.toFixed(2)}, 1.0, smoothstep(-0.7, 0.3, vHigh));
  ${LIKE_THE_GROUND}`,
} as const

const create = (key: string, vertex: { readonly head: string; readonly local: string }, fragment: { readonly head: string; readonly surface: string }, uniforms: Record<string, THREE.IUniform> = {}): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), key, {
    uniforms, vertexHead: `${VERTEX_HEAD}${vertex.head}`, vertexLocal: `${LUMP}${vertex.local}`, vertexWorld: VERTEX_WORLD, fragmentHead: fragment.head, surface: fragment.surface,
  })

/** Clods on the ground. `net`: metres between the points of the ground as it is drawn, `reach`: how far away the last ones are, metres. */
export const createLyingClods = (net: number, reach: number): THREE.MeshStandardMaterial =>
  create('clods-lying', { ...LYING_VERTEX, head: `${GLSL_DUG}${GLSL_PIT}${GLSL_NET}${LYING_VERTEX.head}` }, LYING_FRAGMENT, { uNet: { value: net }, uReach: { value: reach }, uWaterMap: shared.uWaterMap, uWaterRect: shared.uWaterRect })
/** Clods on a shovel, and in the air. */
export const createLooseClods = (): THREE.MeshStandardMaterial => create('clods-loose', LOOSE_VERTEX, LOOSE_FRAGMENT)
/** The same clods, seen from the sun. */
export const createLooseClodsDepth = (): THREE.MeshDepthMaterial =>
  patchMaterial(new THREE.MeshDepthMaterial(), 'clods-loose-depth', { vertexHead: VERTEX_HEAD, vertexLocal: 'transformed = aAt.xyz + turnedBy(aTurn, position * aSize.xyz);' })
