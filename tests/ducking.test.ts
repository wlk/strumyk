import { beforeAll, describe, expect, it } from 'vitest'
import { rotate, vec3 } from '../src/core/math'
import { loadRapier } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { SIDES } from '../src/player/skeleton'
import { place } from './bones'
import { walkScene, type Moment, type WalkScene } from './walkScene'
import { balanceOf } from './weight'

beforeAll(loadRapier)

const DUCKED = { crouch: true } as const
const WAYS: readonly (readonly [name: string, intent: Partial<MoveIntent>])[] = [
  ['stands', {}], ['goes ahead', { forward: 1 }], ['goes backwards', { forward: -1 }], ['goes to the side', { right: 1 }], ['goes ahead and to the side', { forward: 1, right: -1 }],
]
/** Degrees that the back is bent. */
const backOf = ({ pose }: Moment): number => Math.acos(rotate(pose.get('chest')!.rotation, vec3(0, 1, 0)).y) * (180 / Math.PI)
/** The lowest knee above the ground, metres. */
const kneeAbove = ({ heightAt }: WalkScene, { pose }: Moment): number => Math.min(...SIDES.map((side) => { const { x, y } = place(pose, `${side}:shin`); return y - heightAt(x) }))

describe('somebody who crouches', () => {
  it.each(WAYS)('and %s keeps the knees out of the ground', (_, intent) => {
    for (const slope of [0, 0.27, -0.27]) {
      const scene = walkScene({ groundAt: (ahead) => ahead * slope })
      let least = Infinity
      const seen = (moment: Moment): void => { least = Math.min(least, kneeAbove(scene, moment)) }
      scene.go(0.8, intent, seen)
      scene.go(2.5, { ...intent, ...DUCKED }, seen)
      scene.go(0.8, intent, seen)
      // Half a knee.
      expect(least, `slope ${slope}`).toBeGreaterThan(0.05)
    }
  })

  it('squats with the weight above the feet', () => {
    const scene = walkScene()
    scene.look.yaw = 0
    scene.go(0.5)
    scene.go(1.5, DUCKED)
    const moment = scene.go(0.5, DUCKED, ({ pose }) => expect(balanceOf(pose)).toBeGreaterThan(0.04))
    expect(backOf(moment)).toBeGreaterThan(35)
    expect(backOf(moment)).toBeLessThan(60)
    // Nobody sits on the ground.
    expect(place(moment.pose, 'pelvis').y).toBeGreaterThan(0.25)
  })

  it('walks with a back that is nearly level, and with hips high enough for the legs to swing', () => {
    const scene = walkScene()
    scene.go(1.5, { forward: 1, ...DUCKED })
    scene.go(2, { forward: 1, ...DUCKED }, (moment) => {
      expect(backOf(moment)).toBeGreaterThan(50)
      expect(backOf(moment)).toBeLessThan(75)
      expect(place(moment.pose, 'pelvis').y).toBeGreaterThan(0.36)
    })
  })
})
