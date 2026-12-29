import { describe, expect, it } from 'vitest'
import { regionAt, REGIONS, Whereabouts, type Region } from '../src/audio/regions'
import { PLACES } from '../src/world/places'
import { TOWER } from '../src/world/site'
import { zAt } from '../src/world/stream'
import { MILL } from '../src/world/structures'

/** Metres per second, and the time between two looks at where somebody is. */
const [WALK, TICK] = [1.4, 0.1]
/** On the left bank, away from both ruins. */
const beside = (x: number): { readonly x: number; readonly z: number } => ({ x, z: zAt(x, -3) })
const regionBeside = (x: number): Region => regionAt(beside(x).x, beside(x).z)

/** Somebody goes along the stream: which region counts when they are where. */
const go = (whereabouts: Whereabouts, places: readonly number[], seconds = TICK) =>
  places.map((x) => ({ x, region: whereabouts.update(beside(x), regionBeside(x), seconds) }))
const way = (from: number, to: number, speed = WALK): readonly number[] => {
  const count = Math.round(Math.abs(to - from) / (speed * TICK))
  return Array.from({ length: count + 1 }, (_, n) => from + ((to - from) * n) / count)
}
const changesIn = (walk: readonly { readonly x: number; readonly region: Region }[]) => walk.filter(({ region }, n) => n > 0 && region !== walk[n - 1]!.region)

describe('kinds of land', () => {
  it('every place along the stream has one, and every one is somewhere', () => {
    const found = new Set(PLACES.map(({ from }, n) => regionBeside(n === 0 ? -470 : from + 0.5)))
    found.add(regionAt(TOWER.x, TOWER.z))
    expect(found).toEqual(new Set(REGIONS))
  })

  it('follows what the places look like', () => {
    expect([-40, -300, 400, -372].map(regionBeside)).toEqual(['rock', 'rock', 'rock', 'rock'])
    expect([-420, -200, 132].map(regionBeside)).toEqual(['fen', 'fen', 'fen'])
    expect([10, 70, -110].map(regionBeside)).toEqual(['forest', 'forest', 'forest'])
    expect([220, 560, 635].map(regionBeside)).toEqual(['open', 'oldForest', 'lake'])
  })

  it('has ruins at the tower and at the mill, and forest a little further on', () => {
    expect(regionAt(TOWER.x, TOWER.z)).toBe('ruins')
    expect(regionAt(TOWER.x, zAt(TOWER.x, -6))).toBe('forest')
    const mill = (MILL.from + MILL.to) / 2
    expect(regionAt(mill, zAt(mill, 5))).toBe('ruins')
    expect(regionBeside(mill - 38)).toBe('forest')
  })
})

describe('where somebody is', () => {
  /** The ravine ends and the gorge begins here, going upstream. */
  const BORDER = -8

  it('counts at once in the beginning', () => {
    expect(new Whereabouts().update(beside(10), 'forest', TICK)).toBe('forest')
  })

  it('changes once for whoever walks over a border, some way behind it', () => {
    const whereabouts = new Whereabouts()
    go(whereabouts, way(60, 20))
    const changes = changesIn(go(whereabouts, way(20, -50)))
    expect(changes.map(({ region }) => region)).toEqual(['rock'])
    expect(changes[0]!.x).toBeLessThan(BORDER - 5)
    expect(changes[0]!.x).toBeGreaterThan(BORDER - 16)
  })

  it('does not change for whoever goes to and fro over a border', () => {
    const whereabouts = new Whereabouts()
    go(whereabouts, way(60, 20))
    const legs = Array.from({ length: 30 }, (_, n) => (n % 2 === 0 ? way(BORDER + 5, BORDER - 5) : way(BORDER - 5, BORDER + 5)))
    expect(changesIn(go(whereabouts, [...way(20, BORDER + 5), ...legs.flat()]))).toEqual([])
  })

  it('changes in the end for whoever stays just behind it', () => {
    const whereabouts = new Whereabouts()
    go(whereabouts, way(60, BORDER - 2))
    const waiting = go(whereabouts, Array.from({ length: 600 }, () => BORDER - 2))
    expect(waiting[50]!.region).toBe('forest')
    expect(waiting.at(-1)!.region).toBe('rock')
    expect(changesIn(waiting).length).toBe(1)
  })

  it('counts at once for whoever has not walked there', () => {
    const whereabouts = new Whereabouts()
    go(whereabouts, way(20, 10))
    expect(go(whereabouts, [220])[0]!.region).toBe('open')
    expect(go(whereabouts, [635])[0]!.region).toBe('lake')
  })

  it('does not follow a camera that flies over one kind of land after the other', () => {
    const flight = way(640, -460, 8)
    const changes = changesIn(go(new Whereabouts(), flight))
    expect(changes.length).toBeGreaterThan(1)
    expect(changes.length).toBeLessThan(5)
    const at = changes.map(({ x }) => flight.indexOf(x) * TICK)
    for (const [n, time] of at.entries()) if (n > 0) expect(time - at[n - 1]!).toBeGreaterThan(40)
  })

  it('does not count the time in which the page slept', () => {
    const whereabouts = new Whereabouts()
    go(whereabouts, way(60, BORDER - 1))
    expect(go(whereabouts, [BORDER - 1], 600)[0]!.region).toBe('forest')
  })
})
