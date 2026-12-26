import * as THREE from 'three'
import type { Stone, StoneKind } from '../world/ruins'
import { GLSL_NOISE, patchMaterial } from './shaderKit'
import { layerIndex } from './textures'

const KIND: Readonly<Record<StoneKind, number>> = { stone: 0, brick: 1, slab: 2, mortar: 3 }
/** Width of the bevelled edges, as a share of the half size. */
const BEVEL = 0.13

const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const

/** A cube with bevelled edges, 44 triangles. Every corner knows its number, so that it can be knocked off. */
const stoneGeometry = (): THREE.BufferGeometry => {
  const position: number[] = []
  const normal: number[] = []
  const index: number[] = []
  const numbers = new Map<string, number>()
  const vertex = (corner: readonly number[], axis: number): number => {
    const key = `${corner.join()}:${axis}`
    const known = numbers.get(key)
    if (known !== undefined) return known
    const n = position.length / 3
    position.push(...corner.map((v, i) => (i === axis ? v : v * (1 - BEVEL))))
    normal.push(...corner.map((v, i) => (i === axis ? v : 0)))
    numbers.set(key, n)
    return n
  }
  /** Winding that shows the outside. */
  const face = (a: number, b: number, c: number): void => {
    const at = (n: number): THREE.Vector3 => new THREE.Vector3(position[n * 3], position[n * 3 + 1], position[n * 3 + 2])
    const [p, q, r] = [at(a), at(b), at(c)]
    const out = q.clone().sub(p).cross(r.clone().sub(p)).dot(p.add(q).add(r)) > 0
    index.push(...(out ? [a, b, c] : [a, c, b]))
  }
  const quad = (a: number, b: number, c: number, d: number): void => { face(a, b, c); face(a, c, d) }
  for (const direction of AXES) {
    const axis = direction.findIndex((v) => v !== 0)
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
    const corner = (su: number, sv: number): number[] => [0, 1, 2].map((i) => (i === axis ? direction[axis]! : i === u ? su : i === v ? sv : 0))
    quad(vertex(corner(-1, -1), axis), vertex(corner(1, -1), axis), vertex(corner(1, 1), axis), vertex(corner(-1, 1), axis))
  }
  // Edges run along one axis, between two faces.
  for (const along of [0, 1, 2]) for (const su of [-1, 1]) for (const sv of [-1, 1]) {
    const [u, v] = [(along + 1) % 3, (along + 2) % 3]
    const corner = (s: number): number[] => [0, 1, 2].map((i) => (i === along ? s : i === u ? su : sv))
    quad(vertex(corner(-1), u), vertex(corner(1), u), vertex(corner(1), v), vertex(corner(-1), v))
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) face(vertex([x, y, z], 0), vertex([x, y, z], 1), vertex([x, y, z], 2))
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  geometry.setIndex(index)
  return geometry
}

/** Moves the corners of a stone about, each in its own way. Mortar and bricks stay straight. */
const VERTEX_HEAD = /* glsl */ `
attribute vec4 aStone; varying vec4 vStone; varying vec3 vStonePos, vStoneN;
float cornerHash(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
`
const VERTEX_LOCAL = /* glsl */ `
  vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  float loose = aStone.x < 0.5 ? 0.034 : aStone.x < 1.5 ? 0.004 : aStone.x < 2.5 ? 0.012 : 0.0;
  vec3 corner = sign(position) * vec3(17.0, 31.0, 47.0) + aStone.y * 391.0;
  vec3 shift = vec3(cornerHash(corner), cornerHash(corner + 5.3), cornerHash(corner + 9.1)) * 2.0 - 1.0;
  // Only inward along the wall, so that neighbours do not run into each other.
  shift.xy = -sign(position.xy) * abs(shift.xy);
  transformed += shift * loose / size;
  vStone = aStone; vStonePos = transformed * size; vStoneN = normal;
`

const SURFACE = /* glsl */ `
  float kind = vStone.x, seed = vStone.y;
  // Every stone has its own piece of the texture; mortar runs through the whole wall.
  bool mortar = kind > 2.5;
  vec3 w = pow(abs(mortar ? gNormal : normalize(vStoneN)), vec3(4.0)); w /= w.x + w.y + w.z;
  vec3 q = mortar ? vWorldPos * 1.3 : vStonePos * (kind > 0.5 && kind < 1.5 ? 2.6 : 1.25) + vec3(seed * 13.7, seed * 7.1, seed * 21.3);
  float layer = mortar ? SAND : ROCK;
  vec3 color = texture(uAlbedo, vec3(q.zy, layer)).rgb * w.x + texture(uAlbedo, vec3(q.xz, layer)).rgb * w.y + texture(uAlbedo, vec3(q.xy, layer)).rgb * w.z;
  vec3 relief = texture(uRelief, vec3(q.zy, layer)).rgb * w.x + texture(uRelief, vec3(q.xz, layer)).rgb * w.y + texture(uRelief, vec3(q.xy, layer)).rgb * w.z;
  float tone = dot(color, vec3(0.3, 0.55, 0.15));
  if (mortar) color = mix(color, vec3(tone), 0.6) * vec3(0.84, 0.78, 0.69);
  else if (kind > 0.5 && kind < 1.5) color = mix(vec3(0.33, 0.125, 0.075), vec3(0.45, 0.22, 0.13), fract(seed * 7.3)) * (0.6 + tone * 1.5) * (0.75 + 0.5 * fract(seed * 23.0));
  else {
    // Fieldstones: grey and brown ones, and here and there reddish granite.
    // Steps and slabs come from one quarry.
    float own = kind > 1.5 ? 0.35 : 1.0;
    float pick = fract(seed * 31.7) * (kind > 1.5 ? 0.7 : 1.0);
    vec3 tint = pick < 0.45 ? vec3(1.02, 0.99, 0.93) : pick < 0.72 ? vec3(1.12, 0.97, 0.78) : pick < 0.88 ? vec3(0.84, 0.9, 0.94) : vec3(1.24, 0.9, 0.78);
    // The photo has strong dark veins: soften them.
    color = mix(mix(color, vec3(tone), 0.35), vec3(0.2, 0.195, 0.185), 0.45) * tint * 1.15 * (0.98 + 0.6 * own * (fract(seed * 17.3) - 0.5)) * (kind > 1.5 ? 1.12 : 1.0);
  }
  float open = daylight(vWorldPos);
  float broad = fbm(vWorldPos.xz * 0.9 + vWorldPos.y * 0.7);
  // Rain runs down the walls and leaves dark streaks.
  float streak = smoothstep(0.45, 0.75, vnoise(vec2((vWorldPos.x + vWorldPos.z) * 3.1, vWorldPos.y * 0.35))) * (1.0 - abs(gNormal.y));
  color *= 1.0 - 0.3 * streak;
  float wet = uWet * mix(0.45, 1.0, open);
  color *= mix(1.0, 0.62, wet);
  // Moss: on ledges, in joints, near the ground, and more of it on the shady side.
  float shady = dot(gNormal, normalize(vec3(-0.5, 0.35, -0.7)));
  float moss = gNormal.y * 0.32 + shady * 0.14 + broad * 0.95 + (relief.z - 0.5) * 0.25 + vStone.z * 0.3 + (mortar ? 0.06 : 0.0);
  // Feet keep steps and slabs half bare.
  moss -= kind > 1.5 && !mortar ? 0.16 : 0.0;
  moss = smoothstep(0.6, 0.86, moss) * smoothstep(0.12, 0.5, open);
  if (moss > 0.01) {
    vec3 m = texture(uAlbedo, vec3(q.zy * 0.9, MOSS)).rgb * w.x + texture(uAlbedo, vec3(q.xz * 0.9, MOSS)).rgb * w.y + texture(uAlbedo, vec3(q.xy * 0.9, MOSS)).rgb * w.z;
    color = mix(color, m * vec3(0.7, 0.72, 0.46), moss * 0.85);
  }
  sNormal = normalize(gNormal + (relief.x - 0.5) * vec3(0.55, 0.2, 0.25) + (relief.y - 0.5) * vec3(0.25, 0.4, 0.55));
  sRough = mix(mix(0.94, 0.42 + 0.3 * (1.0 - relief.z), wet), 1.0, moss);
  float cavity = mix(1.0, 0.5 + 0.65 * relief.z, 0.5);
  float snow = smoothstep(0.4, 0.7, gNormal.y + (vnoise(vWorldPos.xz * 14.0) - 0.5) * 0.4) * smoothstep(0.1, 0.5, uSnow) * smoothstep(0.55, 0.9, open);
  sAlbedo = mix(color * cavity, vec3(0.83, 0.86, 0.91), snow);
  sRough = mix(sRough, 0.85, snow);
  sOcclusion = mix(cavity, 1.0, snow) * (mortar ? 0.6 : 0.62 + 0.38 * smoothstep(-0.8, 0.4, gNormal.y));
`

const createMasonryMaterial = (): THREE.MeshStandardMaterial => patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'masonry', {
  vertexHead: VERTEX_HEAD, vertexLocal: VERTEX_LOCAL,
  fragmentHead: `varying vec4 vStone; varying vec3 vStonePos, vStoneN; uniform float uWet, uSnow; uniform sampler2DArray uAlbedo, uRelief;\n${GLSL_NOISE}`,
  surface: SURFACE.replaceAll('ROCK', `${layerIndex('rock')}.0`).replaceAll('MOSS', `${layerIndex('moss')}.0`).replaceAll('SAND', `${layerIndex('sand')}.0`),
})

const createMasonryDepthMaterial = (): THREE.MeshDepthMaterial =>
  patchMaterial(new THREE.MeshDepthMaterial(), 'masonry-depth', { vertexHead: VERTEX_HEAD, vertexLocal: VERTEX_LOCAL.replace('vStoneN = normal;', 'vStoneN = vec3(0.0);') })

/** All stones of the ruins in one draw call. */
export const createMasonry = (stones: readonly Stone[]): THREE.InstancedMesh => {
  const geometry = stoneGeometry()
  const mesh = new THREE.InstancedMesh(geometry, createMasonryMaterial(), stones.length)
  const look = new Float32Array(stones.length * 4)
  const [matrix, position, rotation, size] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()]
  stones.forEach(({ center, half, rotation: r, kind, seed }, n) => {
    mesh.setMatrixAt(n, matrix.compose(position.set(center.x, center.y, center.z), rotation.set(r.x, r.y, r.z, r.w), size.set(half.x, half.y, half.z)))
    look.set([KIND[kind], seed, (seed * 5.7) % 1, 0], n * 4)
  })
  geometry.setAttribute('aStone', new THREE.InstancedBufferAttribute(look, 4))
  mesh.customDepthMaterial = createMasonryDepthMaterial()
  mesh.castShadow = mesh.receiveShadow = true
  mesh.computeBoundingSphere()
  return mesh
}
