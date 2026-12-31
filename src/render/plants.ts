import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import { countBelow } from '../core/math'
import { between, createRandom, type Random } from '../core/random'
import { Rolling } from '../core/rolling'
import { wornAtFeeder } from '../world/feeder/trail'
import { wornOnLand } from '../world/land/trail'
import { isIndoors, onTrail } from '../world/site'
import { barrenAt } from '../world/spots/ground'
import { wornInValley } from '../world/spots/path'
import { wornOnTrails } from '../world/trails'
import { halfWidth, WORLD, zAt } from '../world/stream'
import { terrainHeight } from '../world/terrain'
import { wallowAt } from '../world/wallow'
import { GLSL_BENDING } from './bending'
import { judgedByBox } from './geometry'
import { float } from './glsl'
import { layOnGround } from './onGround'
import { GLSL_BEECH, GLSL_IVY } from './leafPictures'
import { TONE } from './plantShapes'
import { GLSL_DUG, patchMaterial } from './shaderKit'

/** Length of the strips of plants, metres. */
const STRIP = 16
const MARGIN = 10
const AT_ONCE = 80
/** Where a trail is trodden more than this, nothing grows; nor in the side brook, on bare sand and where boars wallow. */
const TRODDEN = 0.5
/** Further away than this fewer plants of the dense kinds will do. */
const THIN_FROM = 26

/** So many of their dead leaves young beeches and oaks keep until spring. */
const KEPT = 0.65
/** Tells whether a tone is of this kind, with any fraction. */
const isTone = (kind: keyof typeof TONE, tone: string): string => `(${tone} > ${float(TONE[kind] - 0.05)} && ${tone} < ${float(TONE[kind] + 0.95)})`

const VERTEX_HEAD = /* glsl */ `
attribute float aTone, aRank; varying float vTone; varying vec2 vLeafUv;
uniform float uStrength, uUntil, uTime, uWind, uHerbs, uFlowers; uniform vec2 uLeafing;
${GLSL_DUG}${GLSL_BENDING}`

/** They shrink away in the distance instead of ending at a line. */
const VERTEX_LOCAL = /* glsl */ `
  #ifdef TONES
  float there = ${isTone('leaf', 'aTone')} ? max(uLeafing.y, ${KEPT}) : ${isTone('bell', 'aTone')} ? uFlowers : ${isTone('berryLeaf', 'aTone')} ? smoothstep(0.0, 0.45, uHerbs) : 1.0;
  transformed *= step(fract(aTone * 7.31), there);
  #endif
  transformed *= smoothstep(aRank, aRank + 0.12, uStrength) * step(abs(dugAt(instanceMatrix[3].xz)), 0.01)
    * (1.0 - smoothstep(uUntil * 0.75, uUntil, distance(instanceMatrix[3].xz, cameraPosition.xz)));`

const SURFACE = /* glsl */ `
  vec3 color = mix(vec3(0.055, 0.12, 0.022), vec3(0.17, 0.27, 0.05), clamp(vTone, 0.0, 1.0));
  bool isPetal = false;
  float gloss = 0.0, holds = 0.7;
  if (vTone < 0.0) color = mix(vec3(0.34, 0.25, 0.13), vec3(0.09, 0.16, 0.035), uHerbs) * (0.7 - vTone * 0.5);
  if (vTone > 1.5) {
    #ifdef TONES
    float shade = fract(vTone);
    if (${isTone('wood', 'vTone')}) color = vec3(0.105, 0.082, 0.07);
    else if (${isTone('pale', 'vTone')}) color = mix(vec3(0.1, 0.16, 0.025), vec3(0.27, 0.31, 0.065), shade);
    else if (${isTone('berryLeaf', 'vTone')}) color = mix(vec3(0.3, 0.05, 0.02), vec3(0.075, 0.15, 0.03), smoothstep(0.2, 0.75, uHerbs)) * (0.6 + 0.8 * shade);
    #ifdef PICTURES
    else if (${isTone('leaf', 'vTone')}) {
      vec2 leaf = beechPicture(vLeafUv);
      sAlpha = leaf.y;
      // They hang, so little snow stays on them.
      holds = 0.2;
      // The last ones are dead and dry: copper, and not as bright as those that just turned on the tall trees.
      color = mix(mix(vec3(0.17, 0.058, 0.02), vec3(0.36, 0.15, 0.05), shade), mix(uLeafA, uLeafB, shade), smoothstep(0.3, 0.7, uLeafing.y)) * leaf.x;
    } else if (${isTone('ivy', 'vTone')}) {
      vec4 leaf = ivyPicture(vec2(vLeafUv.x * 0.55, vLeafUv.y * 1.06 - 0.12), shade);
      sAlpha = leaf.a;
      color = leaf.rgb * 0.75;
      gloss = 0.2;
    }
    #endif
    else
    #endif
    {
      isPetal = true;
      color = ${isTone('yellow', 'vTone')} ? vec3(0.85, 0.6, 0.03) : ${isTone('purple', 'vTone')} ? vec3(0.42, 0.16, 0.5) : vec3(0.86, 0.86, 0.84);
    }
  }
  #ifdef PICTURES
  if (sAlpha < 0.1) discard;
  #endif
  sAlbedo = isPetal ? color : mix(color, vec3(0.8, 0.84, 0.9), uSnow * holds * snowReaches(vWorldPos) * smoothstep(0.4, 0.9, abs(gNormal.y)));
  sRough = mix(0.8 - gloss, 0.45, uWet);
  sNormal = normalize(gNormal + vec3(0.0, 0.9, 0.0));
  sGlow = sAlbedo * 0.05;`

/** What a program knows of: green leaves and petals, all tones, or also leaves with pictures. */
export type Palette = 'green' | 'tones' | 'pictures'
const DEFINES: Readonly<Record<Palette, string>> = { green: '', tones: '#define TONES\n', pictures: '#define TONES\n#define PICTURES\n' }

/** What the parts of a plant are is told by their tones. Grass fills the whole meadow, so its program knows no more than it needs. */
export const paletteOf = (shape: THREE.BufferGeometry, hasPictures = false): Palette =>
  hasPictures ? 'pictures' : shape.getAttribute('aTone').array.some((tone) => tone >= TONE.leaf) ? 'tones' : 'green'

export const createPlantMaterial = (strength: THREE.IUniform<number>, until: number, palette: Palette = 'green'): THREE.MeshStandardMaterial => {
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 })
  material.alphaToCoverage = palette === 'pictures'
  return patchMaterial(material, `plant-${palette}`, {
    uniforms: { uStrength: strength, uUntil: { value: until } },
    vertexHead: DEFINES[palette] + VERTEX_HEAD, vertexLocal: VERTEX_LOCAL,
    vertexWorld: /* glsl */ `
      world.xyz += bentOver(world.xyz, (modelMatrix * instanceMatrix[3]).xyz);
      world.x += sin(uTime * 1.9 + world.x * 2.0 + world.z) * position.y * uWind * 0.35;
      vTone = aTone; vLeafUv = uv;`,
    fragmentHead: `varying float vTone; varying vec2 vLeafUv; uniform float uWet, uSnow, uHerbs; uniform vec2 uLeafing; uniform vec3 uLeafA, uLeafB;\n${DEFINES[palette]}${palette === 'pictures' ? GLSL_BEECH + GLSL_IVY : ''}`,
    surface: SURFACE,
  })
}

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
  /** Its leaves are sheets with pictures, see leafPictures.ts. */
  readonly hasPictures?: boolean
  /** How dense it grows on the land beside the valley, as a share of how dense it is along the stream, see landPlants.ts. Without it not at all. */
  readonly onLand?: number
  readonly accept: Accept
}

interface Plant { readonly matrix: THREE.Matrix4; readonly rank: number }
/** A place where a plant may grow: x, z, and metres from the middle of the stream. */
export type Place = readonly [x: number, z: number, distance: number]

/** Looks at so many places, `somewhere` says at which, and gives those that suit the kind a plant. */
export function* scatter({ scale, accept }: Kind, tries: number, somewhere: () => Place | null, random: Random): Generator<void, readonly Plant[]> {
  const plants: Plant[] = []
  for (let i = 0; i < tries; i++) {
    if (i % AT_ONCE === 0) yield
    const place = somewhere()
    if (!place || !accept(place[0], place[2], random)) continue
    const [x, z] = place
    if (isIndoors(x, z) || Math.max(onTrail(x, z), wornInValley(x, z), wornOnLand(x, z), barrenAt(x, z), wallowAt(x, z)) > TRODDEN) continue
    const plant = {
      rank: random() * 0.88,
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, terrainHeight(x, z) - 0.005, z), layOnGround(x, z, random, 0.12), new THREE.Vector3().setScalar(between(random, ...scale))),
    }
    // The trails to the feeder and to the bridges came later. What stood on them has used its random numbers all the same, or everything after it would grow elsewhere.
    if (Math.max(wornAtFeeder(x, z), wornOnTrails(x, z)) <= TRODDEN) plants.push(plant)
  }
  return plants
}

/** The plants of one kind on a piece of ground, drawn in one go. */
export class Patch {
  readonly mesh: THREE.InstancedMesh
  private readonly ranks: Float32Array

  constructor(shape: THREE.BufferGeometry, material: THREE.Material, plants: readonly Plant[]) {
    // In the order in which they come up: the first n are those that can be seen.
    const sorted = plants.toSorted((a, b) => a.rank - b.rank)
    this.ranks = Float32Array.from(sorted, ({ rank }) => rank)
    const geometry = shape.clone()
    geometry.setAttribute('aRank', new THREE.InstancedBufferAttribute(this.ranks, 1))
    this.mesh = new THREE.InstancedMesh(geometry, material, sorted.length)
    sorted.forEach(({ matrix }, n) => this.mesh.setMatrixAt(n, matrix))
    this.mesh.receiveShadow = true
    judgedByBox(this.mesh)
  }

  /** `away`: metres to the player. */
  update(strength: number, away: number, { thin = 1 }: Kind): void {
    this.mesh.count = Math.ceil(countBelow(this.ranks, strength) * (away > THIN_FROM ? thin : 1))
    this.mesh.visible = this.mesh.count > 0
  }

  dispose(): void { this.mesh.geometry.dispose(); this.mesh.dispose() }
}

/** One kind of plant, in strips across the stream around the player. */
export class Plants {
  readonly group = new THREE.Group()
  readonly row: Rolling<Patch>
  private readonly uniform = { value: 0 }
  private readonly geometry: THREE.BufferGeometry
  private readonly material: THREE.Material

  constructor(private readonly kind: Kind) {
    this.geometry = kind.shape(createRandom(kind.seed))
    this.material = createPlantMaterial(this.uniform, kind.until, paletteOf(this.geometry, kind.hasPictures))
    const from = WORLD.playMinX - MARGIN
    this.row = new Rolling<Patch>({
      from, size: STRIP, count: Math.ceil((WORLD.playMaxX + MARGIN - from) / STRIP), reach: kind.until + 4, keep: kind.until + 28,
      make: (n) => this.make(from + n * STRIP, createRandom(kind.seed * 1009 + n)),
      drop: (patch) => { this.group.remove(patch.mesh); patch.dispose() },
    })
  }

  private *make(from: number, random: Random): Generator<void, Patch> {
    const { tries, reach, wading = 0 } = this.kind
    const patch = new Patch(this.geometry, this.material, yield* scatter(this.kind, tries * STRIP, () => {
      const [x, distance] = [from + random() * STRIP, between(random, -reach, reach)]
      return Math.abs(distance) < halfWidth(x) + 0.12 - wading ? null : [x, zAt(x, distance), distance]
    }, random))
    this.group.add(patch.mesh)
    return patch
  }

  dispose(): void { this.geometry.dispose(); this.material.dispose() }

  update(env: Parameters<Strength>[0]): void {
    this.uniform.value = this.kind.strength(env)
    for (const [n, patch] of this.row.pieces) patch.update(this.uniform.value, this.row.distance(n), this.kind)
  }
}
