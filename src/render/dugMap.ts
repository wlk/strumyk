import * as THREE from 'three'
import type { Ground } from '../world/ground'
import { shared } from './shaderKit'

/** Columns of the ground grid in the texture, 205 m. The player stays in the middle half. */
const WINDOW = 2048

/** The dug ground as a texture: terrain, leaves, plants and water all read it. Covers the surroundings of the player. */
export class DugMap {
  private readonly texture: THREE.DataTexture
  private readonly columns: number
  private first = -1
  private readonly unsubscribe: () => void

  constructor(private readonly ground: Ground) {
    this.columns = Math.min(WINDOW, ground.nx)
    this.texture = new THREE.DataTexture(this.part(0), ground.nz, this.columns, THREE.RedFormat, THREE.FloatType)
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter
    this.unsubscribe = ground.onChange(() => { this.texture.needsUpdate = true })
    shared.uDugMap.value = this.texture
  }

  /** The texture reads the numbers of the ground itself, nothing is copied. */
  private part(first: number): Float32Array<ArrayBuffer> {
    const { change, nz } = this.ground
    return change.subarray(first * nz, (first + this.columns) * nz) as Float32Array<ArrayBuffer>
  }

  follow(x: number): void {
    const { ground, columns } = this
    const middle = Math.round((x - ground.minX) / ground.cell)
    if (this.first >= 0 && Math.abs(middle - this.first - columns / 2) < columns / 4) return
    const first = Math.max(0, Math.min(ground.nx - columns, middle - columns / 2))
    if (first === this.first) return
    this.first = first
    this.texture.image = { data: this.part(first), width: ground.nz, height: columns }
    this.texture.needsUpdate = true
    shared.uDugRect.value.set(ground.minX + first * ground.cell, ground.minZ, columns * ground.cell, ground.nz * ground.cell)
  }

  dispose(): void {
    this.unsubscribe()
    this.texture.dispose()
  }
}
