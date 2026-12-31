import * as THREE from 'three'
import { createRandom } from '../core/random'
import type { Bracket, BracketKind, CutFace, Spots } from '../world/spots'
import { fixedInPlace, geometryOf } from './geometry'
import { GLSL_NOISE, patchMaterial } from './shaderKit'

/** Details of one place are drawn together, metres along the stream. */
const STRETCH = 16
const [OUT, UP] = [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)]

const grouped = <T extends { readonly x: number }>(things: readonly T[]): readonly (readonly T[])[] => [...Map.groupBy(things, ({ x }) => Math.floor(x / STRETCH)).values()]

/** Share of their width: how far they stand out, how thick they are where they grow from the wood. */
const SHAPES: Readonly<Record<BracketKind, { readonly depth: number; readonly thick: number; readonly droop: number }>> = {
  hoof: { depth: 0.62, thick: 0.62, droop: 0.4 }, shelf: { depth: 0.72, thick: 0.17, droop: 0.12 },
}
const CORNERS = { around: 14, out: 7 } as const

/**
 * Half a disc one unit wide that grows out of the wood along +z. The upper side is domed, the lower one flat.
 * aBand is 0 at the wood and 1 at the rim, below zero on the lower side.
 */
const bracketGeometry = (kind: BracketKind): THREE.BufferGeometry => {
  const { depth, thick, droop } = SHAPES[kind]
  const [position, band, index]: [number[], number[], number[]] = [[], [], []]
  const { around, out } = CORNERS
  for (const side of [1, -1]) for (let i = 0; i <= out; i++) for (let k = 0; k <= around; k++) {
    const [t, angle] = [i / out, (k / around) * Math.PI]
    const [x, z] = [-Math.cos(angle) * 0.5 * t, Math.sin(angle) * depth * t]
    const rounded = Math.sqrt(Math.max(0, 1 - t ** 2.4))
    const y = side > 0 ? -droop * z + thick * 0.72 * rounded : -droop * z - thick * 0.28 * rounded
    // The flat back sits in the bark.
    position.push(x, y, z - 0.06)
    band.push(side > 0 ? t : -t)
  }
  const row = around + 1
  for (const [first, flip] of [[0, false], [(out + 1) * row, true]] as const) for (let i = 0; i < out; i++) for (let k = 0; k < around; k++) {
    const [a, b, c, d] = [first + i * row + k, first + i * row + k + 1, first + (i + 1) * row + k, first + (i + 1) * row + k + 1]
    index.push(...(flip ? [a, b, c, b, d, c] : [a, c, b, b, c, d]))
  }
  const geometry = geometryOf({ position: [position, 3], aBand: [band, 1] }, index)
  geometry.computeVertexNormals()
  return geometry
}

/** Snow and wet as on everything else that lies in the forest. */
const WEATHER = /* glsl */ `
  float snow = smoothstep(0.35, 0.7, gNormal.y + (vnoise(vWorldPos.xz * 24.0) - 0.5) * 0.4) * smoothstep(0.1, 0.5, uSnow);
  color *= mix(1.0, 0.68, uWet * 0.7);
  sAlbedo = mix(color, vec3(0.83, 0.86, 0.91), snow);
  sRough = mix(mix(0.88, 0.5, uWet), 0.85, snow);
`

const COLOURS: Readonly<Record<BracketKind, string>> = {
  // Grey zones, one for every year; the newest is brown, and the rim is cream.
  hoof: /* glsl */ `
    vec3 zones = mix(vec3(0.15, 0.14, 0.13), vec3(0.235, 0.22, 0.2), smoothstep(-0.7, 0.7, sin(t * 21.0 + vSeed * 6.0 + grain * 3.0)));
    vec3 upper = mix(mix(zones, vec3(0.15, 0.095, 0.06), smoothstep(0.62, 0.8, t)), vec3(0.4, 0.34, 0.25), smoothstep(0.86, 0.95, t));
    vec3 lower = vec3(0.27, 0.21, 0.14);`,
  shelf: /* glsl */ `
    vec3 upper = mix(mix(vec3(0.36, 0.15, 0.08), vec3(0.47, 0.23, 0.135), 0.5 + 0.5 * sin(t * 17.0 + grain * 3.0)), vec3(0.58, 0.43, 0.3), smoothstep(0.8, 0.96, t));
    vec3 lower = vec3(0.5, 0.36, 0.25);`,
}

const createBracketMaterial = (kind: BracketKind): THREE.MeshStandardMaterial => patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0, side: THREE.DoubleSide }), `bracket-${kind}`, {
  vertexHead: 'attribute float aBand, aSeed; varying float vBand, vSeed;',
  vertexLocal: 'vBand = aBand; vSeed = aSeed;',
  fragmentHead: `varying float vBand, vSeed; uniform float uWet, uSnow;\n${GLSL_NOISE}`,
  surface: /* glsl */ `
    float t = abs(vBand);
    float grain = vnoise(vWorldPos.xz * 90.0 + vWorldPos.y * 60.0) - 0.5;
    ${COLOURS[kind]}
    vec3 color = (vBand < 0.0 ? lower : upper) * (0.85 + 0.35 * vSeed + 0.25 * grain);
    ${WEATHER}
    sOcclusion = 0.55 + 0.45 * smoothstep(0.0, 0.6, t);`,
})

/** The same shape at many places, one mesh for every stretch of the stream. `put` lays one of them down, `numbers` are what the shader wants to know about it. */
const meshesOf = <T extends { readonly x: number }>(
  all: readonly T[], shape: THREE.BufferGeometry, material: THREE.Material, put: (pose: THREE.Object3D, one: T) => void, name: string, numbers: (one: T) => readonly number[],
): readonly THREE.InstancedMesh[] => grouped(all).map((own) => {
  const mesh = new THREE.InstancedMesh(shape.clone(), material, own.length)
  const pose = new THREE.Object3D()
  own.forEach((one, n) => {
    put(pose, one)
    pose.updateMatrix()
    mesh.setMatrixAt(n, pose.matrix)
  })
  const values = own.map(numbers)
  mesh.geometry.setAttribute(name, new THREE.InstancedBufferAttribute(Float32Array.from(values.flat()), values[0]!.length))
  return fixedInPlace(mesh)
})

const createBrackets = (brackets: readonly Bracket[], kind: BracketKind): readonly THREE.InstancedMesh[] => {
  const random = createRandom(brackets.length)
  return meshesOf(brackets.filter((bracket) => bracket.kind === kind), bracketGeometry(kind), createBracketMaterial(kind), (pose, { x, y, z, out, size }) => {
    // The pores always look down, however the trunk lies.
    const flat = new THREE.Vector3(out.x, 0, out.z).normalize()
    pose.position.set(x, y, z)
    pose.quaternion.setFromAxisAngle(UP, Math.atan2(flat.x, flat.z))
    pose.scale.setScalar(size)
  }, 'aSeed', () => [random()])
}

const createCutMaterial = (): THREE.MeshStandardMaterial => patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'sawn', {
  vertexHead: 'attribute vec3 aCut; varying vec2 vAt; varying vec3 vCut;',
  vertexLocal: 'vAt = position.xy; vCut = aCut;',
  fragmentHead: `varying vec2 vAt; varying vec3 vCut; uniform float uWet, uSnow;\n${GLSL_NOISE}`,
  // vCut: age, seed, radius in metres.
  surface: /* glsl */ `
    float r = length(vAt), age = vCut.x;
    vec2 q = vAt * vCut.z + vCut.y * 17.0;
    float wobble = (vnoise(vAt * 3.0 + vCut.y * 9.0) - 0.5) * 0.12;
    // One ring for every four millimetres.
    float turn = (r + wobble) * vCut.z * 1570.0;
    // From further away several rings fall on one pixel and would flicker.
    float rings = 0.5 + 0.5 * sin(turn) * (1.0 - smoothstep(1.0, 3.0, fwidth(turn)));
    float cracks = smoothstep(0.93, 1.0, 1.0 - abs(sin(atan(vAt.y, vAt.x) * 2.5 + vCut.y * 20.0 + wobble * 5.0))) * smoothstep(0.08, 0.4, r) * age;
    vec3 fresh = mix(vec3(0.6, 0.43, 0.22), vec3(0.47, 0.29, 0.12), rings * 0.6) * mix(0.72, 1.0, smoothstep(0.1, 0.45, r + wobble));
    vec3 old = mix(vec3(0.17, 0.15, 0.125), vec3(0.09, 0.078, 0.065), rings * 0.5);
    vec3 color = mix(fresh, old, smoothstep(0.0, 0.7, age)) * (1.0 - 0.65 * cracks) * (0.8 + 0.4 * vnoise(q * 40.0));
    float moss = smoothstep(0.55, 0.85, vnoise(q * 14.0) * 0.6 + vnoise(q * 45.0) * 0.25 + age * 0.3) * smoothstep(0.5, 0.9, gNormal.y) * step(0.6, age);
    color = mix(color, vec3(0.026, 0.04, 0.009) * (0.6 + vnoise(q * 160.0)), moss * 0.9);
    ${WEATHER}`,
})

const createCuts = (cuts: readonly CutFace[]): readonly THREE.InstancedMesh[] => {
  const random = createRandom(cuts.length)
  return meshesOf(cuts.map((cut) => ({ ...cut, x: cut.center.x })), new THREE.CircleGeometry(1, 20), createCutMaterial(), (pose, { center, normal, r }) => {
    pose.position.set(center.x, center.y, center.z)
    pose.quaternion.setFromUnitVectors(OUT, new THREE.Vector3(normal.x, normal.y, normal.z))
    pose.scale.setScalar(r)
  }, 'aCut', ({ age, r }) => [age, random(), r])
}

/** Bracket fungi and sawn ends of logs. */
export const createSpotDetails = ({ brackets, cuts }: Pick<Spots, 'brackets' | 'cuts'>): THREE.Group => {
  const meshes = [...createBrackets(brackets, 'hoof'), ...createBrackets(brackets, 'shelf'), ...createCuts(cuts)]
  for (const mesh of meshes) {
    mesh.castShadow = mesh.receiveShadow = true
    mesh.computeBoundingSphere()
  }
  return new THREE.Group().add(...meshes)
}
