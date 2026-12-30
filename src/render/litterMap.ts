import * as THREE from 'three'
import { mostLeaves, NODES, TILE, type LeafPlan, type LeafTile } from '../sim/litter/leafTile'
import { DEEPEST } from '../world/litter'
import { mapOf } from './dataTextures'
import { float } from './glsl'
import { shared } from './shaderKit'

/** Places along each side of the map. It repeats after 32 m, which is more than leaves reach in both directions. */
const SIZE = 64
const PER_TILE = NODES - 1
const STEP = TILE / PER_TILE
/** What a loose leaf hides of the ground on average, square metres, if it is as large as the plan with the most leaves makes them. */
const HIDES = 0.0035
/** So many leaves lie above every place where they are deepest. Weak computers draw fewer, and those are larger, but not as much as it would take. */
export const layersOf = (plan: LeafPlan): number => (mostLeaves(plan) / TILE ** 2) * plan.size ** 2 * HIDES
/** Weak computers leave out the shade between things. Leaves close by are so much brighter without it, and so the ground far away has to be. */
const UNSHADED = 1.3
const wrap = (n: number): number => ((n % SIZE) + SIZE) % SIZE

/**
 * What the ground knows about loose leaves. `away` is 0 where they are drawn, around the player, and 1 where the picture on the ground stands for
 * them. `depth` is a share of the deepest.
 * leavesAway(p): how much that is so at a place. coveredBy(depth): share of the ground that they hide. leavesThere(): their colour.
 * underLeaves(depth): how dark it is between them, 0..1. Needs GLSL_FLOOR.
 */
export const GLSL_UNDER_LEAVES = /* glsl */ `
uniform sampler2D uLitterMap;
uniform vec4 uLitterAround;
uniform vec2 uLitterCover;
float leavesAway(vec2 p){ return smoothstep(0.55, 0.95, distance(p, uLitterAround.xy) / uLitterAround.z); }
float coveredBy(float depth){ return 1.0 - exp(-uLitterCover.x * depth * uLitterAround.w); }
vec3 leavesThere(){ return LOOSE_TONE * uLitterCover.y; }
float underLeaves(float depth){ return smoothstep(0.12, 0.5, depth * uLitterAround.w); }
float looseAt(vec2 p){ return texture2D(uLitterMap, (p.yx / ${float(STEP)} + 0.5) / ${float(SIZE)}).r; }
`

/** How deep leaves lie around the player, as a small texture for the ground below them. */
export class LitterMap {
  private readonly texture = mapOf(new Uint8Array(SIZE * SIZE), SIZE, 'mixed')

  /** `isShaded`: the finished picture has shade between things that are close to each other. */
  constructor(plan: LeafPlan, isShaded: boolean) {
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping
    shared.uLitterMap.value = this.texture
    shared.uLitterCover.value.set(layersOf(plan), isShaded ? 1 : UNSHADED)
  }

  /** All squares in reach: call it when one of them is new. */
  draw(tiles: readonly LeafTile[]): void {
    const { data } = this.texture.image as { data: Uint8Array }
    for (const { i, k, depths } of tiles) for (let a = 0; a < PER_TILE; a++) for (let b = 0; b < PER_TILE; b++) {
      data[wrap(i * PER_TILE + a) * SIZE + wrap(k * PER_TILE + b)] = Math.round((depths[a * NODES + b]! / DEEPEST) * 255)
    }
    this.texture.needsUpdate = true
  }

  /** Where the player is, how far leaves reach, and the share of them that is there in this season. */
  follow(x: number, z: number, reach: number, share: number): void { shared.uLitterAround.value.set(x, z, reach, share) }

  dispose(): void { this.texture.dispose() }
}
