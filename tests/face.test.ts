import { describe, expect, it } from 'vitest'
import { faceOf } from '../src/player/face'

describe('faces of other walkers', () => {
  const faces = Array.from({ length: 40 }, (_, id) => faceOf(id))

  it('differ between any four walkers that share a forest, already by the hat', () => {
    faces.slice(3).forEach((face, n) => {
      const room = [...faces.slice(n, n + 3), face]
      expect(new Set(room.map(({ hat }) => hat.join())).size).toBe(4)
      expect(new Set(room.map(({ skin, hair, eyes }) => [skin, hair, eyes].join())).size).toBe(4)
    })
  })

  it('are the same on every computer, also for numbers that nobody expects', () => {
    expect(faceOf(3)).toEqual(faceOf(3))
    for (const id of [-1, 2 ** 40, 0.5, Number.NaN]) for (const tint of Object.values(faceOf(id))) expect(tint).toHaveLength(3)
  })

  it('have colours that light can fall on', () => {
    for (const face of faces) for (const tint of Object.values(face)) for (const part of tint) { expect(part).toBeGreaterThan(0.01); expect(part).toBeLessThan(0.8) }
  })
})
