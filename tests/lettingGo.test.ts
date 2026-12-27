import { beforeAll, describe, expect, it } from 'vitest'
import { length, sub, vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { gearScene } from './gearScene'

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
      expect(length(sub(body.translation(), before)), `${after} s, pitch ${pitch}`).toBeLessThan(0.001)
      step()
      // It keeps none of the speed of the hands, and falls.
      if (held) expect(length(body.linvel())).toBeLessThan(0.6)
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
