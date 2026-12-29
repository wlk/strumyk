import * as THREE from 'three'
import { Rolling, type AnyRow } from '../core/rolling'
import { CANYON } from '../world/canyon'
import { CLIFF_PIECE, CLIFF_PIECES, makeCliff, type CliffPoints } from '../world/cliffs'
import { WORLD } from '../world/stream'
import { createCliffMaterial } from './cliffMaterial'

/** So many times as wide as those of the ground close by the meshes are, up to which distance, metres. The last ones are seen from afar. */
const LEVELS = [{ wider: 1.1, until: 15 }, { wider: 2.2, until: 40 }, { wider: 5, until: 190 }] as const
/** Pieces are made and given up a little outside of where they are drawn, metres. */
const MARGIN = { reach: 7, keep: 25 } as const
const SIDES = [-1, 1] as const

type Level = Rolling<THREE.Mesh>

const geometryOf = ({ position, normal, rock, index }: CliffPoints): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  geometry.setAttribute('aRock', new THREE.BufferAttribute(rock, 4, true))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  geometry.computeBoundingSphere()
  return geometry
}

/** The level that a piece is drawn with: as fine as its distance asks for, or as fine as there is one. */
const levelOf = (levels: readonly Level[], n: number): number => {
  let coarsest = -1
  for (let i = 0; i < levels.length; i++) {
    const level = levels[i]!
    if (!level.pieces.has(n)) continue
    if (level.distance(n) < LEVELS[i]!.until) return i
    coarsest = i
  }
  return coarsest
}

/** The walls of the canyon, each piece with as many points as its distance asks for. */
export class Cliffs {
  readonly group = new THREE.Group()
  /** What there is to make while the player walks, the coarse pieces first: they cost little, and without them one could look into the rock. */
  readonly rows: readonly AnyRow[]
  /** For each wall one of these for every level, the finest first. */
  private readonly walls: readonly (readonly Level[])[]
  private readonly material = createCliffMaterial()

  /** `cell`: how wide the meshes of the ground are, metres. */
  constructor(cell: number) {
    this.walls = SIDES.map((side) => LEVELS.map(({ wider, until }): Level => new Rolling<THREE.Mesh>({
      from: CANYON.from, size: CLIFF_PIECE, count: CLIFF_PIECES, aside: side < 0 ? [-WORLD.halfZ, 0] : [0, WORLD.halfZ], reach: until + MARGIN.reach, keep: until + MARGIN.keep,
      make: (n) => this.make(n, side, cell * wider),
      drop: (piece) => this.drop(piece),
    })))
    this.rows = LEVELS.map((_, n) => LEVELS.length - 1 - n).flatMap((level) => this.walls.map((levels) => levels[level]!))
  }

  private *make(n: number, side: -1 | 1, cell: number): Generator<void, THREE.Mesh> {
    const piece = new THREE.Mesh(geometryOf(yield* makeCliff(n, side, cell)), this.material)
    piece.castShadow = piece.receiveShadow = true
    piece.visible = false
    this.group.add(piece)
    return piece
  }

  private drop(piece: THREE.Mesh): void {
    this.group.remove(piece)
    piece.geometry.dispose()
  }

  /** Every piece is drawn once: as finely as its distance asks for, or as finely as there is one. */
  update(): void {
    for (const levels of this.walls) for (let i = 0; i < levels.length; i++) for (const [n, piece] of levels[i]!.pieces) piece.visible = levelOf(levels, n) === i
  }

  dispose(): void { this.material.dispose() }
}
