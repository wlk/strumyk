import * as THREE from 'three'
import { Rolling } from '../core/rolling'
import { levelAt, LEVELS, stripIndex } from '../world/gridLevels'
import { makeStrip, terrainGrid, type StripPoints, type TerrainGrid } from '../world/terrainStrips'
import type { TreeIndex } from '../world/woods'
import { createTerrainDepthMaterial, createTerrainMaterial } from './terrainMaterial'

/** From here on only every 4th point is used, and coarse strips will do. */
const FAR = LEVELS.at(-1)!
/** Strips are made and given up a little outside of what can be seen of them, metres. */
const FINE = { reach: FAR + 12, keep: FAR + 40 } as const
const COARSE = { reach: 195, keep: 225 } as const

interface Strip { readonly mesh: THREE.Mesh; readonly rows: number; readonly columns: number; readonly even: readonly [number, number] }

const geometryOf = ({ position, normal, mask, cover, shade, level }: StripPoints): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  geometry.setAttribute('aMask', new THREE.BufferAttribute(mask, 4, true))
  geometry.setAttribute('aCover', new THREE.BufferAttribute(cover, 4, true))
  geometry.setAttribute('aShade', new THREE.BufferAttribute(shade, 1))
  geometry.setAttribute('aLevel', new THREE.BufferAttribute(level, 1))
  geometry.computeBoundingSphere()
  return geometry
}

/** The ground in strips across the stream, made while the player walks. Far strips are drawn with fewer points. */
export class Terrain {
  readonly group = new THREE.Group()
  /** Rows of pieces to work on, the more important one first. */
  readonly rows: readonly [Rolling<Strip>, Rolling<Strip>]
  private readonly grid: TerrainGrid
  private readonly material = createTerrainMaterial()
  private readonly depthMaterial = createTerrainDepthMaterial()
  private readonly indices = new Map<string, THREE.BufferAttribute>()

  constructor(private readonly trees: TreeIndex, cell: number) {
    this.grid = terrainGrid(cell)
    const { from, length: size, strips: count } = this.grid
    const row = (reach: { readonly reach: number; readonly keep: number }, coarse: boolean) =>
      new Rolling<Strip>({ from, size, count, ...reach, make: (n) => this.make(n, coarse), drop: ({ mesh }) => this.drop(mesh) })
    this.rows = [row(FINE, false), row(COARSE, true)]
  }

  private *make(n: number, coarse: boolean): Generator<void, Strip> {
    const points = yield* makeStrip(this.grid, this.trees, n, coarse)
    const mesh = new THREE.Mesh(geometryOf(points), this.material)
    mesh.receiveShadow = mesh.castShadow = true
    mesh.customDepthMaterial = this.depthMaterial
    mesh.visible = false
    this.group.add(mesh)
    return { mesh, rows: points.rows, columns: points.columns, even: points.even }
  }

  private drop(mesh: THREE.Mesh): void {
    this.group.remove(mesh)
    // The lists of triangles are shared with other strips.
    mesh.geometry.setIndex(null)
    mesh.geometry.dispose()
  }

  /** What the strips share. */
  dispose(): void { this.material.dispose(); this.depthMaterial.dispose() }

  /** Choose how finely each strip is drawn. */
  update(): void {
    const [fine, coarse] = this.rows
    const last = LEVELS.length
    const levelOf = (n: number): number => (fine.pieces.has(n) ? levelAt(fine.distance(n)) : last)
    for (const [n, { mesh, rows, columns, even }] of fine.pieces) {
      const level = levelOf(n)
      mesh.visible = level < last || !coarse.pieces.has(n)
      if (mesh.visible) mesh.geometry.setIndex(this.indexFor(rows, columns, even, level, Math.max(level, levelOf(n - 1)), Math.max(level, levelOf(n + 1))))
    }
    // Every point of these is used, which is the last level of the fine ones.
    for (const [n, { mesh, rows, columns, even }] of coarse.pieces) {
      mesh.visible = levelOf(n) === last
      if (mesh.visible && !mesh.geometry.index) mesh.geometry.setIndex(this.indexFor(rows, columns, even, 0, 0, 0))
    }
  }

  private indexFor(rows: number, columns: number, even: readonly [number, number], level: number, before: number, after: number): THREE.BufferAttribute {
    const key = `${rows}:${level}${before}${after}`
    const known = this.indices.get(key)
    if (known) return known
    const made = new THREE.BufferAttribute(stripIndex({ rows, columns, even, level, before, after }), 1)
    this.indices.set(key, made)
    return made
  }
}
