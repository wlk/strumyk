import * as THREE from 'three'
import type { Daub } from '../../world/daub'
import type { MudRoof } from '../../world/mudRoof'
import { shared } from '../shaderKit'

/** The map covers so many cells on each side, of so many metres. */
const CELLS = 96
const CELL = 0.1
const SIZE = CELLS * CELL
/** It moves when the camera is further than this from its middle, metres. */
const FAR = 1.2
/** Where only the sky is above: lower than any ground. */
const OPEN = -1000

/** roofAt(p): how high mud lies at world x, z. Drops of rain and flakes below that are not drawn. */
export const GLSL_ROOF = /* glsl */ `
uniform highp sampler2D uRoofMap;
uniform vec2 uRoofCorner;
float roofAt(vec2 p){
  ivec2 cell = ivec2(floor((p - uRoofCorner) * ${(1 / CELL).toFixed(1)}));
  if (min(cell.x, cell.y) < 0 || max(cell.x, cell.y) >= ${CELLS}) return ${OPEN.toFixed(1)};
  return texelFetch(uRoofMap, cell, 0).r;
}
`

/** The mud above the surroundings of the camera, for the rain. */
export class RoofMap {
  private readonly heights = new Float32Array(CELLS * CELLS).fill(OPEN)
  private readonly texture = new THREE.DataTexture(this.heights, CELLS, CELLS, THREE.RedFormat, THREE.FloatType)
  private middle: { readonly x: number; readonly z: number } | null = null
  private readonly unsubscribe: () => void

  constructor(private readonly daub: Daub, private readonly roof: MudRoof) {
    this.texture.needsUpdate = true
    shared.uRoofMap.value = this.texture
    this.unsubscribe = daub.onChange(() => { this.middle = null })
  }

  update(x: number, z: number): void {
    if (this.middle && Math.hypot(this.middle.x - x, this.middle.z - z) < FAR) return
    this.middle = { x, z }
    const corner = { x: x - SIZE / 2, z: z - SIZE / 2 }
    shared.uRoofCorner.value.set(corner.x, corner.z)
    const isBare = this.daub.count === 0
    for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
      this.heights[i + CELLS * j] = isBare ? OPEN : Math.max(OPEN, this.roof.heightAt(corner.x + (i + 0.5) * CELL, corner.z + (j + 0.5) * CELL))
    }
    this.texture.needsUpdate = true
  }

  dispose(): void {
    this.unsubscribe()
    this.texture.dispose()
  }
}
