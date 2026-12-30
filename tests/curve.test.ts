import { describe, expect, it } from 'vitest'
import { inParts, smoothLine } from '../src/core/curve'

describe('a line in parts', () => {
  it('has its two ends and the places between them, evenly', () => {
    expect(inParts(4, (t) => t)).toEqual([0, 0.25, 0.5, 0.75, 1])
    expect(inParts(3, (_, n) => n)).toEqual([0, 1, 2, 3])
  })
})

describe('a smooth line', () => {
  it('goes through all of its corners', () => {
    const corners = [[0, 0], [1, 3], [4, 2], [5, -1]] as const
    const line = smoothLine(corners, 5)
    corners.forEach((corner, n) => expect(line[n * 5]).toEqual(corner))
    expect(line).toHaveLength(16)
  })
})
