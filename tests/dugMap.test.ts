import { describe, expect, it } from 'vitest'
import { DugMap } from '../src/render/dugMap'
import { Ground } from '../src/world/ground'

const PICTURE = 1 / 60
/** A stretch of the stream, a player who stands in it, and the map as the shaders read it. */
const scene = (dugBefore = false) => {
  const ground = new Ground({ minX: 40, maxX: 60 })
  if (dugBefore) ground.dig(50, 4)
  const map = new DugMap(ground)
  map.follow(50)
  const at = (x: number, z: number): number => map.texels[Math.floor((x - ground.minX) / ground.cell) * ground.nz + Math.floor((z - ground.minZ) / ground.cell)]!
  const isThere = (x: number, z: number): number => ground.change[Math.floor((x - ground.minX) / ground.cell) * ground.nz + Math.floor((z - ground.minZ) / ground.cell)]!
  const draw = (seconds: number): void => { for (let t = 0; t < seconds - 1e-9; t += PICTURE) { map.update(PICTURE); map.texture.onUpdate?.(map.texture) } }
  return { ground, map, at, isThere, draw }
}

describe('the dug ground as the picture shows it', () => {
  it('shows from the beginning what an earlier walk has left', () => {
    const { at, isThere } = scene(true)
    expect(isThere(50, 4)).toBeLessThan(-0.08)
    expect(at(50, 4)).toBe(isThere(50, 4))
  })

  it('lets soil move for a moment instead of jumping', () => {
    const { ground, at, isThere, draw } = scene()
    draw(0.1)
    ground.dig(50, 4)
    const whole = isThere(50, 4)
    draw(PICTURE)
    expect(at(50, 4)).toBeLessThan(0)
    expect(at(50, 4)).toBeGreaterThan(whole * 0.5)
    draw(0.1)
    expect(at(50, 4)).toBeLessThan(whole * 0.6)
    draw(0.6)
    expect(at(50, 4)).toBeCloseTo(whole, 3)
  })

  it('goes on from where it is when the next soil arrives', () => {
    const { ground, at, isThere, draw } = scene()
    draw(0.1)
    let before = 0
    for (let n = 0; n < 4; n++) {
      ground.heap(50, 4, 0.008)
      for (let picture = 0; picture < 4; picture++) {
        draw(PICTURE)
        expect(at(50, 4) - before).toBeGreaterThanOrEqual(0)
        expect(at(50, 4) - before).toBeLessThan(0.03)
        before = at(50, 4)
      }
    }
    draw(0.6)
    expect(at(50, 4)).toBeCloseTo(isThere(50, 4), 3)
  })

  it('sends only what changes to the graphics card, and nothing once all soil lies still', () => {
    const { ground, map, draw } = scene()
    draw(0.1)
    const quiet = map.texture.version
    draw(0.5)
    expect(map.texture.version).toBe(quiet)
    ground.dig(50, 4)
    map.update(PICTURE)
    const sent = map.texture.updateRanges.reduce((sum, { count }) => sum + count / 4, 0)
    expect(sent).toBeGreaterThan(30)
    expect(sent).toBeLessThan(900)
    // Each of them lies in one row of the picture, as three.js needs it.
    for (const { start, count } of map.texture.updateRanges) expect(Math.floor(start / 4 / ground.nz)).toBe(Math.floor((start + count - 1) / 4 / ground.nz))
    map.texture.clearUpdateRanges()
    draw(1)
    const still = map.texture.version
    draw(0.5)
    expect(map.texture.version).toBe(still)
  })

  it('sends all of it as long as the graphics card has nothing yet', () => {
    const { ground, map } = scene()
    ground.dig(50, 4)
    map.update(PICTURE)
    expect(map.texture.updateRanges).toHaveLength(0)
  })

  it('shows at once what somebody hears who comes later, however much it is', () => {
    const { ground, at, isThere, draw } = scene()
    draw(0.1)
    const elsewhere = new Ground({ minX: 40, maxX: 60 })
    for (let x = 42; x < 58; x += 0.2) for (let z = -4; z < 4; z += 0.2) elsewhere.dig(x, z)
    ground.applyEdits(elsewhere.takeEdits()!)
    draw(PICTURE)
    expect(isThere(50, 2)).toBeLessThan(-0.3)
    expect(at(50, 2)).toBe(isThere(50, 2))
  })
})
