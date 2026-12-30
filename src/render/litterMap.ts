import * as THREE from 'three'
import { NODES, TILE, type LeafTile } from '../sim/litter/leafTile'
import { DEEPEST } from '../world/litter'
import { mapOf } from './dataTextures'
import { float } from './glsl'
import { shared } from './shaderKit'

/** Places along each side of the map. It repeats after 32 m, which is more than leaves reach in both directions. */
const SIZE = 64
const PER_TILE = NODES - 1
const STEP = TILE / PER_TILE
/** Where they lie deepest there are so many leaves above every place. */
const LAYERS = 2.5
const wrap = (n: number): number => ((n % SIZE) + SIZE) % SIZE

/**
 * What the ground knows about loose leaves. `away` is 0 where they are drawn, around the player, and 1 where the picture on the ground stands for
 * them. `depth` is a share of the deepest.
 * leavesAway(p): how much that is so at a place. coveredBy(depth): share of the ground that they hide. underLeaves(depth): how dark it is
 * between them, 0..1.
 */
export const GLSL_UNDER_LEAVES = /* glsl */ `
uniform sampler2D uLitterMap;
uniform vec4 uLitterAround;
float leavesAway(vec2 p){ return smoothstep(0.55, 0.95, distance(p, uLitterAround.xy) / uLitterAround.z); }
float coveredBy(float depth){ return 1.0 - exp(-${float(LAYERS)} * depth * uLitterAround.w); }
float underLeaves(float depth){ return smoothstep(0.12, 0.5, depth * uLitterAround.w); }
float looseAt(vec2 p){ return texture2D(uLitterMap, (p.yx / ${float(STEP)} + 0.5) / ${float(SIZE)}).r; }
`

/** How deep leaves lie around the player, as a small texture for the ground below them. */
export class LitterMap {
  private readonly texture = mapOf(new Uint8Array(SIZE * SIZE), SIZE, 'mixed')

  constructor() {
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping
    shared.uLitterMap.value = this.texture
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
