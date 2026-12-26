import { describe, expect, it } from 'vitest'
import { BONES } from '../src/player/skeleton'
import { bodyParts, CLOTH, shadowParts } from '../src/render/bodyShape'
import { surfaceNet, type Surface } from '../src/render/surfaceNets'

/** Every edge belongs to exactly two triangles that run through it in opposite directions. */
const openEdges = ({ index }: Surface): number => {
  const seen = new Map<string, number>()
  for (let i = 0; i < index.length; i += 3) for (let n = 0; n < 3; n++) {
    const [a, b] = [index[i + n]!, index[i + ((n + 1) % 3)]!]
    const key = a < b ? `${a}-${b}` : `${b}-${a}`
    seen.set(key, (seen.get(key) ?? 0) + (a < b ? 1 : -1))
  }
  return [...seen.values()].filter((sum) => sum !== 0).length
}
/** Positive if the triangles face outward. */
const volume = ({ position: p, index }: Surface): number => {
  let sum = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3]
    sum += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) + p[a + 1]! * (p[b + 2]! * p[c]! - p[b]! * p[c + 2]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)
  }
  return sum / 6
}

describe('surface net', () => {
  const ball = surfaceNet((x, y, z) => Math.hypot(x, y, z) - 0.5, { min: [-0.7, -0.7, -0.7], max: [0.7, 0.7, 0.7] }, 0.05)

  it('makes a closed ball of the right size, facing outward', () => {
    expect(openEdges(ball)).toBe(0)
    expect(volume(ball)).toBeGreaterThan(0.5)
    expect(volume(ball)).toBeLessThan((4 / 3) * Math.PI * 0.125)
  })

  it('has smooth normals that point away from the middle', () => {
    for (let i = 0; i < ball.position.length; i += 3) {
      const r = Math.hypot(ball.position[i]!, ball.position[i + 1]!, ball.position[i + 2]!)
      const along = (ball.position[i]! * ball.normal[i]! + ball.position[i + 1]! * ball.normal[i + 1]! + ball.position[i + 2]! * ball.normal[i + 2]!) / r
      expect(along).toBeGreaterThan(0.99)
    }
  })
})

describe('shape of the body', () => {
  const parts = bodyParts()

  it('is closed everywhere and faces outward, also on the mirrored side', () => {
    for (const { surface, cloth } of [...parts, ...shadowParts()]) {
      expect(surface.index.length, `cloth ${cloth}`).toBeGreaterThan(300)
      expect(openEdges(surface), `cloth ${cloth}`).toBe(0)
      expect(volume(surface), `cloth ${cloth}`).toBeGreaterThan(0)
    }
  })

  it('hangs on bones that exist, with shares between 0 and 1', () => {
    const known = new Set<string>(BONES)
    for (const { surface: { position }, follow } of parts) for (let i = 0; i < position.length; i += 3) {
      const [bone, next, share] = follow(position[i]!, position[i + 1]!, position[i + 2]!)
      if (!known.has(bone) || !known.has(next) || !(share >= 0 && share <= 1)) throw new Error(`${bone} ${next} ${share}`)
    }
  })

  it('has two of everything but the jacket, and stays affordable', () => {
    for (const cloth of [CLOTH.trousers, CLOTH.boots, CLOTH.gloves, CLOTH.straps]) expect(parts.filter((part) => part.cloth === cloth)).toHaveLength(2)
    expect(parts.reduce((sum, { surface }) => sum + surface.index.length / 3, 0)).toBeLessThan(70_000)
  })
})
