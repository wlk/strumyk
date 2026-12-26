import * as THREE from 'three'
import type { IvyLeaf } from '../world/ruins'
import { createRandom } from '../core/random'
import { GLSL_NOISE, patchMaterial } from './shaderKit'

/** Far away fewer leaves are drawn, and larger ones. */
const THIN = { near: 9, far: 26, share: 0.3 } as const

/** Leaves droop, turned about what they grow on and folded along the middle. */
const VERTEX_HEAD = /* glsl */ `
attribute vec4 aLeaf, aOut; attribute float aLoose;
varying vec3 vIvyN; varying vec2 vIvyUv; varying float vSeed;
uniform float uTime, uWind, uGrow;
vec3 ivyLeaf(vec2 p){
  vec3 out3 = normalize(aOut.xyz);
  vec3 down = normalize(vec3(0.0, -1.0, 0.0) - out3 * (-out3.y) + vec3(0.001, 0.0, 0.002));
  vec3 across = cross(down, out3);
  float turn = (fract(aOut.w * 7.3) - 0.5) * 3.2;
  vec3 tip = down * cos(turn) + across * sin(turn);
  vec3 side = cross(tip, out3);
  float lift = mix(0.05, 0.75, fract(aOut.w * 13.7)), roll = (fract(aOut.w * 29.1) - 0.5) * 1.3;
  tip = normalize(tip + out3 * lift); side = normalize(side + out3 * roll);
  vec3 n = normalize(cross(side, tip)); n *= sign(dot(n, out3));
  // The two halves are folded up a little, and the tip bends down.
  vIvyN = normalize(n - side * sign(p.x) * 0.35 * step(0.01, abs(p.x)) + tip * p.y * 0.25);
  vec3 place = aLeaf.xyz + (side * p.x + tip * (p.y - 0.3) + n * (abs(p.x) * 0.3 - p.y * p.y * 0.22)) * aLeaf.w * uGrow;
  float gust = sin(uTime * 1.7 + aLeaf.x * 2.1 + aLeaf.z * 1.3) + 0.5 * sin(uTime * 3.9 + aLeaf.x * 5.0);
  place += out3 * gust * uWind * (0.02 * p.y * aLeaf.w * 10.0 + 0.09 * aLoose * aLoose) + across * gust * uWind * 0.05 * aLoose * aLoose;
  return place;
}
`

/** The outline has five lobes. Pale veins run into them. */
const SURFACE = /* glsl */ `
  vec2 p = vIvyUv - vec2(0.0, 0.34);
  float angle = atan(p.x, p.y), r = length(p);
  float lobes = pow(abs(cos(angle * 2.86)), 1.4);
  float edge = mix(0.25, 0.56, lobes * (0.55 + 0.45 * cos(angle))) * (0.86 + 0.14 * cos(angle));
  float outline = (edge - r) / max(fwidth(edge - r), 0.004) + 0.5;
  // Too small on the screen for an outline: a dot that is as dark as a leaf is wide.
  float tiny = smoothstep(0.18, 0.5, fwidth(vIvyUv.y));
  sAlpha = clamp(mix(outline, 0.75, tiny), 0.0, 1.0);
  if (sAlpha < 0.1) discard;
  float vein = (1.0 - smoothstep(0.0, 0.028 + fwidth(vIvyUv.x), abs(sin(angle * 2.86)) * r)) * step(0.15, lobes) * (1.0 - tiny);
  float young = smoothstep(0.72, 1.0, fract(vSeed * 5.1));
  vec3 color = mix(vec3(0.028, 0.066, 0.018), vec3(0.075, 0.145, 0.032), fract(vSeed * 3.3));
  color = mix(color, vec3(0.16, 0.25, 0.055), young * 0.75);
  // A few leaves are old and turn yellow or red.
  color = mix(color, mix(vec3(0.24, 0.13, 0.03), vec3(0.16, 0.035, 0.025), fract(vSeed * 17.0)), step(0.955, fract(vSeed * 11.7)));
  color = mix(color, color * 1.7 + 0.035, vein * 0.6);
  color *= 0.8 + 0.5 * r;
  // Whole parts of an old plant are lighter or darker than others.
  color *= 0.62 + 0.8 * vnoise(vec2(vWorldPos.x + vWorldPos.z, vWorldPos.y) * 1.7);
  vec3 n = normalize(vIvyN);
  sAlbedo = mix(color * mix(1.0, 0.82, uWet), vec3(0.82, 0.86, 0.91), uSnow * snowReaches(vWorldPos) * smoothstep(0.42, 0.72, n.y + 0.3 * vnoise(vWorldPos.xz * 1.9 + vWorldPos.y * 2.3)) * 0.85);
  sRough = mix(0.52, 0.3, uWet);
  sNormal = n;
  sOcclusion = 0.35 + 0.65 * fract(vSeed * 41.0);
  vec3 toEye = normalize(cameraPosition - vWorldPos);
  sGlow = color * uSunPower * 0.35 * pow(max(dot(-toEye, normalize(uSun)), 0.0), 3.0);
`

const createIvyMaterial = (grow: THREE.IUniform<number>): THREE.MeshStandardMaterial => {
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 })
  material.alphaToCoverage = true
  return patchMaterial(material, 'ivy', {
    uniforms: { uGrow: grow }, vertexHead: VERTEX_HEAD,
    vertexLocal: 'transformed = ivyLeaf(position.xy); vIvyUv = position.xy; vSeed = aOut.w;',
    fragmentHead: 'varying vec3 vIvyN; varying vec2 vIvyUv; varying float vSeed; uniform float uWet, uSnow, uSunPower; uniform vec3 uSun;\n' + GLSL_NOISE,
    surface: SURFACE,
  })
}

/** Two halves of a leaf, 1 long, with the stem at the origin. */
const leafSheet = (): { readonly position: THREE.BufferAttribute; readonly index: THREE.BufferAttribute } => ({
  position: new THREE.Float32BufferAttribute([-0.55, -0.12, 0, 0, -0.12, 0, 0.55, -0.12, 0, -0.55, 0.94, 0, 0, 0.94, 0, 0.55, 0.94, 0], 3),
  index: new THREE.Uint16BufferAttribute([0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4], 1),
})

/** In random order, so that the first n leaves are spread evenly. */
const shuffled = <T>(list: readonly T[]): readonly T[] => {
  const random = createRandom(list.length)
  return list.map((value) => ({ value, key: random() })).sort((p, q) => p.key - q.key).map(({ value }) => value)
}

/** All leaves of the ivy in one draw call. */
export class IvyLeaves {
  readonly mesh: THREE.Mesh
  private readonly grow = { value: 1 }
  private readonly geometry = new THREE.InstancedBufferGeometry()
  private readonly count: number

  constructor(all: readonly IvyLeaf[], private readonly share: number) {
    const leaves = shuffled(all)
    this.count = leaves.length
    const { position, index } = leafSheet()
    this.geometry.setAttribute('position', position)
    this.geometry.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 18 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    this.geometry.setIndex(index)
    this.geometry.setAttribute('aLeaf', new THREE.InstancedBufferAttribute(new Float32Array(leaves.flatMap(({ position: p, size }) => [p.x, p.y, p.z, size])), 4))
    this.geometry.setAttribute('aOut', new THREE.InstancedBufferAttribute(new Float32Array(leaves.flatMap(({ out, seed }) => [out.x, out.y, out.z, seed])), 4))
    this.geometry.setAttribute('aLoose', new THREE.InstancedBufferAttribute(new Float32Array(leaves.map(({ loose }) => loose)), 1))
    const box = new THREE.Box3().setFromPoints(leaves.map(({ position: p }) => new THREE.Vector3(p.x, p.y, p.z)))
    this.geometry.boundingBox = box
    this.geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
    this.mesh = new THREE.Mesh(this.geometry, createIvyMaterial(this.grow))
    this.mesh.receiveShadow = true
  }

  /** `distance` from the eye to the ruins, metres. */
  update(distance: number): void {
    const far = THREE.MathUtils.smoothstep(distance, THIN.near, THIN.far)
    const share = this.share * THREE.MathUtils.lerp(1, THIN.share, far)
    this.geometry.instanceCount = Math.floor(this.count * share)
    this.grow.value = Math.min(2.2, share ** -0.5)
  }
}
