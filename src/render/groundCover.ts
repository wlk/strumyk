import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import { fbm2 } from '../core/noise'
import type { AnyRow } from '../core/rolling'
import { fenWeight, gorgeWeight, halfWidth, meadowWeight, pondWeight, ravineWeight } from '../world/stream'
import { LandPlants } from './landPlants'
import { LooseLeaves } from './looseLeaves'
import { Plants, type Kind } from './plants'
import { anemone, fern, grass, herb, meadowFlower, meadowGrass, reeds, rushes } from './plantShapes'
import { undergrowth } from './undergrowth'

/** Half width of the water from which on a place counts as a lake. */
const LAKE = 5

/** `amount` 1 is the density for the best quality. */
export const kindsOfPlants = (amount: number): readonly Kind[] => [
  { key: 'herb', onLand: 0.27, shape: herb, strength: ({ herbs }) => herbs, tries: 190 * amount, seed: 5, scale: [0.7, 1.7], reach: 10, until: 70,
    accept: (x, d, r) => fbm2(x * 0.35 + 9, d * 0.35, 3) + r() * 0.2 > 0.12 },
  { key: 'grass', onLand: 0.15, shape: grass, strength: ({ herbs }) => herbs * 1.1, tries: 127 * amount, seed: 6, scale: [0.6, 1.3], reach: 10, until: 70,
    accept: (x, d, r) => fbm2(x * 0.3, d * 0.3 + 40, 3) + r() * 0.15 > 0.16 },
  { key: 'flower', onLand: 0.34, shape: anemone, strength: ({ flowers }) => flowers, tries: 106 * amount, seed: 7, scale: [0.8, 1.3], reach: 9, until: 70,
    accept: (x, d, r) => meadowWeight(x) < r() && fbm2(x * 0.28 + 70, d * 0.28, 3) + r() * 0.12 > 0.14 },
  { key: 'fern', onLand: 0.5, shape: fern, strength: ({ herbs, snowCover }) => 0.75 + herbs * 0.5 - snowCover * 0.6, tries: 15, seed: 8, scale: [0.7, 1.45], reach: 6, until: 90,
    accept: (x, d, r) => Math.max(ravineWeight(x) * (0.05 + gorgeWeight(x) * 0.35), fenWeight(x) * 0.5) > r() * (Math.abs(d) < 5 ? 1 : 1.6) },
  { key: 'rushes', shape: rushes, strength: ({ snowCover }) => 1.2 - snowCover * 0.25, tries: 90 * amount, seed: 9, scale: [0.6, 1.15], reach: 11, wading: 0.9, until: 110,
    accept: (x, d, r) => pondWeight(x) > 0.25 && Math.abs(Math.abs(d) - halfWidth(x)) < 0.9 && fbm2(x * 0.4, d * 0.2 + 5, 2) + r() * 0.3 > 0.05 },
  { key: 'reeds', shape: reeds, strength: ({ snowCover }) => 1.1 - snowCover * 0.2, tries: 60 * amount, seed: 10, scale: [0.75, 1.1], reach: 13, wading: 2.2, until: 150,
    accept: (x, d, r) => halfWidth(x) > LAKE && Math.abs(Math.abs(d) - halfWidth(x) + 0.6) < 1.6 && fbm2(x * 0.16 + 3, d * 0.1 + 15, 2) + r() * 0.15 > 0.08 },
  { key: 'meadow-grass', onLand: 0.5, shape: meadowGrass, strength: ({ herbs, snowCover }) => 0.45 + herbs * 0.6 - snowCover * 0.3, tries: 330 * amount, seed: 11, scale: [0.5, 1.15], reach: 26, until: 85, thin: 0.55,
    accept: (x, d, r) => meadowWeight(x) * (1.05 - Math.abs(d) / 40) > r() && fbm2(x * 0.2 + 5, d * 0.2 + 60, 2) + r() * 0.5 > 0 },
  ...([3, 4] as const).map((tone, n): Kind => ({
    key: `meadow-flower-${tone}`, shape: meadowFlower(tone), strength: ({ herbs, flowers }) => Math.max(flowers, herbs - 0.45), tries: 26 * amount, seed: 12 + n, scale: [0.7, 1.2], reach: 18, until: 60,
    accept: (x, d, r) => meadowWeight(x) > r() && fbm2(x * 0.24 + n * 31, d * 0.24 + 90, 2) + r() * 0.2 > 0.12,
  })),
  ...undergrowth(amount),
]

/** Everything small that covers the forest floor around the player. */
export class GroundCover {
  /** What stands in the water, and is seen in it. */
  readonly waterside = new THREE.Group()
  readonly inland = new THREE.Group()
  readonly rows: readonly AnyRow[]
  private readonly leaves: LooseLeaves
  private readonly plants: readonly Plants[]
  private readonly land: LandPlants

  /** Within `reach` of the player `LitterView` draws the leaves. */
  constructor(texture: THREE.Texture, density: number, reach: number) {
    this.leaves = new LooseLeaves(texture, density, reach)
    const kinds = kindsOfPlants(Math.min(1, density / 30))
    this.plants = kinds.map((kind) => {
      const plants = new Plants(kind)
      ;(kind.wading ? this.waterside : this.inland).add(plants.group)
      return plants
    })
    this.land = new LandPlants(kinds)
    this.rows = [...this.leaves.rows, ...this.plants.map(({ row }) => row), ...this.land.rows]
    this.inland.add(this.leaves.group, this.land.group)
  }

  /** What the strips share; it is not in the scene where no strip is. */
  dispose(): void { for (const part of [this.leaves, ...this.plants, this.land]) part.dispose() }

  update(env: EnvironmentState): void {
    this.leaves.update(env.snowCover)
    for (const plants of this.plants) plants.update(env)
    this.land.update(env)
  }
}
