import { beforeAll, describe, expect, it } from 'vitest'
import { add, distance, lerp3, normalize, scale, sub, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { SIDES } from '../src/player/skeleton'
import { boxIn, stairSlope, type Solid } from '../src/world/ruins/blocks'
import { climbScene } from './climbScene'
import { EAST, solePoints, START, walkScene, type Moment, type WalkScene } from './walkScene'

beforeAll(loadRapier)

/** Boots are soft, and moss and bark give way a little, metres. A runner may brush something with the heel for one or two pictures. */
const SOFT = { walking: 0.03, running: 0.045 } as const
/** A sole that moves less than this from one picture to the next stands, metres. */
const STILL = 0.0005
const softFor = ({ run }: Partial<MoveIntent>): number => (run ? SOFT.running : SOFT.walking)
/** On stairs a heel comes down right in front of an edge, or a sole brushes it on the way past, metres. */
const BRUSHED = 0.04
/** Metres that the ankles and soles are inside of something at most. */
const depthOfBoots = ({ depthOf }: WalkScene, moment: Moment): number =>
  Math.max(...SIDES.flatMap((side) => [moment.pose.get(`${side}:foot`)!.position, ...solePoints(moment, side)].map(depthOf)))
/** The ball of a foot is no point: on the edge of a step this much of it carries as well, metres. */
const BALL = 0.01
/** Room below the feet that stand, metres: those that have not moved since the last picture. The heel or the ball has to carry. */
const roomBelow = ({ gapBelow }: WalkScene, before: Moment | null, moment: Moment): number =>
  Math.max(0, ...SIDES.map((side) => {
    const [was, is] = [before && solePoints(before, side), solePoints(moment, side)]
    const ball = add(is[1], scale(normalize(sub(is[0], is[1])), BALL))
    return was && [0, 1].every((n) => distance(was[n]!, is[n]!) < STILL) ? Math.min(gapBelow(is[0]), gapBelow(is[1]), gapBelow(ball)) : 0
  }))
const PACES: readonly (readonly [string, Partial<MoveIntent>])[] = [
  ['sneaks', { forward: 1, slow: true }], ['walks', { forward: 1 }], ['runs', { forward: 1, run: true }],
]
/** Another foot is ahead every time. */
const LATER = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7] as const
const stepsBack = (scene: WalkScene, late: number): void => { scene.go(late, { forward: -1, slow: true }) }
/** Walks on until the player is there, or for ten seconds. `seen` gets the time since the beginning. */
const goUntil = (scene: WalkScene, isThere: () => boolean, intent: Partial<MoveIntent>, seen: (moment: Moment, time: number) => void): void => {
  for (let time = 0; time < 10 && !isThere(); time += STEP) seen(scene.go(STEP, intent), time)
}

describe('what stops somebody stops their boots as well', () => {
  const ways = [...PACES, ['walks sideways', { right: 1, yaw: 0 }], ['walks backwards', { forward: -1, yaw: Math.PI / 2 }]] as const

  it.each(ways)('somebody %s against a tree', (_, intent) => {
    for (const radius of [0.07, 0.15, 0.3]) for (const late of LATER) {
      const scene = climbScene({ top: 1, radius, stands: true })
      stepsBack(scene, late)
      scene.go(1.6, intent, (moment) => expect(depthOfBoots(scene, moment), `tree of ${radius} m, after ${late} and ${moment.time.toFixed(2)} s`).toBeLessThan(softFor(intent)))
    }
  })

  it.each(ways)('somebody %s against a trunk that is too high to climb by walking on', (_, intent) => {
    for (const radius of [0.24, 0.4]) for (const late of LATER) {
      const scene = climbScene({ top: 1.05, radius })
      stepsBack(scene, late)
      scene.go(1.6, intent, (moment) => expect(depthOfBoots(scene, moment), `trunk of ${radius} m, after ${late} and ${moment.time.toFixed(2)} s`).toBeLessThan(softFor(intent)))
    }
  })
})

describe('what lies in the way is stepped over or onto', () => {
  it.each(PACES)('no leg of somebody who %s goes through a trunk that is climbed', (_, intent) => {
    for (const top of [0.3, 0.45, 0.6, 0.75]) for (const radius of [0.1, 0.18]) for (const late of LATER.slice(0, 4)) {
      const scene = climbScene({ top, radius })
      stepsBack(scene, late)
      scene.go(2.5, intent, ({ pose, time }) => {
        for (const side of SIDES) {
          const [hip, knee, ankle] = (['thigh', 'shin', 'foot'] as const).map((bone) => pose.get(`${side}:${bone}`)!.position) as [Vec3, Vec3, Vec3]
          const deepest = Math.max(...[knee, lerp3(hip, knee, 0.6), lerp3(knee, ankle, 0.3), lerp3(knee, ankle, 0.7)].map(scene.depthOf))
          expect(deepest, `${side}, ${top} m high, ${radius} m thick, after ${late} and ${time.toFixed(2)} s`).toBeLessThan(0.01)
        }
      })
    }
  })

  it.each(PACES)('somebody %s over a thin trunk on the ground', (_, intent) => {
    for (const radius of [0.06, 0.1, 0.14]) for (const late of LATER) {
      const scene = climbScene({ top: radius * 1.9, radius })
      stepsBack(scene, late)
      scene.go(intent.slow ? 4 : 2.2, intent, (moment) => expect(depthOfBoots(scene, moment), `${radius} m, after ${late} and ${moment.time.toFixed(2)} s`).toBeLessThan(softFor(intent)))
      expect(scene.player.feet.x).toBeGreaterThan(START.x + 1)
    }
  })

  it.each(PACES)('somebody %s up the steps of the tower', (_, intent) => {
    const [step, count] = [{ rise: 0.17, depth: 0.3 }, 9]
    const [foot, top] = [START.x + 1, step.rise * count]
    const flight = { yaw: 0, x: 0, z: 0 }
    const treads = Array.from({ length: count }, (_unused, n): Solid => ({
      ...boxIn(flight, [foot + n * step.depth, -0.1, START.z - 1], [foot + count * step.depth + 3, step.rise * (n + 1), START.z + 1]), part: 'stairs', material: 'stone', only: 'things',
    }))
    const slope = stairSlope(flight, [foot - 0.7 * step.depth, START.z], 0, [foot + (count - 1) * step.depth, START.z], top, 2)
    const landing: Solid = { ...treads[count - 1]!, only: 'player' }
    for (const late of LATER.slice(0, 5)) {
      const scene = walkScene({ build: (world) => world.addRuins([...treads, slope, landing]) })
      stepsBack(scene, late)
      let before: Moment | null = null
      const onTreads = (way: string) => (moment: Moment, time: number): void => {
        const when = `${way}, after ${late} and ${time.toFixed(2)} s`
        expect(depthOfBoots(scene, moment), `in a step ${when}`).toBeLessThan(BRUSHED)
        expect(roomBelow(scene, before, moment), `above a step ${when}`).toBeLessThan(0.03)
        before = moment
      }
      goUntil(scene, () => scene.player.feet.x > foot + count * step.depth + 0.8, intent, onTreads('up'))
      expect(scene.player.feet.y).toBeCloseTo(top, 1)
      scene.look.yaw = -EAST
      goUntil(scene, () => scene.player.feet.x < START.x, intent, onTreads('down again'))
      expect(scene.player.feet.y).toBeCloseTo(0, 1)
    }
  })
})
