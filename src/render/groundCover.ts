import * as THREE from 'three'
import { between, createRandom, type Random } from '../core/random'
import { fbm2 } from '../core/noise'
import { gorgeWeight, halfWidth, pondWeight, ravineWeight, WORLD, zAt } from '../world/stream'
import { isIndoors, leafShare, onTrail } from '../world/site'
import { terrainHeight, terrainNormal } from '../world/terrain'
import { GLSL_DUG, GLSL_NOISE, patchMaterial } from './shaderKit'

const CHUNK = 8
const LEAF_REACH = 7.5
const LEAF_VIEW = 26

const up = new THREE.Vector3(0, 1, 0)

/** Rotation that lays an object on the slope and then turns and tips it. */
const layOnGround = (x: number, z: number, random: Random, tip: number): THREE.Quaternion => {
  const slope = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(...terrainNormal(x, z)))
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(between(random, -tip, tip), random() * 6.28, between(random, -tip, tip), 'YXZ'))
  return slope.multiply(turn)
}

/** A leaf as a bent 2 x 3 sheet lying in the xz plane, stem at -z. */
const leafGeometry = (): THREE.BufferGeometry => {
  const geometry = new THREE.PlaneGeometry(0.62, 1, 2, 3)
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

/** Loose leaves on top of the litter texture: they give the forest floor its depth. */
const createLeaves = (texture: THREE.Texture, density: number): { readonly group: THREE.Group; readonly chunks: readonly THREE.InstancedMesh[] } => {
  const random = createRandom(31)
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 })
  material.alphaToCoverage = true
  patchMaterial(material, 'ground-leaf', {
    uniforms: { uLeaves: { value: texture } },
    vertexHead: `attribute vec4 aLeaf; varying vec2 vLeafUv; varying vec3 vLeaf; uniform float uSnow, uTime;\n${GLSL_DUG}`,
    vertexLocal: /* glsl */ `
      float curl = aLeaf.y;
      transformed.y += curl * (position.x * position.x * 1.6 + position.z * position.z * 0.55) + 0.05 * sin(position.z * 5.0 + aLeaf.w * 6.0);
      transformed *= 1.0 - smoothstep(aLeaf.w * 0.75, aLeaf.w * 0.75 + 0.2, uSnow);
      transformed *= step(abs(dugAt(instanceMatrix[3].xz)), 0.006);`,
    vertexWorld: /* glsl */ `
      float cell = aLeaf.x;
      vLeafUv = (vec2(mod(cell, 4.0), floor(cell / 4.0)) + vec2(uv.x, uv.y) * vec2(0.96, 0.96) + 0.02) / vec2(4.0, 2.0);
      vLeaf = vec3(aLeaf.z, aLeaf.w, uv.y);`,
    fragmentHead: `uniform sampler2D uLeaves; uniform float uWet, uSnow; uniform vec3 uLitterTint; varying vec2 vLeafUv; varying vec3 vLeaf;\n${GLSL_NOISE}`,
    surface: /* glsl */ `
      vec4 tex = texture2D(uLeaves, vLeafUv);
      sAlpha = clamp((tex.a - 0.5) / max(fwidth(tex.a), 0.02) + 0.5, 0.0, 1.0);
      if (sAlpha < 0.1) discard;
      vec3 tone = mix(vec3(0.78, 0.66, 0.6), vec3(1.12, 0.98, 0.82), vLeaf.x);
      vec3 color = tex.rgb * tone * uLitterTint * (0.62 + 0.5 * vLeaf.y);
      color *= mix(1.0, 0.72, uWet);
      sAlbedo = mix(color, vec3(0.82, 0.86, 0.91), uSnow * 0.55 * smoothstep(0.3, 0.8, vnoise(vWorldPos.xz * 40.0) * gNormal.y + 0.2));
      sRough = mix(0.82, 0.3, uWet);
      sOcclusion = 0.72 + 0.28 * vLeaf.y;`,
  })
  const base = leafGeometry()
  const group = new THREE.Group()
  const chunks: THREE.InstancedMesh[] = []
  const matrix = new THREE.Matrix4()
  for (let x0 = WORLD.playMinX - 12; x0 < WORLD.playMaxX + 12; x0 += CHUNK) {
    const wanted = Math.floor(CHUNK * LEAF_REACH * 2 * density)
    const geometry = base.clone()
    const data = new Float32Array(wanted * 4)
    const mesh = new THREE.InstancedMesh(geometry, material, wanted)
    let n = 0
    for (let i = 0; i < wanted; i++) {
      const x = x0 + random() * CHUNK
      const d = between(random, -1, 1) * LEAF_REACH
      const z = zAt(x, d)
      const inBed = Math.abs(d) < halfWidth(x) + 0.05
      if (inBed && random() > 0.07) continue
      if (fbm2(x * 0.9, z * 0.9, 2) < -0.28 && random() < 0.7) continue
      const share = leafShare(x, z)
      if (share < 1 && random() >= share) continue
      const size = between(random, 0.065, 0.115)
      const lift = inBed ? 0.004 : between(random, 0.004, 0.022)
      matrix.compose(new THREE.Vector3(x, terrainHeight(x, z) + lift, z), layOnGround(x, z, random, inBed ? 0.05 : 0.38), new THREE.Vector3().setScalar(size))
      mesh.setMatrixAt(n, matrix)
      // Mostly brown beech leaves, some orange, a few grey undersides and oak.
      const roll = random()
      const cell = roll < 0.3 ? 0 : roll < 0.52 ? 1 : roll < 0.62 ? 2 : roll < 0.76 ? 3 : roll < 0.8 ? 4 : roll < 0.85 ? 5 : roll < 0.9 ? 6 : 7
      data.set([cell, between(random, -0.35, 0.75), Math.min(1, random() * (1.2 - ravineWeight(x) * 0.5)), random()], n * 4)
      n++
    }
    mesh.count = n
    geometry.setAttribute('aLeaf', new THREE.InstancedBufferAttribute(data, 4))
    mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    group.add(mesh)
    chunks.push(mesh)
  }
  return { group, chunks }
}

interface Blade { readonly angle: number; readonly length: number; readonly width: number; readonly rise: number; readonly droop: number; readonly tone: number; readonly from?: number }

/** Leaves of a small plant as bent strips that start at the root. */
const bladesGeometry = (blades: readonly Blade[], segments = 3): THREE.BufferGeometry => {
  const position: number[] = []
  const tone: number[] = []
  const index: number[] = []
  for (const b of blades) {
    const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)]
    const start = position.length / 3
    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const out = (b.from ?? 0) + b.length * t
      const y = b.rise * t - b.droop * t * t
      const w = b.width * Math.sin(Math.PI * Math.min(0.97, 0.12 + t * 0.86))
      for (const side of [-1, 1]) {
        position.push(c * out - s * w * side, y, s * out + c * w * side)
        tone.push(b.tone)
      }
      if (i > 0) {
        const a = start + (i - 1) * 2
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('aTone', new THREE.Float32BufferAttribute(tone, 1))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

const herb = (random: Random): THREE.BufferGeometry => bladesGeometry(
  Array.from({ length: 7 }, (_, i) => ({
    angle: i * 2.4 + random(), length: between(random, 0.06, 0.12), width: between(random, 0.016, 0.028), rise: between(random, 0.05, 0.13), droop: between(random, 0.02, 0.07), tone: random() * 0.8,
  })))

export const grass = (random: Random): THREE.BufferGeometry => bladesGeometry(
  Array.from({ length: 13 }, () => ({
    angle: random() * 6.28, length: between(random, 0.04, 0.16), width: 0.0035, rise: between(random, 0.12, 0.28), droop: between(random, 0.02, 0.12), tone: random() * 0.9,
  })), 4)

/** Wood anemone: white star over three leaves. */
const flower = (random: Random): THREE.BufferGeometry => {
  const leaves: Blade[] = Array.from({ length: 5 }, (_, i) => ({ angle: i * 1.26, length: 0.055, width: 0.013, rise: 0.07, droop: 0.03, tone: 0.4 }))
  const petals: Blade[] = Array.from({ length: 6 }, (_, i) => ({ angle: i * 1.047 + random() * 0.2, length: 0.017, width: 0.006, rise: 0.004, droop: 0.002, tone: 2 }))
  const geometry = bladesGeometry([...leaves, ...petals], 3)
  const position = geometry.getAttribute('position')
  const tone = geometry.getAttribute('aTone')
  for (let i = 0; i < position.count; i++) if (tone.getX(i) > 1.5) position.setY(i, position.getY(i) + 0.12)
  return geometry
}

/** Fern: arching fronds of paired leaflets, like the one on the bank at location 1. */
export const fern = (random: Random): THREE.BufferGeometry => {
  const position: number[] = []
  const tone: number[] = []
  for (let f = 0; f < 9; f++) {
    const angle = f * 0.7 + random() * 0.4
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const length = between(random, 0.28, 0.46)
    const shade = random() * 0.5
    for (let i = 1; i < 15; i++) {
      const t = i / 15
      const at = [c * length * t, 0.3 * Math.sin(t * 2.2) * (length / 0.4), s * length * t] as const
      const reach = 0.075 * Math.sin(Math.PI * (0.12 + t * 0.85))
      for (const side of [-1, 1]) {
        const tip = [at[0] + c * 0.022 - s * reach * side, at[1] - 0.012, at[2] + s * 0.022 + c * reach * side] as const
        position.push(...at, at[0] + c * 0.017, at[1], at[2] + s * 0.017, ...tip)
        tone.push(shade, shade, shade)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('aTone', new THREE.Float32BufferAttribute(tone, 1))
  geometry.computeVertexNormals()
  return geometry
}

/** Rushes at the pond: straw-coloured in the cold months. */
const rushes = (random: Random): THREE.BufferGeometry => bladesGeometry(
  Array.from({ length: 15 }, () => ({
    angle: random() * 6.28, length: between(random, 0.05, 0.42), width: 0.006, rise: between(random, 0.7, 1.35), droop: between(random, 0, 0.25), tone: -0.1 - random() * 0.9, from: random() * 0.05,
  })), 5)

export const plantMaterial = (key: string, strength: string): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 }), `plant-${key}`, {
    vertexHead: `attribute float aTone, aRank; varying float vTone; uniform float uHerbs, uFlowers, uSnow, uTime, uWind;\n${GLSL_DUG}`,
    vertexLocal: `transformed *= smoothstep(aRank, aRank + 0.12, ${strength}) * step(abs(dugAt(instanceMatrix[3].xz)), 0.01);`,
    vertexWorld: /* glsl */ `
      world.x += sin(uTime * 1.9 + world.x * 2.0 + world.z) * position.y * uWind * 0.35;
      vTone = aTone;`,
    fragmentHead: 'varying float vTone; uniform float uWet, uSnow, uHerbs;',
    surface: /* glsl */ `
      vec3 green = mix(vec3(0.055, 0.12, 0.022), vec3(0.17, 0.27, 0.05), clamp(vTone, 0.0, 1.0));
      if (vTone < 0.0) green = mix(vec3(0.34, 0.25, 0.13), vec3(0.09, 0.16, 0.035), uHerbs) * (0.7 - vTone * 0.5);
      sAlbedo = vTone > 1.5 ? vec3(0.86, 0.86, 0.84) : mix(green, vec3(0.8, 0.84, 0.9), uSnow * 0.7 * smoothstep(0.4, 0.9, abs(gNormal.y)));
      sRough = mix(0.8, 0.45, uWet);
      sNormal = normalize(gNormal + vec3(0.0, 0.9, 0.0));
      sGlow = sAlbedo * 0.05;`,
  })

const scatter = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, seed: number, scaleRange: readonly [number, number],
  accept: (x: number, d: number, random: Random) => boolean, reach: number, wading = 0): THREE.InstancedMesh => {
  const random = createRandom(seed)
  const mesh = new THREE.InstancedMesh(geometry, material, count)
  const rank = new Float32Array(count)
  const matrix = new THREE.Matrix4()
  let n = 0
  for (let tries = 0; tries < count * 14 && n < count; tries++) {
    const x = between(random, WORLD.playMinX - 10, WORLD.playMaxX + 10)
    const d = between(random, -reach, reach)
    if (Math.abs(d) < halfWidth(x) + 0.12 - wading || !accept(x, d, random)) continue
    const z = zAt(x, d)
    if (isIndoors(x, z) || onTrail(x, z) > 0.5) continue
    matrix.compose(new THREE.Vector3(x, terrainHeight(x, z) - 0.005, z), layOnGround(x, z, random, 0.12), new THREE.Vector3().setScalar(between(random, ...scaleRange)))
    mesh.setMatrixAt(n, matrix)
    rank[n++] = random() * 0.88
  }
  mesh.count = n
  geometry.setAttribute('aRank', new THREE.InstancedBufferAttribute(rank, 1))
  mesh.receiveShadow = true
  mesh.computeBoundingSphere()
  return mesh
}

export class GroundCover {
  readonly group = new THREE.Group()
  private readonly leafChunks: readonly THREE.InstancedMesh[]

  constructor(leaves: THREE.Texture, density: number) {
    const { group, chunks } = createLeaves(leaves, density)
    this.leafChunks = chunks
    const amount = Math.min(1, density / 30)
    const random = createRandom(3)
    const patchy = (x: number, d: number, r: Random) => fbm2(x * 0.35 + 9, d * 0.35, 3) + r() * 0.2 > 0.12
    this.group.add(
      group,
      scatter(herb(random), plantMaterial('herb', 'uHerbs'), Math.floor(17000 * amount), 5, [0.7, 1.7], patchy, 10),
      scatter(grass(random), plantMaterial('grass', 'uHerbs * 1.1'), Math.floor(10000 * amount), 6, [0.6, 1.3], (x, d, r) => fbm2(x * 0.3, d * 0.3 + 40, 3) + r() * 0.15 > 0.16, 10),
      scatter(flower(random), plantMaterial('flower', 'uFlowers'), Math.floor(8000 * amount), 7, [0.8, 1.3], (x, d, r) => fbm2(x * 0.28 + 70, d * 0.28, 3) + r() * 0.12 > 0.14, 9),
      scatter(fern(random), plantMaterial('fern', '0.75 + uHerbs * 0.5 - uSnow * 0.6'), 330, 8, [0.7, 1.45], (x, d, r) => ravineWeight(x) > 0.2 && Math.abs(d) < 5 && r() < 0.1 + gorgeWeight(x) * 0.8, 5),
      scatter(rushes(random), plantMaterial('rushes', '1.2 - uSnow * 0.25'), Math.floor(1500 * amount), 9, [0.6, 1.15], (x, d, r) => pondWeight(x) > 0.25 && Math.abs(Math.abs(d) - halfWidth(x)) < 0.9 && fbm2(x * 0.4, d * 0.2 + 5, 2) + r() * 0.3 > 0.05, 7, 0.9),
    )
  }

  /** Loose leaves are only drawn near the player. */
  update(camera: THREE.Vector3, visible: boolean): void {
    for (const chunk of this.leafChunks) {
      const sphere = chunk.boundingSphere!
      chunk.visible = visible && Math.abs(sphere.center.x - camera.x) < LEAF_VIEW + CHUNK / 2
    }
  }
}
