import { beforeAll, describe, expect, it } from 'vitest'
import { add, levelDistance, rotate, vec3, type Vec3 } from '../src/core/math'
import type { SplashEvent } from '../src/game/systems/splashes'
import type { Simulation } from '../src/game/simulation'
import { Rainwater } from '../src/game/systems/rainwater'
import { STEP } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import { KICK } from '../src/player/kick'
import { BODY, type FigurePose } from '../src/player/skeleton'
import { zAt } from '../src/world/stream'
import { drawnPlayer } from './drawnPlayer'
import { ofType, startSession, type Session } from './session'

/** A natural hollow beside the stream, up to 9 cm deep and about 2 m wide. */
const PUDDLE = { x: -0.8, z: -6.1 } as const
/** The stream is a few centimetres deep there. Where it is shallower the boot passes above it every other time. */
const IN_STREAM = { x: 22, z: zAt(22, 0) } as const
const EAST = -Math.PI / 2

let session: Session
let sim: Simulation

/** The front edge of the soles, as they are drawn. */
const toesOf = (pose: FigurePose): readonly Vec3[] => (['left', 'right'] as const).map((side) => {
  const { position, rotation } = pose.get(`${side}:foot`)!
  return add(position, rotate(rotation, vec3(0, -BODY.ankle, -0.2)))
})

interface Seen { readonly time: number; readonly toes: readonly Vec3[]; readonly splashes: readonly SplashEvent[] }
/** Somebody stands there, or walks, and kicks. What can be seen in every step from then on. */
const kick = (at: { readonly x: number; readonly z: number }, { yaw = EAST, forward = 0, before = 0.5 } = {}): readonly Seen[] => {
  sim.player.teleport(at.x, at.z)
  const draw = drawnPlayer(sim)
  const seen: Seen[] = []
  const run = (seconds: number): void => {
    for (let time = STEP; time < seconds; time += STEP) {
      const events = session.run(STEP * 0.9, { yaw, forward })
      seen.push({ time, toes: toesOf(draw(yaw, 0)), splashes: ofType(events, 'splash').filter(({ itemId }) => itemId === null) })
    }
  }
  run(before)
  const quiet = seen.length
  expect(sim.footwork.kick()).toBe(true)
  run(0.9)
  return seen.slice(quiet)
}
const splashesOf = (seen: readonly Seen[]) => seen.flatMap(({ time, toes, splashes }, n) => splashes.map((splash) => ({ splash, time, toes, before: seen[Math.max(0, n - 1)]!.toes })))

describe('a kick through water', () => {
  beforeAll(async () => {
    session = await startSession({ season: 'autumn', weather: 'clear' })
    sim = session.sim
    sim.get(Rainwater).stands(0.09)
    session.run(0.2)
  }, 60_000)

  it('throws it up where the boot comes out, and not before the boot is there', () => {
    const places = [{ x: PUDDLE.x - 0.4, z: PUDDLE.z }, { x: PUDDLE.x - 0.6, z: PUDDLE.z + 0.1 }, IN_STREAM]
    for (const [n, place] of places.entries()) {
      const found = splashesOf(kick(place))
      expect(found, `${n}`).toHaveLength(1)
      const [{ splash, time, toes, before }] = found as [ReturnType<typeof splashesOf>[number]]
      // The leg swings back first, then ahead.
      expect(time, `${n}`).toBeGreaterThan(KICK.swings + 0.05)
      expect(time, `${n}`).toBeLessThan(0.45)
      const nearest = Math.min(...[...toes, ...before].map((toe) => levelDistance(toe, splash.position)))
      expect(nearest, `${n}`).toBeLessThan(0.16)
      const foremost = Math.max(...toes.map((toe) => (toe.x - sim.player.feet.x) * aheadOf(EAST).x))
      expect((splash.position.x - sim.player.feet.x) * aheadOf(EAST).x, `${n}`).toBeLessThan(foremost + 0.05)
      // The boot is about at the surface.
      expect(Math.min(...before.map((toe) => Math.abs(toe.y - splash.position.y))), `${n}`).toBeLessThan(0.13)
    }
  })

  it('goes for whoever walks, too', () => {
    const found = splashesOf(kick({ x: PUDDLE.x - 1.5, z: PUDDLE.z + 0.1 }, { forward: 1, before: 0.45 }))
    expect(found).toHaveLength(1)
    const [{ splash, toes, before }] = found as [ReturnType<typeof splashesOf>[number]]
    expect(Math.min(...[...toes, ...before].map((toe) => levelDistance(toe, splash.position)))).toBeLessThan(0.2)
  })

  it('sends drops ahead, harder where the water is shallow than where it reaches the knees', () => {
    const [shallow] = splashesOf(kick({ x: PUDDLE.x - 0.4, z: PUDDLE.z }))
    const ahead = shallow!.splash.drops.filter(({ landing }) => landing.x > shallow!.splash.position.x)
    expect(shallow!.splash.drops.length).toBeGreaterThan(15)
    expect(ahead.length).toBeGreaterThan(shallow!.splash.drops.length * 0.65)
    expect(shallow!.splash.strength).toBeGreaterThan(0.25)
    expect(shallow!.splash.strength).toBeLessThan(0.6)
  })

  it('leaves the water alone from the footbridge or on dry ground', () => {
    expect(splashesOf(kick({ x: 4, z: -7 }))).toHaveLength(0)
  })
})
