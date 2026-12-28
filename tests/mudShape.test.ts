import { describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { CHUNK, chunksOf, cornerOf, mudShape, mudSurface } from '../src/render/mud/mudShape'
import { sizeOf, type Lump } from '../src/world/daub'

const LOAD = 0.017
const lump = (x: number, y: number, z: number, volume = LOAD): Lump => ({ at: vec3(x, y, z), out: vec3(0, 0, 1), volume })
const CORNER = vec3(0, 0, 0)
const { wide, thick } = sizeOf({ volume: LOAD })

describe('the shape of mud', () => {
  it('is as large as the lump: wide along what it lies on, and flat away from it', () => {
    const m = CHUNK / 2
    const shape = mudShape(CORNER, [lump(m, m, m)])
    expect(shape(m, m, m)).toBeLessThan(0)
    expect(shape(m + wide * 0.8, m, m)).toBeLessThan(0)
    expect(shape(m, m + wide * 1.2, m)).toBeGreaterThan(0)
    expect(shape(m, m, m + thick * 0.5)).toBeLessThan(0)
    expect(shape(m, m, m + thick * 1.6)).toBeGreaterThan(0)
  })

  it('two lumps side by side leave no gap', () => {
    const m = CHUNK / 2
    expect(mudShape(CORNER, [lump(m - wide * 0.85, m, m), lump(m + wide * 0.85, m, m)])(m, m, m)).toBeLessThan(0)
  })

  it('goes on in the next cube without a gap', () => {
    // On the border between two cubes, which hear of the lumps in different order.
    const lumps = [lump(CHUNK, CHUNK / 2, CHUNK / 2), lump(CHUNK + 0.1, CHUNK / 2 + 0.2, CHUNK / 2)]
    const pointsAtBorder = (key: `${number}:${number}:${number}`, order: readonly Lump[]): ReadonlySet<string> => {
      const surface = mudSurface(key, order)!
      const corner = cornerOf(key)
      return new Set(Array.from({ length: surface.position.length / 3 }, (_, n) => [corner.x + surface.position[n * 3]!, corner.y + surface.position[n * 3 + 1]!, corner.z + surface.position[n * 3 + 2]!])
        .filter(([x]) => Math.abs(x! - CHUNK) < 0.04).map((at) => at.map((value) => value!.toFixed(3)).join()))
    }
    expect(lumps.flatMap(chunksOf)).toEqual(expect.arrayContaining(['0:0:0', '1:0:0']))
    const [left, right] = [pointsAtBorder('0:0:0', lumps), pointsAtBorder('1:0:0', [...lumps].reverse())]
    expect([...left].filter((point) => right.has(point)).length).toBeGreaterThan(20)
  })

  it('there is nothing where no lump is', () => {
    expect(mudSurface('5:5:5', [lump(0, 0, 0)])).toBeNull()
  })

  it('is made fast enough to happen between two pictures', () => {
    const wall = Array.from({ length: 24 }, (_, n) => lump(0.1 + (n % 6) * 0.12, 0.1 + Math.floor(n / 6) * 0.2, 0.4))
    mudSurface('0:0:0', wall)
    const start = performance.now()
    for (let n = 0; n < 10; n++) mudSurface('0:0:0', wall)
    // About 3 ms on a computer that has nothing else to do. The limit is for busy ones.
    expect((performance.now() - start) / 10).toBeLessThan(80)
  })
})
