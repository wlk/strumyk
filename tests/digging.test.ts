import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { add, cross, dot, length, normalize, quatFromAxis, quatFromYaw, quatMultiply, rotate, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { STROKE_SECONDS } from '../src/player/digging'
import { SIDES, type Side } from '../src/player/skeleton'
import { SHOVEL } from '../src/world/itemShapes'
import { beyondHuman, elbowIn, fingerEnds, handScene, heightIn, type Picture } from './handScene'

beforeAll(loadRapier)

type Scene = ReturnType<typeof handScene>
const withShovel = (pitch = -0.85): Scene => {
  const scene = handScene({ kind: 'shovel', size: 1, at: vec3(0, 0.3, -0.9) })
  scene.hands.take(1, scene.item.body.translation())
  scene.go(2)
  scene.player.pitch = pitch
  scene.go(0.6)
  return scene
}
const onShovel = ({ at }: Picture, x: number): Vec3 => add(at.position, rotate(at.rotation, vec3(x, 0, 0)))
/** The point of the ground that a player who does not bend sees in the middle of the picture. */
const spotOf = (scene: Scene): Vec3 => {
  const { eye, direction } = scene.view()
  return vec3(eye.x - (direction.x * eye.y) / direction.y, 0, eye.z - (direction.z * eye.y) / direction.y)
}
const worstArm = (picture: Picture): number => Math.max(...SIDES.map((side) => beyondHuman(picture.pose, side).beyond))
/** Room between the fingers of a glove and what they hold, metres: the bar at the end of the handle in the right hand, the handle in the left one. */
const roomIn = ({ at, handling }: Picture, side: Side): number => {
  const [axis, place, radius] = side === 'right' ? [vec3(0, 0, 1), vec3(SHOVEL.grip, 0, 0), SHOVEL.bar.radius] : [vec3(1, 0, 0), vec3(0, 0, 0), SHOVEL.handle]
  const [way, middle] = [rotate(at.rotation, axis), add(at.position, rotate(at.rotation, place))]
  return Math.min(...fingerEnds(side, handling.grips[side]!).map((end) => length(cross(sub(end.at, middle), way)) - radius - end.glove))
}
/** How far the left hand is from the bar, along the handle. */
const leftOn = ({ at, handling }: Picture): number => dot(sub(handling.grips.left!.position, at.position), rotate(at.rotation, vec3(1, 0, 0))) - SHOVEL.grip

describe('taking a shovel', () => {
  /** Stuck in the soil, as it is found, or lying on the ground. */
  const found = (yaw: number, stands: boolean): Scene => {
    const scene = handScene({ kind: 'shovel', size: 1, at: vec3(0, 0.3, -0.9), turn: quatFromYaw(yaw) })
    if (!stands) return scene
    scene.item.body.setBodyType(RAPIER.RigidBodyType.Fixed, false)
    scene.item.body.setTranslation(vec3(0, 0.49, -0.9), false)
    scene.item.body.setRotation(quatMultiply(quatFromYaw(yaw), quatFromAxis(vec3(0, 0, 1), -Math.PI / 2)), false)
    return scene
  }

  it.each([true, false])('the right hand closes around the bar at its end (stuck in the soil: %s)', (stands) => {
    for (let yaw = 0; yaw < 6.2; yaw += 0.6) {
      const scene = found(yaw, stands)
      scene.hands.take(1, scene.item.body.translation())
      let touched = 0
      scene.go(2, (picture) => {
        const { grips, reaching } = picture.handling
        if (!grips.right || (reaching.right?.hand ?? 1) < 1) return
        touched++
        expect(Math.abs(roomIn(picture, 'right')), `yaw ${yaw.toFixed(1)}`).toBeLessThan(0.008)
        const arm = beyondHuman(picture.pose, 'right')
        expect(arm.beyond, `yaw ${yaw.toFixed(1)}: ${arm.what}`).toBeLessThan(0)
      })
      expect(touched * STEP).toBeGreaterThan(0.6)
    }
  })
})

describe('a shovel in the hands', () => {
  it('is held at the bar and at the handle, without bending arms and wrists further than people can', () => {
    const scene = withShovel()
    for (const pitch of [0.4, 0, -0.2, -0.5, -0.85, -1.2, -1.5]) {
      scene.player.pitch = pitch
      scene.go(0.8)
      const picture = scene.step()
      expect(worstArm(picture), `pitch ${pitch}`).toBeLessThan(0)
      for (const side of SIDES) {
        expect(elbowIn(picture.pose, side), `pitch ${pitch}, ${side}`).toBeGreaterThan(60)
        expect(Math.abs(roomIn(picture, side)), `pitch ${pitch}, ${side}`).toBeLessThan(0.006)
        expect(length(sub(picture.pose.get(`${side}:hand`)!.position, picture.handling.grips[side]!.position)), `pitch ${pitch}, ${side}`).toBeLessThan(0.005)
      }
      // Both hands on the handle, far enough apart to carry something with the blade.
      expect(leftOn(picture), `pitch ${pitch}`).toBeGreaterThan(0.2)
      expect(leftOn(picture), `pitch ${pitch}`).toBeLessThan(SHOVEL.neck - SHOVEL.grip - 0.1)
    }
  })

  it('shows its blade to somebody who looks ahead, and never sticks in the ground', () => {
    const scene = withShovel(0)
    const picture = scene.step()
    const seen = heightIn({ eye: add(scene.view().eye, scene.hands.bendAt()), direction: scene.view().direction }, onShovel(picture, SHOVEL.tip))
    expect(seen).toBeGreaterThan(-0.9)
    expect(seen).toBeLessThan(-0.2)
    for (const pitch of [-0.5, -0.9, -1.3]) {
      scene.player.pitch = pitch
      scene.go(0.8)
      expect(onShovel(scene.step(), SHOVEL.tip).y, `pitch ${pitch}`).toBeGreaterThan(0.02)
    }
  })
})

describe('digging', () => {
  /** Everything from the key to the end of the first stroke, with the time until the blade is in the ground. */
  const stroke = (scene: Scene, action: 'dig' | 'heap', spot = spotOf(scene)) => {
    const until = scene.hands.startStroke(action, spot)
    const pictures: Picture[] = []
    scene.go(until + STROKE_SECONDS / 2, (picture) => pictures.push(picture))
    return { spot, until, pictures, bite: pictures[Math.round(until / STEP) - 1]! }
  }

  it('the blade goes into the ground under the crosshair, and comes out again', () => {
    for (const pitch of [-0.7, -0.85, -1, -1.25]) {
      const scene = withShovel(pitch)
      const { spot, pictures, bite } = stroke(scene, 'dig')
      const tip = onShovel(bite, SHOVEL.tip)
      expect(Math.hypot(tip.x - spot.x, tip.z - spot.z), `pitch ${pitch}`).toBeLessThan(0.1)
      expect(tip.y, `pitch ${pitch}`).toBeLessThan(-0.04)
      expect(tip.y, `pitch ${pitch}`).toBeGreaterThan(-0.25)
      expect(onShovel(pictures.at(-1)!, SHOVEL.tip).y, `pitch ${pitch}`).toBeGreaterThan(0.08)
    }
  })

  it('the player bends down to it, with both hands on the handle and feet on the ground', () => {
    const scene = withShovel()
    const upright = scene.step().pose.get('chest')!.position.y
    const { pictures, bite } = stroke(scene, 'dig')
    expect(bite.pose.get('chest')!.position.y).toBeLessThan(upright - 0.15)
    for (const picture of pictures) {
      expect(worstArm(picture)).toBeLessThan(0)
      for (const side of SIDES) expect(length(sub(picture.pose.get(`${side}:hand`)!.position, picture.handling.grips[side]!.position))).toBeLessThan(0.012)
    }
  })

  it('the hands stay on the handle when a trunk keeps the body from following the blade', () => {
    for (const after of [0.1, 0.3, 0.5]) {
      const scene = withShovel(-0.7)
      scene.hands.startStroke('dig', spotOf(scene))
      scene.go(after)
      // Somebody who walks past a tree in the middle of a stroke.
      scene.world.addCapsule(vec3(0, -1, -0.6), vec3(0, 4, -0.6), 0.12, { type: 'tree', id: 5 })
      let before = scene.item.body.translation()
      scene.go(1.5, (picture) => {
        const now = scene.item.body.translation()
        expect(length(sub(now, before)) / STEP, `after ${after} s`).toBeLessThan(7)
        before = now
        for (const side of SIDES) expect(length(sub(picture.pose.get(`${side}:hand`)!.position, picture.handling.grips[side]!.position)), `after ${after} s, ${side}`).toBeLessThan(0.05)
      })
    }
  })

  it('goes on without standing up between the strokes, and without a jump', () => {
    const scene = withShovel()
    const spot = spotOf(scene)
    let [before, fastest] = [scene.view().eye, 0]
    const eyes: number[] = []
    const seen = (): void => {
      const eye = add(scene.view().eye, scene.hands.bendAt())
      fastest = Math.max(fastest, length(sub(eye, before)) / STEP)
      before = eye
      eyes.push(eye.y)
    }
    before = add(scene.view().eye, scene.hands.bendAt())
    for (let n = 0; n < 4; n++) {
      scene.hands.startStroke('dig', spot)
      while (scene.hands.isStroking) { scene.step(); seen() }
    }
    const digging = eyes.slice(-Math.round((3 * STROKE_SECONDS) / STEP))
    expect(Math.max(...digging) - Math.min(...digging)).toBeLessThan(0.16)
    scene.go(1.5, seen)
    expect(eyes.at(-1)!).toBeGreaterThan(Math.max(...digging) + 0.1)
    // Somebody who looks through these eyes does not get dizzy.
    expect(fastest).toBeLessThan(2.2)
  })

  it('keeps the spot under the crosshair while the body goes down', () => {
    const scene = withShovel()
    const { spot } = stroke(scene, 'dig')
    const { eye, direction } = scene.view()
    const way = sub(spot, add(eye, scene.hands.bendAt()))
    expect(dot(normalize(way), direction)).toBeGreaterThan(0.99)
  })

  it('soil falls from a blade that is turned over above the spot', () => {
    const scene = withShovel()
    const { spot, bite, pictures } = stroke(scene, 'heap')
    const blade = onShovel(bite, (SHOVEL.neck + SHOVEL.tip) / 2)
    expect(Math.hypot(blade.x - spot.x, blade.z - spot.z)).toBeLessThan(0.25)
    expect(blade.y).toBeGreaterThan(0.1)
    // Whichever side of the blade was up before is down now.
    const face = (picture: Picture): Vec3 => rotate(picture.at.rotation, vec3(0, 1, 0))
    expect(Math.abs(face(pictures[0]!).y)).toBeGreaterThan(0.4)
    expect(face(bite).y / Math.sign(face(pictures[0]!).y)).toBeLessThan(0.1)
    for (const picture of pictures) expect(worstArm(picture)).toBeLessThan(0)
  })
})
