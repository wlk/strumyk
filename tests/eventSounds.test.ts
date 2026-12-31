import { describe, expect, it } from 'vitest'
import type { Ambience } from '../src/audio/ambience'
import { soundOf } from '../src/audio/eventSounds'
import type { EnvironmentState } from '../src/config/environment'
import type { GameEvent } from '../src/game/events'

const EAR = { listener: { x: 1, z: 2, yaw: 0 }, env: { understorey: 0.4 } as EnvironmentState }
/** Which sounds an event makes, with what they were told. */
const heard = (event: GameEvent): readonly (readonly unknown[])[] => {
  const calls: unknown[][] = []
  const ambience = new Proxy({}, { get: (_target, name) => (...told: unknown[]) => { calls.push([name, ...told]) } }) as Ambience
  soundOf(event, ambience, EAR)
  return calls
}

describe('sounds of events', () => {
  it('get softer with the distance to whatever makes them', () => {
    const position = { x: 4, y: 7, z: 6 }
    expect(heard({ type: 'impact', surface: 'stone', strength: 3, position })).toEqual([['knock', 'stone', 3, 5]])
    expect(heard({ type: 'step', surface: 'snow', pace: 'run', leaves: 0, position })).toEqual([['step', 'snow', 'run', 0, 5]])
    expect(heard({ type: 'plop', position, strength: 0.04, drops: [] })).toEqual([['plop', 0.04, 5]])
  })

  it('of twigs know what is brushed against, and how much falls from all of them', () => {
    const position = { x: 4, y: 7, z: 6 }
    const sprinkles = [{ position, drops: 2 }, { position, drops: 3 }]
    expect(heard({ type: 'brush', position, motion: { x: 1, y: 0, z: 0 }, sprinkles, leaves: 0.05, twigs: 0.01, face: null })).toEqual([['brush', 0.05, 0.01, 5], ['patter', 5, 5]])
  })

  it('of a rock that is pushed know how hard it is', () => {
    expect(heard({ type: 'scrape', strength: 0.6, position: { x: 4, y: 7, z: 6 } })).toEqual([['scrape', 0.6, 5]])
  })

  it('of animals in the leaves know who moves them, and how deep they are', () => {
    const position = { x: 4, y: 7, z: 6 }
    expect(heard({ type: 'stir', act: 'root', strength: 0.8, leaves: 0.05, isWet: false, forward: { x: 1, y: 0, z: 0 }, position })).toEqual([['stir', 'root', 0.8, 0.05, false, 5]])
  })

  it('of a shaken tree know how many leaves it has', () => {
    expect(heard({ type: 'shake', treeId: 1, strength: 1, drops: 0.2, snow: 0.3 })).toEqual([['shake', 0.2, 0.3, 0.4]])
  })

  it('leave out what is only read', () => {
    expect(heard({ type: 'notice', notice: 'full' })).toEqual([])
  })
})
