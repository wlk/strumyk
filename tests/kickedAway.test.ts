import { beforeAll, describe, expect, it } from 'vitest'
import { add, cross, dot, length, sub, vec3 } from '../src/core/math'
import type { Simulation } from '../src/game/simulation'
import { STEP, type Item } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import { KICK } from '../src/player/kick'
import { PUSH } from '../src/player/kickedThing'
import { gapTo, growForest, kicked, landing, logOf, PITCH, stoneOf, tipOf, YAW, type Moment } from './kickScene'
import { ofType } from './session'

let sim: Simulation
beforeAll(async () => { sim = await growForest() }, 60_000)

/** How far a thing gets, metres. */
const wayOfThing = (moments: readonly Moment[]): number => Math.max(...moments.map(({ lying }) => dot(sub(lying!.at, moments[0]!.lying!.at), aheadOf(YAW))))
const speedOf = ({ motion }: Moment): number => length(motion!.speed)

describe('things that are kicked away', () => {
  it('a stone of 5 kg is pushed along for more than a metre, a short log goes a good step, and a heavy stone hardly moves', () => {
    for (const [stone, least] of [[stoneOf(5), 1], [stoneOf(5, 'log'), 0.5]] as const) {
      const moments = kicked({ stone, turned: YAW, after: 2 })
      expect(wayOfThing(moments), stone.kind).toBeGreaterThan(least)
      expect(wayOfThing(moments), stone.kind).toBeLessThan(4)
    }
    const heavy = wayOfThing(kicked({ stone: stoneOf(35), after: 2 }))
    expect(heavy).toBeGreaterThan(0.01)
    expect(heavy).toBeLessThan(0.2)
  })

  it('the boot stays on the thing and pushes: it gets faster for some time, and not all at once', () => {
    for (const mass of [3, 10]) {
      const moments = kicked({ stone: stoneOf(mass) })
      const from = moments.indexOf(landing(moments))
      const top = Math.max(...moments.map(speedOf))
      expect(speedOf(moments[from - 1]!)).toBeLessThan(0.1)
      expect(speedOf(moments[from]!)).toBeGreaterThan(top * 0.3)
      expect(speedOf(moments[from]!)).toBeLessThan(top * 0.8)
      expect(moments.findIndex((moment) => speedOf(moment) === top) - from).toBeGreaterThan(2)
    }
  })

  it('lifts the edge that it pushes: the thing rolls over, away from the player', () => {
    const forward = cross(vec3(0, 1, 0), aheadOf(YAW))
    for (const stone of [stoneOf(5), stoneOf(5, 'log')]) {
      const moments = kicked({ stone, turned: YAW })
      expect(Math.max(...moments.map(({ motion }) => dot(motion!.turning, forward))), stone.kind).toBeGreaterThan(4)
      // A log rolls like a wheel. Only what has corners is lifted by that.
      if (stone.kind === 'rock') expect(Math.max(...moments.map(({ lying }) => lying!.at.y)) - moments[0]!.lying!.at.y).toBeGreaterThan(0.04)
    }
  })

  it('whoever takes the thing away in the middle of the push has it', () => {
    const stone = stoneOf(5)
    const top = Math.max(...kicked({ stone, turned: YAW }).map(speedOf))
    const moments = kicked({ stone, turned: YAW }, (time) => {
      if (time > KICK.lands + 1.5 * STEP) sim.physics.setTaken(stone, 'pulled', 2)
      return {}
    })
    sim.physics.setTaken(stone, null)
    expect(moments.flatMap(({ events }) => ofType(events, 'strike'))).toHaveLength(1)
    expect(Math.max(...moments.map(speedOf))).toBeLessThan(top * 0.8)
  })

  it('no part of a long log is faster than the boot, wherever it is hit', () => {
    const log = stoneOf(15, 'log')
    for (const aside of [0.08, 0.6]) {
      const moments = kicked({ stone: log, turned: YAW, aside })
      const strikes = moments.flatMap(({ events }) => ofType(events, 'strike'))
      expect(strikes).toHaveLength(1)
      const { position } = strikes[0]!
      const { motion, lying } = moments[moments.indexOf(landing(moments)) + 6]!
      expect(length(add(motion!.speed, cross(motion!.turning, sub(position, lying!.at))))).toBeLessThan(PUSH.speed)
    }
  })

  it.each([3, 5, 10])('the boot does not go through a stone of %i kg while it follows it', (mass) => {
    const stone = stoneOf(mass)
    const moments = kicked({ stone })
    const from = moments.indexOf(landing(moments))
    for (const moment of moments.slice(from, from + 14)) expect(gapTo(stone, moment, moment.swing!.side), `after ${moment.time.toFixed(2)} s`).toBeGreaterThan(-0.05)
  })

  it('the player sees the boot come up into the picture', () => {
    const moments = kicked({ stone: stoneOf(5) })
    const highest = moments.reduce((best, now) => (tipOf(now.pose, now.swing?.side ?? 'right').y > tipOf(best.pose, best.swing?.side ?? 'right').y ? now : best))
    const way = sub(tipOf(highest.pose, 'right'), add(highest.feet, vec3(0, 1.64, 0)))
    // The picture reaches about 0.6 rad further down than the middle of the view.
    expect(Math.atan2(way.y, dot(way, aheadOf(YAW)))).toBeGreaterThan(PITCH - 0.35)
  })

  it('the leaves around a thing are heard, too', () => {
    const moments = kicked({ stone: stoneOf(5) })
    expect(sim.footwork.leavesAhead()).toBeGreaterThan(0)
    expect(moments.flatMap(({ events }) => ofType(events, 'leaves'))).toHaveLength(1)
  })

  // The last one here: what lies about after it would send the kicks of the other tests to other places.
  it('a piece of a thick trunk rolls a good step, and a trunk as thick and twice as long hardly gives way at the same place', () => {
    /** Afterwards the log is back where it lay in the forest, and the place is free for the next one. */
    const wayAndBack = (log: Item): number => {
      const [at, rotation] = [log.body.translation(), log.body.rotation()]
      const way = wayOfThing(kicked({ stone: log, turned: YAW, after: 2 }))
      sim.physics.layStill(log, at, rotation)
      return way
    }
    const [piece, trunk] = [logOf(9), logOf(4)]
    expect(piece.mass).toBeLessThan(45)
    expect(trunk.mass).toBeGreaterThan(piece.mass * 1.5)
    const [far, near] = [wayAndBack(piece), wayAndBack(trunk)]
    expect(far).toBeGreaterThan(0.25)
    expect(near).toBeLessThan(far * 0.5)
    expect(near).toBeLessThan(0.3)
  })
})
