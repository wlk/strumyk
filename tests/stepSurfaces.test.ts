import { beforeAll, describe, expect, it } from 'vitest'
import type { Simulation, StepSurface } from '../src/game/simulation'
import { encode, parse } from '../src/game/shared/messages'
import { litterDepth } from '../src/world/litter'
import { groundKindAt, type GroundKind } from '../src/world/underfoot'
import { isIndoors, onTrail, TOWER } from '../src/world/site'
import { halfWidth, zAt } from '../src/world/stream'
import { ofType, startSession, type Session } from './session'

/** A place in a part of the stream where the ground is of this kind, with hardly a leaf on it, for the length of a few steps downstream. */
const placeWith = (kind: GroundKind, from: number, to: number, distances: readonly number[]): readonly [x: number, z: number] => {
  for (let x = from; x < to; x += 0.5) for (const fromWater of distances) for (const side of [-1, 1]) {
    // Whoever walks there goes straight ahead, and does not follow the bends of the stream.
    const at = (along: number): readonly [number, number] => [x + along, zAt(x, side * (halfWidth(x) + fromWater))]
    if ([-0.2, 0, 0.4, 0.8, 1.2, 1.6].every((along) => groundKindAt(...at(along)) === kind && litterDepth(...at(along)) < 0.03)) return at(0)
  }
  throw new Error(`no ${kind} between ${from} and ${to}`)
}

describe('what a boot comes down on', () => {
  it('is grass in the meadow, moss in the fen and trodden earth on the way to the tower', () => {
    expect(groundKindAt(220, zAt(220, 6))).toBe('grass')
    expect(placeWith('moss', -438, -340, [1.5, 2.5, 3.5, 4.5])).toHaveLength(2)
    const onTheWay = Array.from({ length: 4000 }, (_, n) => [TOWER.x - 10 + (n % 80) * 0.25, TOWER.z - 10 + Math.floor(n / 80) * 0.4] as const).filter(([x, z]) => onTrail(x, z) > 0.98 && !isIndoors(x, z))
    expect(onTheWay.length).toBeGreaterThan(20)
    expect(onTheWay.filter(([x, z]) => groundKindAt(x, z) === 'earth').length).toBeGreaterThan(onTheWay.length * 0.9)
    expect(groundKindAt(TOWER.x, TOWER.z)).toBe('earth')
  })

  it('is sand at the edge of the water', () => {
    const sandy = Array.from({ length: 80 }, (_, n) => 52 + n * 0.7).filter((x) => groundKindAt(x, zAt(x, halfWidth(x))) === 'sand')
    expect(sandy.length).toBeGreaterThan(50)
  })

  it('is nothing special on most of the forest floor', () => {
    const kinds = Array.from({ length: 200 }, (_, n) => groundKindAt(52 + n * 0.3, zAt(52 + n * 0.3, 6)))
    expect(kinds.filter((kind) => kind === null).length).toBeGreaterThan(170)
  })
})

describe('steps of the player', () => {
  let sim: Simulation
  let run: Session['run']
  beforeAll(async () => { ({ sim, run } = await startSession({ season: 'summer', weather: 'clear' })) }, 60_000)

  const heardAt = (x: number, z: number): ReadonlySet<StepSurface> => {
    sim.teleport(x, z)
    run(0.3, { yaw: -Math.PI / 2 })
    return new Set(ofType(run(1, { yaw: -Math.PI / 2, forward: 1 }), 'step').map(({ surface }) => surface))
  }

  it('sound like the ground that they are on', () => {
    expect(heardAt(...placeWith('grass', 200, 250, [6, 8]))).toEqual(new Set(['grass']))
    expect(heardAt(...placeWith('moss', -438, -340, [1.5, 2.5, 3.5, 4.5]))).toContain('moss')
    // Leaves that lie deep are heard first, whatever is under them.
    expect(heardAt(70, zAt(70, 6))).toEqual(new Set(['leaves']))
  })

  it('are heard by the others as what they are', () => {
    for (const surface of ['earth', 'grass', 'moss', 'sand', 'mud', 'leaves'] as const) {
      const message = { type: 'told', event: { type: 'step', surface, pace: 'walk', position: { x: 1, y: 2, z: 3 } } } as const
      expect(parse(encode(message))).toMatchObject({ event: { type: 'step', surface } })
    }
  })
})
