import * as THREE from 'three'
import { Rolling } from '../core/rolling'
import { stripIndex } from '../world/gridLevels'
import { LAND_LEVELS, LAND_ROWS, LAND_TILE, makeLandTile } from '../world/land/tiles'
import { WORLD } from '../world/stream'
import type { StripPoints } from '../world/terrainStrips'
import type { TreeIndex } from '../world/woods'
import { fixedInPlace } from './geometry'
import { stripGeometry } from './terrainGeometry'

/** Tiles are made and given up a little outside of where they are drawn, metres. */
const MARGIN = { reach: 8, keep: 40 } as const
/** Coarser tiles than these are too far away for the shadow of the sun, by their number in `LAND_LEVELS`. */
const LAST_SHADOW = 1

type Level = Rolling<THREE.Mesh>

/** The land beside the strips along the stream: rows of square tiles, each with as many points as its distance asks for. */
export class LandMesh {
  readonly group = new THREE.Group()
  /** For every row of tiles one of these for each level, the finest first. */
  private readonly rows: readonly (readonly Level[])[]
  private readonly indices = new Map<number, THREE.BufferAttribute>()

  constructor(private readonly trees: TreeIndex, private readonly material: THREE.Material, private readonly depthMaterial: THREE.Material) {
    const [from, count] = [WORLD.farMinX, Math.ceil((WORLD.farMaxX - WORLD.farMinX) / LAND_TILE)]
    this.rows = LAND_ROWS.map((aside) => LAND_LEVELS.map(({ mesh, until }, level): Level => new Rolling<THREE.Mesh>({
      from, size: LAND_TILE, count, aside, reach: until + MARGIN.reach, keep: until + MARGIN.keep,
      make: (n) => this.make(makeLandTile(this.trees, from + n * LAND_TILE, aside[0], mesh), level),
      drop: (tile) => this.drop(tile),
    })))
  }

  /** What there is to make, the coarse tiles before the fine ones: they cost little, and without them there would be holes. */
  get making(): readonly Level[] { return LAND_LEVELS.map((_, n) => LAND_LEVELS.length - 1 - n).flatMap((level) => this.rows.map((levels) => levels[level]!)) }

  private *make(work: Generator<void, StripPoints>, level: number): Generator<void, THREE.Mesh> {
    const points = yield* work
    const tile = new THREE.Mesh(stripGeometry(points), this.material)
    tile.geometry.setIndex(this.indexFor(points))
    tile.receiveShadow = true
    tile.castShadow = level <= LAST_SHADOW
    tile.customDepthMaterial = this.depthMaterial
    tile.visible = false
    this.group.add(fixedInPlace(tile))
    return tile
  }

  private drop(tile: THREE.Mesh): void {
    this.group.remove(tile)
    // The lists of triangles are shared with other tiles.
    tile.geometry.setIndex(null)
    tile.geometry.dispose()
  }

  /** Every tile is drawn once: as finely as its distance asks for, or as finely as there is one. */
  update(): void {
    for (const levels of this.rows) {
      const levelOf = (n: number): number => {
        const wanted = levels.findIndex((level, i) => level.pieces.has(n) && level.distance(n) < LAND_LEVELS[i]!.until)
        return wanted >= 0 ? wanted : levels.findLastIndex((level) => level.pieces.has(n))
      }
      levels.forEach((level, i) => { for (const [n, tile] of level.pieces) tile.visible = levelOf(n) === i })
    }
  }

  private indexFor({ rows, columns, even }: StripPoints): THREE.BufferAttribute {
    const known = this.indices.get(rows)
    if (known) return known
    const made = new THREE.BufferAttribute(stripIndex({ rows, columns, even, level: 0, before: 0, after: 0 }), 1)
    this.indices.set(rows, made)
    return made
  }
}
