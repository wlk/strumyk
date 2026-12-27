import * as THREE from 'three'
import type { Silt } from '../sim/silt'

/**
 * The silt in the water as a texture for the water surface, cell by cell like the map of the water itself.
 * It is only written again when the cloud has changed, and not at all while the water is clear.
 */
export class SiltMap {
  readonly texture: THREE.DataTexture
  private readonly data: Uint8Array<ArrayBuffer>
  private drawn = { changes: -1, first: -1 }
  /** Whether the map holds anything but clear water. */
  private muddy = false

  constructor(private readonly silt: Silt, private readonly columns: number, private readonly rows: number) {
    this.data = new Uint8Array(columns * rows)
    this.texture = new THREE.DataTexture(this.data, rows, columns, THREE.RedFormat, THREE.UnsignedByteType)
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter
    this.texture.unpackAlignment = 1
    this.texture.needsUpdate = true
  }

  /** `first` is the first column of the grid that the map shows. Says whether any water in the map is muddy. */
  update(first: number): boolean {
    const { silt, data, rows, columns } = this
    if (this.drawn.changes === silt.changes && this.drawn.first === first) return this.muddy
    this.drawn = { changes: silt.changes, first }
    const [from, to] = [Math.max(first, silt.columns.first), Math.min(first + columns - 1, silt.columns.last)]
    if (!this.muddy && to < from) return false
    data.fill(0)
    this.muddy = false
    for (let i = from; i <= to; i++) {
      const [lo, hi] = [silt.lowest(i), silt.highest(i)]
      for (let k = lo; k <= hi; k++) data[(i - first) * rows + k] = Math.round(silt.cloud[i * rows + k]! * 255)
      this.muddy ||= hi >= lo
    }
    this.texture.needsUpdate = true
    return this.muddy
  }

  dispose(): void { this.texture.dispose() }
}
