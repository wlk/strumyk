import { beforeAll, describe, expect, it } from 'vitest'
import { distance, length, normalize, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import type { View } from '../src/player/hands'
import { gearScene } from './gearScene'
import { handScene, type Lying } from './handScene'

beforeAll(loadRapier)

/** Something lies in front of the player, who looks at it. */
const lies = (kind: 'rock' | 'stick', size?: number) => {
  const scene = gearScene()
  scene.put(1, kind, 0.95, 0.1, size)
  scene.go(1.2)
  scene.lookAtItem(1)
  scene.go(0.1)
  const { body } = scene.world.items.get(1)!
  return { ...scene, body }
}

describe('a thing that is let go', () => {
  const kinds = [['a small stone', 'rock', 0.5], ['a heavy stone', 'rock', 1.3], ['a stick', 'stick', 1]] as const
  it.each(kinds)('on its way up falls from where it is, wherever the player looks by then: %s', (_, kind, size) => {
    for (const pitch of [null, -1.3, -0.2]) for (const after of [0.45, 0.6, 0.75, 0.95]) {
      const { gear, player, body, go, step } = lies(kind, size)
      gear.use()
      go(after)
      if (pitch !== null) player.pitch = pitch
      const [before, held] = [body.translation(), body.isKinematic()]
      gear.putDown()
      expect(distance(body.translation(), before), `${after} s, pitch ${pitch}`).toBeLessThan(0.001)
      step()
      // It keeps none of the speed of the hands: only the little that takes it toward the crosshair, and it falls.
      if (held) expect(length(body.linvel())).toBeLessThan(1.5)
    }
  })

  it.each(kinds)('does not fall inside a trunk or behind it, and does not fly away from there: %s', (_, kind, size) => {
    for (const further of [-0.1, 0, 0.1]) {
      const { world, gear, player, body, go } = lies(kind, size)
      gear.use()
      go(2)
      player.pitch = -0.2
      player.yaw = 0
      go(0.5)
      // The hands do not feel the trunk: people walk up to it with what they hold.
      const { x, y, z } = body.translation()
      const trunk = z - further
      world.addCapsule(vec3(x, y - 2, trunk), vec3(x, y + 3, trunk), 0.12, { type: 'tree', id: 7 })
      go(0.3)
      const isOutside = (): void => {
        const now = body.translation()
        expect(Math.hypot(now.x - x, now.z - trunk), `${further} m`).toBeGreaterThan(0.12)
      }
      gear.putDown()
      expect(body.translation().z, `${further} m`).toBeGreaterThan(trunk + 0.1)
      isOutside()
      let fastest = 0
      for (let t = 0; t < 1; t += STEP) {
        go(STEP)
        fastest = Math.max(fastest, Math.hypot(body.linvel().x, body.linvel().z))
      }
      // A stick tips over when it lands, and may roll around the trunk.
      isOutside()
      expect(fastest, `${further} m`).toBeLessThan(2.5)
    }
  })
})

/** How far a thing went since it was at `from`, seen by a player with this view: ahead, and away from the line of sight, metres on the ground. */
const wayFrom = (from: Vec3, to: Vec3, { direction }: View): { readonly ahead: number; readonly aside: number } => {
  const [level, moved] = [normalize(vec3(direction.x, 0, direction.z)), sub(to, from)]
  return { ahead: moved.x * level.x + moved.z * level.z, aside: moved.x * -level.z + moved.z * level.x }
}
/** A player on level ground who holds what lay there, and looks somewhere. */
const holds = (lying: Lying, yaw: number, pitch: number) => {
  const scene = handScene(lying)
  scene.hands.take(1, scene.item.body.translation())
  scene.go(2)
  scene.player.yaw = yaw
  scene.player.pitch = pitch
  scene.go(0.6)
  return scene
}
const SMALL: Lying = { kind: 'rock', size: 0.6, at: vec3(0.1, 0.1, -0.7) }
const HEAVY: Lying = { kind: 'rock', size: 1.5, variant: 3, at: vec3(0.2, 0.2, -1) }
const STICK: Lying = { kind: 'stick', size: 1, at: vec3(0, 0.05, -0.8) }
/** Still in the air after this time, seconds. */
const FALLING = 0.3
/** Wherever people look when they put something down: ahead, down to one side, and a little up to the other. Yaw and pitch, radians. */
const LOOKS = [[0, -0.2], [0.7, -0.6], [-0.5, 0.15]] as const

describe('a thing that is put down', () => {
  const things = [['a small stone', SMALL], ['a heavy stone', HEAVY], ['a stick', STICK]] as const
  it.each(things)('goes a little toward the point under the crosshair, and not far: %s', (_, lying) => {
    for (const [yaw, pitch] of LOOKS) {
      const scene = holds(lying, yaw, pitch)
      const [{ body }, view] = [scene.item, scene.view()]
      const [from, beside] = [body.translation(), wayFrom(view.eye, body.translation(), view).aside]
      expect(scene.hands.drop(view)).toBe(1)
      scene.go(FALLING)
      const { ahead } = wayFrom(from, body.translation(), view)
      expect(ahead, `yaw ${yaw}, pitch ${pitch}`).toBeGreaterThan(0.1)
      expect(ahead, `yaw ${yaw}, pitch ${pitch}`).toBeLessThan(0.45)
      // To where the player looks, not along it: what the right hand held does not stay to the right of that point.
      expect(Math.abs(wayFrom(view.eye, body.translation(), view).aside), `yaw ${yaw}, pitch ${pitch}`).toBeLessThan(Math.abs(beside) + 0.005)
      scene.go(2)
      // A stone rolls a little, and a stick tips over.
      expect(distance(body.translation(), vec3(from.x, body.translation().y, from.z)), `yaw ${yaw}, pitch ${pitch}`).toBeLessThan(1.4)
    }
  })

  it('a stone for both hands goes less far than one for one hand', () => {
    const [small, heavy] = [SMALL, HEAVY].map((lying) => {
      const scene = holds(lying, 0, -0.2)
      const [from, view] = [scene.item.body.translation(), scene.view()]
      scene.hands.drop(view)
      scene.go(FALLING)
      return wayFrom(from, scene.item.body.translation(), view).ahead
    })
    expect(heavy!).toBeLessThan(small! * 0.8)
  })

  it('goes the same way when it comes out of the backpack', () => {
    const { gear, world, player, view, go } = lies('rock')
    gear.use()
    go(2)
    expect(gear.stowHeld()).toBe(true)
    go(2)
    player.yaw = 0.7
    player.pitch = -0.3
    go(0.1)
    gear.dropFrom(0)
    const { body } = world.items.get(1)!
    const from = body.translation()
    go(FALLING)
    expect(wayFrom(from, body.translation(), view()).ahead).toBeGreaterThan(0.1)
  })
})

