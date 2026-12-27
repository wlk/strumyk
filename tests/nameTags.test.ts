import { describe, expect, it } from 'vitest'
import { NAME_TAGS, nameTags } from '../src/game/nameTags'

const EYE = { x: 0, y: 1.64, z: 0 }
const flat = (): number => 0
const walker = (x: number, name = 'Anna', eyes = 1.64) => ({ id: 1, name, feet: { x, y: 0, z: 0 }, eyes })
const CLEAR = 200

describe('names over the heads of the others', () => {
  it('hang above the head, also of somebody who crouches', () => {
    const [tag] = nameTags(EYE, [walker(5)], CLEAR, flat)
    expect(tag).toMatchObject({ id: 1, name: 'Anna', strength: 1 })
    expect(tag!.at).toEqual({ x: 5, y: 1.64 + NAME_TAGS.above, z: 0 })
    expect(nameTags(EYE, [walker(5, 'Anna', 1.0)], CLEAR, flat)[0]!.at.y).toBeCloseTo(1.0 + NAME_TAGS.above, 6)
  })

  it('are there for everybody who has told a name, and for nobody else', () => {
    const tags = nameTags(EYE, [walker(5), { ...walker(6, ''), id: 2 }, { ...walker(7, 'Bob'), id: 3 }], CLEAR, flat)
    expect(tags.map(({ id, name }) => [id, name])).toEqual([[1, 'Anna'], [3, 'Bob']])
  })

  it('fade with the distance and are gone where nobody could read them', () => {
    const strength = (x: number, sight = CLEAR): number => nameTags(EYE, [walker(x)], sight, flat)[0]?.strength ?? 0
    expect(strength(NAME_TAGS.near - 1)).toBe(1)
    expect(strength(25)).toBeGreaterThan(0)
    expect(strength(25)).toBeLessThan(strength(18))
    expect(strength(NAME_TAGS.far + 1)).toBe(0)
  })

  it('are lost in the mist with the walker under them', () => {
    const strength = (x: number, sight: number): number => nameTags(EYE, [walker(x)], sight, flat)[0]?.strength ?? 0
    expect(strength(12, 10)).toBe(0)
    expect(strength(8, 10)).toBeGreaterThan(0)
    expect(strength(8, 10)).toBeLessThan(strength(8, CLEAR))
    expect(strength(3, 10)).toBe(1)
  })

  it('are not seen through the ground: a walker behind a rise has none', () => {
    const rise = (x: number): number => (x > 8 && x < 12 ? 3 : 0)
    expect(nameTags(EYE, [walker(20)], CLEAR, rise)).toHaveLength(0)
    expect(nameTags(EYE, [walker(6)], CLEAR, rise)).toHaveLength(1)
    // From above, the same rise hides nothing.
    expect(nameTags({ ...EYE, y: 9 }, [{ ...walker(20), feet: { x: 20, y: 6, z: 0 } }], CLEAR, rise)).toHaveLength(1)
  })
})
