import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { encode } from '../src/game/shared/messages'
import { SharedWorld } from '../src/game/shared/sharedWorld'
import { Simulation } from '../src/game/simulation'
import { loadRapier } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { LAYOUT } from './roomRelay'

beforeAll(loadRapier)

/** Numbers in the room: the first one there, whoever comes late, and somebody who sends what no walker would. */
const [FIRST, LATE, ODD] = [0, 1, 2]
/** Far more than the relay needs to pass on what a walker does, but still within its limits. */
const MANY = 300
/** The forest is announced in this many parts at least when all of it has to be built again. */
const WHOLE = 100

/** A player to whom the test tells what others do. The clock of the browser is another one than that of the forest: in a hidden tab it goes on alone. */
const listener = () => {
  const sim = new Simulation(LAYOUT, DEFAULT_SETTINGS, { settleSeconds: 0.5, waterSeconds: 0.5 })
  const { season, weather, intensity, wind, flow } = DEFAULT_SETTINGS
  const [unheard, answers]: [number[], string[]] = [[], []]
  let [now, built] = [0, 0]
  const shared = new SharedWorld(sim, {
    climate: () => ({ season, weather, intensity, wind, flow }), onClimate: () => {}, onUnheard: (player) => { unheard.push(player) }, now: () => now,
  })
  sim.ground.onChange(() => { built++ })
  return {
    sim, shared, unheard, answers,
    /** Parts of the ground that had to be built again so far. */
    get built() { return built },
    enter: (you: number, players: readonly number[]): void => shared.enter({ toAll: () => {}, toOthers: () => {}, toOne: (_player, body) => { answers.push(body) } }, you, players),
    hidden: (seconds: number): void => { now += seconds * 1000 },
    steps: (count: number): void => {
      for (let n = 0; n < count; n++) {
        sim.step(IDLE, 0)
        now += 1000 / 60
        shared.update(0, 0, sim.takeEvents())
      }
    },
  }
}

/** Far away from the stream, so that no water carries the soil away. */
const BANK = 10
/** A millimetre of soil in every part of the forest: little to tell, and all of the ground has to be built again for it. */
const soilEverywhere = ({ ground }: Simulation, count: number): string => {
  const cells = Uint32Array.from({ length: Math.floor(ground.nx / 40) }, (_, n) => n * 40 * ground.nz + BANK)
  return encode({ type: 'ground', count, edits: { cells, deltas: new Float32Array(cells.length).fill(0.001) } })
}

describe('one player who asks for far more than a walker could', () => {
  it('pays for what they do when it is heard, not when it is seen: nobody has to stand still for it', () => {
    const player = listener()
    player.enter(FIRST, [])
    player.shared.joined(ODD)
    for (let n = 1; n <= MANY; n++) player.shared.receive(ODD, soilEverywhere(player.sim, n))
    player.steps(10)
    expect(player.unheard).toEqual([ODD])
    expect(player.built).toBeLessThan(30 * WHOLE)
  })

  it('cannot hold up those who are still being told what the forest is like', () => {
    const [first, late] = [listener(), listener()]
    first.enter(FIRST, [])
    first.shared.joined(LATE)
    late.enter(LATE, [FIRST, ODD])
    for (const { shared } of [first, late]) shared.receive(LATE, encode({ type: 'ask', of: FIRST }))
    for (let n = 1; n <= MANY; n++) late.shared.receive(ODD, soilEverywhere(late.sim, n))
    for (const part of first.answers) late.shared.receive(FIRST, part)
    expect(late.shared.isWaiting).toBe(false)
    expect(late.unheard).toEqual([ODD])
    expect(late.built).toBeLessThan(30 * WHOLE)
  })

  it('cannot save it up for the moment in which somebody comes back to a hidden tab', () => {
    const player = listener()
    player.enter(FIRST, [])
    player.shared.joined(ODD)
    const { ground } = player.sim
    const before = ground.change[BANK]!
    // Slowly enough to be listened to.
    for (let n = 1; n <= MANY; n++) {
      player.hidden(3)
      player.shared.receive(ODD, soilEverywhere(player.sim, n))
    }
    const built = player.built
    player.steps(10)
    expect(player.unheard).toEqual([])
    expect(player.built - built).toBeLessThan(5 * WHOLE)
    // All of it has happened.
    expect(ground.change[BANK]! - before).toBeCloseTo(MANY * 0.001, 3)
  })
})
