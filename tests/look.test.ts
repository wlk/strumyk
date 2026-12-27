import { describe, expect, it } from 'vitest'
import { nameFrom } from '../src/config/playerName'
import { JACKETS, lookOf, looksOf, TROUSERS } from '../src/player/look'

describe('what a walker looks like', () => {
  it('comes from their name: the same name looks the same on every computer and on every day', () => {
    expect(lookOf('Anna')).toEqual(lookOf('Anna'))
    expect(JACKETS).toContain(lookOf('Anna').jacket)
    expect(TROUSERS).toContain(lookOf('Anna').trousers)
  })

  it('is the jacket and the trousers of the photos for somebody without a name', () => {
    expect(lookOf('')).toEqual({ jacket: JACKETS[0], trousers: TROUSERS[0] })
  })

  it('differs from name to name: all jackets and trousers are worn by somebody', () => {
    const names = Array.from({ length: 400 }, (_, n) => nameFrom([n * 7, n * 13 + Math.floor(n / 3)]))
    const worn = names.map(lookOf)
    for (const jacket of JACKETS) expect(worn.filter((look) => look.jacket === jacket).length).toBeGreaterThan(400 / JACKETS.length / 2)
    for (const trousers of TROUSERS) expect(worn.filter((look) => look.trousers === trousers).length).toBeGreaterThan(400 / TROUSERS.length / 2)
    // Jacket and trousers do not go together: whoever shares a jacket does not share the trousers too.
    const olive = worn.filter((look) => look.jacket === JACKETS[0])
    expect(new Set(olive.map((look) => look.trousers)).size).toBe(TROUSERS.length)
  })

  it('has colours that can be told apart', () => {
    const apart = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)
    for (const [n, a] of JACKETS.entries()) for (const b of JACKETS.slice(n + 1)) expect(apart(a, b), `${a} and ${b}`).toBeGreaterThan(0.07)
  })
})

describe('walkers in one room', () => {
  const walkers = (...names: readonly string[]) => names.map((name, id) => ({ id, name }))

  it('all wear different jackets, even with the same name', () => {
    const looks = looksOf(walkers('Anna', 'Anna', 'Anna', 'Anna'))
    expect(new Set([...looks.values()].map(({ jacket }) => jacket)).size).toBe(4)
    expect(looks.get(0)).toEqual(lookOf('Anna'))
  })

  it('keep the jacket of their name unless somebody with a lower number wears it', () => {
    const [a, b] = ['Anna', 'Bob']
    expect(lookOf(a).jacket).not.toBe(lookOf(b).jacket)
    const looks = looksOf(walkers(a, b, a))
    expect(looks.get(0)).toEqual(lookOf(a))
    expect(looks.get(1)).toEqual(lookOf(b))
    expect(looks.get(2)!.jacket).not.toBe(lookOf(a).jacket)
    expect(looks.get(2)!.jacket).not.toBe(lookOf(b).jacket)
    expect(looks.get(2)!.trousers).toBe(lookOf(a).trousers)
  })

  it('look the same to everybody: the order in which they are named does not count, only their numbers', () => {
    const some = [{ id: 3, name: 'Anna' }, { id: 1, name: 'Anna' }, { id: 2, name: 'Bob' }]
    expect(looksOf(some)).toEqual(looksOf([...some].reverse()))
    expect(looksOf(some).get(1)).toEqual(lookOf('Anna'))
  })

  it('who have not told their name yet wear something too, and not the same', () => {
    const looks = looksOf(walkers('', ''))
    expect(looks.get(0)).toEqual(lookOf(''))
    expect(looks.get(1)!.jacket).not.toBe(looks.get(0)!.jacket)
  })
})
