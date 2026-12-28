import { describe, expect, it } from 'vitest'
import { nameFrom } from '../src/config/playerName'
import { FACES, WOOL } from '../src/player/face'
import { CHILLY, JACKETS, lookOf, looksOf, TROUSERS } from '../src/player/look'

describe('what a walker looks like', () => {
  it('comes from their name: the same name looks the same on every computer and on every day', () => {
    expect(lookOf('Anna')).toEqual(lookOf('Anna'))
    expect(JACKETS).toContain(lookOf('Anna').jacket)
    expect(TROUSERS).toContain(lookOf('Anna').trousers)
  })

  it('is the jacket and the trousers of the photos for somebody without a name', () => {
    expect(lookOf('')).toEqual({ jacket: JACKETS[0], trousers: TROUSERS[0], wool: WOOL[0], face: FACES[0], hood: false, chilly: 0 })
  })

  it('differs from name to name: all jackets and trousers are worn by somebody', () => {
    const names = Array.from({ length: 400 }, (_, n) => nameFrom([n * 7, n * 13 + Math.floor(n / 3)]))
    const worn = names.map(lookOf)
    for (const jacket of JACKETS) expect(worn.filter((look) => look.jacket === jacket).length).toBeGreaterThan(400 / JACKETS.length / 2)
    for (const trousers of TROUSERS) expect(worn.filter((look) => look.trousers === trousers).length).toBeGreaterThan(400 / TROUSERS.length / 2)
    for (const wool of WOOL) expect(worn.filter((look) => look.wool === wool).length).toBeGreaterThan(400 / WOOL.length / 2)
    for (const face of FACES) expect(worn.filter((look) => look.face === face).length).toBeGreaterThan(400 / FACES.length / 2)
    // Jacket and trousers do not go together: whoever shares a jacket does not share the trousers too.
    const olive = worn.filter((look) => look.jacket === JACKETS[0])
    expect(new Set(olive.map((look) => look.trousers)).size).toBe(TROUSERS.length)
  })

  it('has the hood up in dry weather for some, but not for most', () => {
    const worn = Array.from({ length: 400 }, (_, n) => lookOf(nameFrom([n * 7, n * 13 + Math.floor(n / 3)])))
    const hooded = worn.filter(({ hood }) => hood)
    expect(hooded.length / 400).toBeGreaterThan(0.3)
    expect(hooded.length / 400).toBeLessThan(0.5)
    // Whatever the jacket and the face.
    expect(new Set(hooded.map(({ jacket }) => jacket)).size).toBe(JACKETS.length)
    expect(new Set(hooded.map(({ face }) => face)).size).toBe(FACES.length)
  })

  it('says who feels the cold sooner than others, by no more than a degree or two', () => {
    const felt = Array.from({ length: 200 }, (_, n) => lookOf(nameFrom([n * 7, n * 13])).chilly)
    expect(Math.max(...felt)).toBeLessThanOrEqual(CHILLY)
    expect(Math.min(...felt)).toBeGreaterThanOrEqual(-CHILLY)
    expect(felt.filter((chilly) => chilly > 0).length / 200).toBeGreaterThan(0.35)
    expect(felt.filter((chilly) => chilly < 0).length / 200).toBeGreaterThan(0.35)
  })

  it('has colours that can be told apart', () => {
    const apart = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)
    for (const [n, a] of JACKETS.entries()) for (const b of JACKETS.slice(n + 1)) expect(apart(a, b), `${a} and ${b}`).toBeGreaterThan(0.07)
    for (const [n, a] of WOOL.entries()) for (const b of WOOL.slice(n + 1)) expect(apart(a.hat, b.hat), `hats ${a.hat} and ${b.hat}`).toBeGreaterThan(0.07)
  })

  it('has colours that light can fall on', () => {
    for (const tint of [...JACKETS, ...TROUSERS, ...WOOL.flatMap((wool) => Object.values(wool)), ...FACES.flatMap(({ skin, hair, eyes }) => [skin, hair, eyes])]) {
      expect(tint).toHaveLength(3)
      for (const part of tint) { expect(part).toBeGreaterThan(0.01); expect(part).toBeLessThan(0.8) }
    }
  })
})

describe('walkers in one room', () => {
  const walkers = (...names: readonly string[]) => names.map((name, id) => ({ id, name }))

  it('all wear different jackets and hats, even with the same name', () => {
    const looks = looksOf(walkers('Anna', 'Anna', 'Anna', 'Anna'))
    expect(new Set([...looks.values()].map(({ jacket }) => jacket)).size).toBe(4)
    expect(new Set([...looks.values()].map(({ wool }) => wool)).size).toBe(4)
    expect(looks.get(0)).toEqual(lookOf('Anna'))
  })

  it('may have to change their clothes when somebody comes, but nobody gets another face or changes how they wear the hood', () => {
    const names = Array.from({ length: 40 }, (_, n) => nameFrom([n * 7, n * 13]))
    names.slice(3).forEach((name, n) => {
      const room = [...names.slice(n, n + 3), name]
      for (const [id, look] of looksOf(walkers(...room))) expect([look.face, look.hood]).toEqual([lookOf(room[id]!).face, lookOf(room[id]!).hood])
    })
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
