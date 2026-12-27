import * as THREE from 'three'
import { NODES, TILE, type LeafTile } from '../sim/litter/leafTile'
import { DEEPEST } from '../world/litter'
import { shared } from './shaderKit'

/** Places along each side of the map. It repeats after 32 m, which is more than leaves reach in both directions. */
const SIZE = 64
const PER_TILE = NODES - 1
const STEP = TILE / PER_TILE
const wrap = (n: number): number => ((n % SIZE) + SIZE) % SIZE

/**
 * underLeaves(p): how dark the ground is below the loose leaves around the player, 0..1. Further away the picture on the ground
 * stands for the leaves themselves.
 */
export const GLSL_UNDER_LEAVES = /* glsl */ `
uniform sampler2D uLitterMap;
uniform vec4 uLitterAround;
float underLeaves(vec2 p){
  float near = 1.0 - smoothstep(0.55, 0.95, distance(p, uLitterAround.xy) / uLitterAround.z);
  return near > 0.0 ? near * smoothstep(0.12, 0.5, texture2D(uLitterMap, (p.yx / ${STEP.toFixed(3)} + 0.5) / ${SIZE.toFixed(1)}).r * uLitterAround.w) : 0.0;
}
`

/** How deep leaves lie around the player, as a small texture for the ground below them. */
export class LitterMap {
  private readonly texture = new THREE.DataTexture(new Uint8Array(SIZE * SIZE), SIZE, SIZE, THREE.RedFormat)

  constructor() {
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter
    this.texture.needsUpdate = true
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
