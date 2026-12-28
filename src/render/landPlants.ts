import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import { createRandom } from '../core/random'
import { Rolling, type AnyRow } from '../core/rolling'
import { fromSandPit } from '../world/land/forms'
import { nicheAt } from '../world/niche'
import { streamDistance, WORLD } from '../world/stream'
import { createPlantMaterial, paletteOf, Patch, scatter, type Accept, type Kind } from './plants'

/** They are drawn in square tiles of this side, metres: larger ones than along the stream, because each kind in a tile costs a draw call. */
const TILE = 32
/** Where the rows of tiles begin and end, metres from the axis of the world. The mountain is on the right bank. */
const ROWS = [[-96, -64], [-64, -32], [-32, 0], [0, 32], [32, 64], [64, 96], [96, 128]] as const
/** Nobody looks for a herb between trees further away than this, metres. Along the stream one sees further. */
const UNTIL = 30
/** Tiles are made and given up a little outside of that, metres. */
const MARGIN = { reach: 2, keep: 20 } as const
/** In the shade of the hills so much is left of what grows in the glades. */
const SHADE = 0.5

interface Sown { readonly kind: Kind; readonly shape: THREE.BufferGeometry; readonly material: THREE.Material; readonly strength: { value: number } }
interface Tile { readonly sown: Sown; readonly patch: Patch }

/** Plants of the shade say themselves how much light they like, and all others would be as dense below the trees as in a glade. */
const inGlades = (accept: Accept): Accept => (x, distance, random) =>
  accept(x, distance, random) && random() < SHADE + (1 - SHADE) * nicheAt(x, distance).light

/** The small plants on the hills and the mountain: the kinds that also grow away from the water, from where `Plants` leaves off. */
export class LandPlants {
  readonly group = new THREE.Group()
  readonly rows: readonly AnyRow[]
  private readonly tiles: readonly Rolling<readonly Tile[]>[]
  private readonly sown: readonly Sown[]

  constructor(kinds: readonly Kind[]) {
    this.sown = kinds.filter(({ onLand }) => onLand).map((kind): Sown => {
      const [shape, strength] = [kind.shape(createRandom(kind.seed)), { value: 0 }]
      return { kind: { ...kind, accept: inGlades(kind.accept) }, shape, strength, material: createPlantMaterial(strength, Math.min(UNTIL, kind.until), paletteOf(shape, kind.hasPictures)) }
    })
    const count = Math.ceil((WORLD.farMaxX - WORLD.farMinX) / TILE)
    this.tiles = ROWS.map((aside, row) => new Rolling<readonly Tile[]>({
      from: WORLD.farMinX, size: TILE, count, aside, reach: UNTIL + MARGIN.reach, keep: UNTIL + MARGIN.keep,
      make: (n) => this.make(WORLD.farMinX + n * TILE, aside[0], n * ROWS.length + row),
      drop: (tile) => { for (const { patch } of tile) { this.group.remove(patch.mesh); patch.dispose() } },
    }))
    this.rows = this.tiles
  }

  /** All kinds on one tile, one after the other. Its number gives it plants of its own. */
  private *make(minX: number, minZ: number, tile: number): Generator<void, readonly Tile[]> {
    const made: Tile[] = []
    for (const sown of this.sown) {
      const { kind, shape, material } = sown
      const random = createRandom(kind.seed * 100_003 + tile)
      // As many places on a square metre as along the stream, and its share of them.
      const tries = (kind.tries / (2 * kind.reach)) * (kind.onLand ?? 0) * TILE * TILE
      const plants = yield* scatter(kind, tries, () => {
        const [x, z] = [minX + random() * TILE, minZ + random() * TILE]
        const distance = streamDistance(x, z)
        return Math.abs(distance) <= kind.reach || fromSandPit(x, z) < 1 ? null : [x, z, distance]
      }, random)
      if (plants.length === 0) continue
      const patch = new Patch(shape, material, plants)
      patch.mesh.name = kind.key
      made.push({ sown, patch })
    }
    for (const { patch } of made) this.group.add(patch.mesh)
    return made
  }

  dispose(): void { for (const { shape, material } of this.sown) { shape.dispose(); material.dispose() } }

  update(env: EnvironmentState): void {
    for (const { kind, strength } of this.sown) strength.value = kind.strength(env)
    for (const row of this.tiles) for (const [n, tile] of row.pieces) for (const { sown: { kind, strength }, patch } of tile) patch.update(strength.value, row.distance(n), kind)
  }
}
