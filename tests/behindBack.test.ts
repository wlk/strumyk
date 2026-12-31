import { beforeAll, describe, expect, it } from 'vitest'
import { quatFromYaw, vec3 } from '../src/core/math'
import { loadRapier } from '../src/physics/physicsWorld'
import { SIDES } from '../src/player/skeleton'
import { jointsOf, LIMITS } from './anatomy'
import { handScene, type Lying, type Picture } from './handScene'

beforeAll(loadRapier)

const THINGS: Readonly<Record<string, Lying>> = {
  'a small stone': { kind: 'rock', size: 0.5, at: vec3(0, 0.1, -0.8) },
  'a stone for one hand': { kind: 'rock', size: 0.75, variant: 1, at: vec3(0.1, 0.1, -0.7), turn: quatFromYaw(1) },
  'a stick': { kind: 'stick', size: 1, variant: 1, at: vec3(0, 0.1, -0.8) },
  'a slab of bark': { kind: 'bark', size: 1, at: vec3(0, 0.1, -0.8) },
  'a fungus': { kind: 'fungus', size: 1, at: vec3(0, 0.1, -0.8) },
}

/** An elbow that is bent less than this shows nothing of how the upper arm is turned, radians. */
const HARDLY_BENT = 0.6
describe.each(Object.entries(THINGS))('a hand behind the back turns its upper arm no further than a shoulder can: %s', (_, lying) => {
  it.each([-0.4, -0.9])('is packed at a pitch of %s', (pitch) => {
    const scene = handScene(lying)
    scene.hands.take(1, scene.item.body.translation())
    scene.go(1.8)
    scene.player.pitch = pitch
    scene.go(0.5)
    let worst = { beyond: -Infinity, at: '' }
    const seen = ({ pose }: Picture): void => {
      for (const side of SIDES) {
        const { armTurned, elbow } = jointsOf(pose, side)
        if (elbow < HARDLY_BENT) continue
        const [least, most] = LIMITS.armTurned
        const beyond = Math.max(least - armTurned, armTurned - most)
        if (beyond > worst.beyond) worst = { beyond, at: `${side} arm turned by ${armTurned.toFixed(2)}, elbow bent by ${elbow.toFixed(2)}` }
      }
    }
    scene.hands.putAway()
    scene.go(1.6, seen)
    expect(scene.hands.item, 'it is in the backpack').toBeNull()
    expect(worst.beyond, 'the elbow was bent on the way').toBeGreaterThan(-Infinity)
    expect(worst.beyond, worst.at).toBeLessThan(0)
  })
})
