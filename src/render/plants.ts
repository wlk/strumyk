import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import { countBelow } from '../core/math'
import { between, createRandom, type Random } from '../core/random'
import { Rolling } from '../core/rolling'
import { isIndoors, onTrail } from '../world/site'
import { barrenAt } from '../world/spots/ground'
import { wornAt } from '../world/spots/path'
import { halfWidth, WORLD, zAt } from '../world/stream'
import { terrainHeight } from '../world/terrain'
import { wallowAt } from '../world/wallow'
import { layOnGround } from './onGround'
import { GLSL_DUG, patchMaterial } from './shaderKit'

/** Length of the strips of plants, metres. */
const STRIP = 16
const MARGIN = 10
const AT_ONCE = 80
/** Where a trail is trodden more than this, nothing grows; nor in the side brook, on bare sand and where boars wallow. */
const TRODDEN = 0.5
/** Further away than this fewer plants of the dense kinds will do. */
const THIN_FROM = 26

export const createPlantMaterial = (key: string, strength: THREE.IUniform<number>, until: number): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 }), `plant-${key}`, {
    uniforms: { uStrength: strength, uUntil: { value: until } },
    vertexHead: `attribute float aTone, aRank; varying float vTone; uniform float uStrength, uUntil, uTime, uWind;\n${GLSL_DUG}`,
    // They shrink away in the distance instead of ending at a line.
    vertexLocal: /* glsl */ `
      transformed *= smoothstep(aRank, aRank + 0.12, uStrength) * step(abs(dugAt(instanceMatrix[3].xz)), 0.01)
        * (1.0 - smoothstep(uUntil * 0.75, uUntil, distance(instanceMatrix[3].xz, cameraPosition.xz)));`,
    vertexWorld: /* glsl */ `
      world.x += sin(uTime * 1.9 + world.x * 2.0 + world.z) * position.y * uWind * 0.35;
      vTone = aTone;`,
    fragmentHead: 'varying float vTone; uniform float uWet, uSnow, uHerbs;',
    surface: /* glsl */ `
      vec3 green = mix(vec3(0.055, 0.12, 0.022), vec3(0.17, 0.27, 0.05), clamp(vTone, 0.0, 1.0));
      if (vTone < 0.0) green = mix(vec3(0.34, 0.25, 0.13), vec3(0.09, 0.16, 0.035), uHerbs) * (0.7 - vTone * 0.5);
      sAlbedo = vTone > 1.5 ? (vTone > 3.5 ? vec3(0.42, 0.16, 0.5) : vTone > 2.5 ? vec3(0.85, 0.6, 0.03) : vec3(0.86, 0.86, 0.84)) : mix(green, vec3(0.8, 0.84, 0.9), uSnow * 0.7 * snowReaches(vWorldPos) * smoothstep(0.4, 0.9, abs(gNormal.y)));
      sRough = mix(0.8, 0.45, uWet);
      sNormal = normalize(gNormal + vec3(0.0, 0.9, 0.0));
      sGlow = sAlbedo * 0.05;`,
  })

/** How many plants of a kind are up, 0 to a little over 1. Every plant has a rank; those below this value grow. */
export type Strength = (env: Pick<EnvironmentState, 'herbs' | 'flowers' | 'snowCover'>) => number
export type Accept = (x: number, distance: number, random: Random) => boolean

export interface Kind {
  readonly key: string
  readonly shape: (random: Random) => THREE.BufferGeometry
  readonly strength: Strength
  /** Places looked at per metre of the stream. Those that `accept` likes get a plant. */
  readonly tries: number
  readonly seed: number
  readonly scale: readonly [number, number]
  /** Metres to both sides of the stream, and how far into the water. */
  readonly reach: number
  readonly wading?: number
  /** Drawn up to this distance, metres. */
  readonly until: number
  /** Share of the plants that is left in the distance. */
  readonly thin?: number
  readonly accept: Accept
}

interface Plant { readonly matrix: THREE.Matrix4; readonly rank: number }
interface Strip { readonly mesh: THREE.InstancedMesh; readonly ranks: Float32Array }

function* scatter({ tries, reach, wading = 0, scale, accept }: Kind, from: number, random: Random): Generator<void, readonly Plant[]> {
  const plants: Plant[] = []
  for (let i = 0; i < tries * STRIP; i++) {
    if (i % AT_ONCE === 0) yield
    const x = from + random() * STRIP
    const d = between(random, -reach, reach)
    if (Math.abs(d) < halfWidth(x) + 0.12 - wading || !accept(x, d, random)) continue
    const z = zAt(x, d)
    if (isIndoors(x, z) || Math.max(onTrail(x, z), wornAt(x, z), barrenAt(x, z), wallowAt(x, z)) > TRODDEN) continue
    plants.push({
      rank: random() * 0.88,
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, terrainHeight(x, z) - 0.005, z), layOnGround(x, z, random, 0.12), new THREE.Vector3().setScalar(between(random, ...scale))),
    })
  }
  return plants
}

/** One kind of plant, in strips across the stream around the player. */
export class Plants {
  readonly group = new THREE.Group()
  readonly row: Rolling<Strip>
  private readonly uniform = { value: 0 }
  private readonly geometry: THREE.BufferGeometry
  private readonly material: THREE.Material

  constructor(private readonly kind: Kind) {
    this.material = createPlantMaterial(kind.key, this.uniform, kind.until)
    this.geometry = kind.shape(createRandom(kind.seed))
    const from = WORLD.playMinX - MARGIN
    this.row = new Rolling<Strip>({
      from, size: STRIP, count: Math.ceil((WORLD.playMaxX + MARGIN - from) / STRIP), reach: kind.until + 4, keep: kind.until + 28,
      make: (n) => this.make(from + n * STRIP, createRandom(kind.seed * 1009 + n)),
      drop: ({ mesh }) => { this.group.remove(mesh); mesh.geometry.dispose(); mesh.dispose() },
    })
  }

  private *make(from: number, random: Random): Generator<void, Strip> {
    const plants = yield* scatter(this.kind, from, random)
    // In the order in which they come up: the first n are those that can be seen.
    const sorted = plants.toSorted((a, b) => a.rank - b.rank)
    const ranks = Float32Array.from(sorted, ({ rank }) => rank)
    const geometry = this.geometry.clone()
    geometry.setAttribute('aRank', new THREE.InstancedBufferAttribute(ranks, 1))
    const mesh = new THREE.InstancedMesh(geometry, this.material, sorted.length)
    sorted.forEach(({ matrix }, n) => mesh.setMatrixAt(n, matrix))
    mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    this.group.add(mesh)
    return { mesh, ranks }
  }

  dispose(): void { this.geometry.dispose(); this.material.dispose() }

  update(env: Parameters<Strength>[0]): void {
    this.uniform.value = this.kind.strength(env)
    for (const [n, { mesh, ranks }] of this.row.pieces) {
      const share = this.row.distance(n) > THIN_FROM ? (this.kind.thin ?? 1) : 1
      mesh.count = Math.ceil(countBelow(ranks, this.uniform.value) * share)
      mesh.visible = mesh.count > 0
    }
  }
}
