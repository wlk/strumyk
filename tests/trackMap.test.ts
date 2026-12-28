import { describe, expect, it } from 'vitest'
import { layTracks, PRINT_REACH, TRACK_CELLS, tracksAt } from '../src/render/trackMap'
import { TRACKS, type Trail } from '../src/world/animalTracks'

const PRINT = { x: 0, z: 0, yaw: 0, side: 'left', size: 1, depth: 0.03, age: 0 } as const
const trail = (count: number, x: number): Trail => ({ kind: 'deer', prints: Array.from({ length: count }, (_, n) => ({ ...PRINT, x: x + n * 0.001 })) })

describe('the map of the prints of animals', () => {
  const map = layTracks(TRACKS)

  it('names every print wherever it shows', () => {
    let number = 0
    for (const { kind, prints } of TRACKS) for (const { x, z, size } of prints) {
      number++
      const reach = PRINT_REACH[kind] * size
      for (let u = -1; u <= 1; u += 0.25) for (let v = -1; v <= 1; v += 0.25) {
        if (Math.hypot(u, v) <= 1) expect(tracksAt(map, x + u * reach, z + v * reach)).toContain(number)
      }
    }
  })

  it('finds nothing where no animal was', () => {
    const { x, z } = TRACKS[0]!.prints[0]!
    expect(tracksAt(map, x, z + 5)).toEqual([])
  })

  it('leaves a print out that finds no room, instead of drawing a part of it', () => {
    const { each } = TRACK_CELLS
    const crowded = layTracks([trail(each + 2, 3)])
    expect(tracksAt(crowded, 3, 0)).toEqual(Array.from({ length: each }, (_, n) => n + 1))
    const beside = layTracks([trail(each, 3), trail(1, 3.05)])
    expect(tracksAt(beside, 3.05 + PRINT_REACH.deer * 0.9, 0)).not.toContain(each + 1)
  })
})
