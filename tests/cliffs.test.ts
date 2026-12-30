import { describe, expect, it } from 'vitest'
import { CANYON, intoRock, wallHeight, wallRun, zInRock } from '../src/world/canyon'
import { CLIFF_PIECE, CLIFF_PIECES, cliffRows, makeCliff, type CliffPoints } from '../src/world/cliffs'
import { drawnHeight, terrainHeight } from '../src/world/terrain'

/** The rock that is drawn in front of the walls of the canyon. */

/** Metres between two points, about as on medium quality. */
const CELL = 0.4
/** Everything is made at once here. The game makes one row after the other. */
const whole = (n: number, side: -1 | 1, cell = CELL): CliffPoints => {
  const making = makeCliff(n, side, cell)
  for (;;) {
    const { done, value } = making.next()
    if (done) return value as CliffPoints
  }
}
const SIDES = [-1, 1] as const
const skins = SIDES.flatMap((side) => Array.from({ length: CLIFF_PIECES }, (_, n) => ({ side, n, skin: whole(n, side) })))
/** Walls lower than this belong to the gates, where the rock sinks into the ground, metres. */
const HIGH = 3.5
const pointOf = ({ position }: CliffPoints, at: number) => ({ x: position[at * 3]!, y: position[at * 3 + 1]!, z: position[at * 3 + 2]! })
/** All points but the outermost columns and the lowest row, which turn into the rock. */
const facing = ({ rows, columns }: CliffPoints): readonly number[] =>
  Array.from({ length: (rows - 1) * (columns - 2) }, (_, k) => (1 + Math.floor(k / (columns - 2))) * columns + 1 + (k % (columns - 2)))

describe('the rock of the canyon', () => {
  it('is whole numbers everywhere, and its corners can be counted by a small graphics card', () => {
    for (const { skin } of skins) {
      for (const values of [skin.position, skin.normal]) expect(values.every(Number.isFinite)).toBe(true)
      expect(skin.rows * skin.columns).toBeLessThan(65536)
      expect(Math.max(...skin.index)).toBe(skin.rows * skin.columns - 1)
    }
    expect(cliffRows(CELL / 2).length).toBeGreaterThan(1.6 * cliffRows(CELL).length)
  })

  it('stays close to the wall on which somebody stands and which stops them', () => {
    let [most, least] = [-Infinity, Infinity]
    for (const { side, skin } of skins) {
      for (const at of facing(skin)) {
        const { x, y, z } = pointOf(skin, at)
        if (wallHeight(x, side) < HIGH || y < terrainHeight(x, zInRock(x, side, 0)) + 0.3) continue
        // The way to the nearest bit of ground, straight across the wall.
        let away = Infinity
        for (let behind = -0.8; behind < 0.8; behind += 0.01) away = Math.min(away, Math.hypot(behind, y - terrainHeight(x, z + side * behind)))
        // Grooves are deeper than the wall, and beds stand out of it.
        const signed = terrainHeight(x, z) > y ? -away : away
        most = Math.max(most, signed)
        least = Math.min(least, signed)
      }
    }
    expect(most).toBeLessThan(0.45)
    expect(least).toBeGreaterThan(-0.6)
  })

  it('hides the ground that is drawn behind it', () => {
    const [hidden, all] = skins.flatMap(({ side, skin }) => facing(skin).map((at) => ({ side, ...pointOf(skin, at) })))
      .filter(({ side, x, y, z }) => wallHeight(x, side) > HIGH && intoRock(x, z) < wallRun(x, side) - 0.1 && y > terrainHeight(x, zInRock(x, side, 0)) + 0.3)
      .reduce(([out, count], { x, y, z }) => [out + (drawnHeight(x, z) < y ? 1 : 0), count + 1], [0, 0])
    expect(all!).toBeGreaterThan(5000)
    expect(hidden! / all!).toBeGreaterThan(0.99)
  })

  it('is even at the edge, where somebody stands on it', () => {
    const off = skins.flatMap(({ side, skin }) => facing(skin).map((at) => ({ side, ...pointOf(skin, at) })))
      .filter(({ side, x, z }) => wallHeight(x, side) > HIGH && intoRock(x, z) > wallRun(x, side) - 0.01 && intoRock(x, z) < wallRun(x, side) + 0.8)
      .map(({ x, y, z }) => Math.abs(y - terrainHeight(x, z)))
    expect(off.length).toBeGreaterThan(100)
    expect(off.filter((away) => away > 0.05).length / off.length).toBeLessThan(0.01)
  })

  it('looks outward: toward the stream on the walls, and up on top', () => {
    for (const { side, skin } of skins) {
      let [outward, all] = [0, 0]
      for (const at of facing(skin)) {
        const { x } = pointOf(skin, at)
        if (wallHeight(x, side) < HIGH) continue
        const [, up, across] = [0, 1, 2].map((k) => skin.normal[at * 3 + k]!) as [number, number, number]
        all++
        if (-side * across + Math.max(0, up) > 0.2) outward++
      }
      if (all > 0) expect(outward / all, `side ${side}`).toBeGreaterThan(0.95)
      // The triangles are seen from the same side as the light.
      const { index, position, normal } = skin
      const inner = new Set(facing(skin))
      let [same, triangles] = [0, 0]
      for (let t = 0; t < index.length; t += 3) {
        const [a, b, c] = [index[t]!, index[t + 1]!, index[t + 2]!]
        const edge = (from: number, to: number): readonly number[] => [0, 1, 2].map((k) => position[to * 3 + k]! - position[from * 3 + k]!)
        const [[ux, uy, uz], [vx, vy, vz]] = [edge(a, b), edge(a, c)] as unknown as [[number, number, number], [number, number, number]]
        const face = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
        const size = Math.hypot(...face)
        if (size < 1e-3 || ![a, b, c].every((at) => inner.has(at))) continue
        triangles++
        if (face.reduce((sum, v, k) => sum + v * normal[a * 3 + k]!, 0) / size > 0) same++
      }
      // Only the lips of deep grooves turn away.
      expect(same / triangles).toBeGreaterThan(0.98)
    }
  })

  it('has no gap between two pieces, not between a coarse one and a fine one either', () => {
    for (const side of SIDES) {
      for (let n = 0; n + 1 < CLIFF_PIECES; n++) {
        const [coarse, fine] = [whole(n, side, 0.55), whole(n + 1, side, CELL)]
        const x = CANYON.from + (n + 1) * CLIFF_PIECE
        // The last line of the one and the first of the other are at the same place along the stream.
        const lineOf = (skin: CliffPoints, column: number) => Array.from({ length: skin.rows - 1 }, (_, r) => pointOf(skin, (r + 1) * skin.columns + column))
        const [end, begin] = [lineOf(coarse, coarse.columns - 2), lineOf(fine, 1)]
        for (const line of [end, begin]) for (const point of line) expect(point.x).toBeCloseTo(x, 3)
        // Behind both there is a hem that turns into the rock.
        for (const [skin, column] of [[coarse, coarse.columns - 1], [fine, 0]] as const) {
          const [hem, edge] = [lineOf(skin, column), lineOf(skin, column === 0 ? 1 : column - 1)]
          hem.forEach(({ z, y }, r) => expect(side * (z - edge[r]!.z) + (edge[r]!.y - y)).toBeGreaterThan(0.2))
        }
      }
    }
  })
})
