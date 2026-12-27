import { beforeAll, describe, expect, it } from 'vitest'
import { cross, length, normalize, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier } from '../src/physics/physicsWorld'
import { SIDES } from '../src/player/skeleton'
import { fingerEnds, handScene } from './handScene'

beforeAll(loadRapier)

const FAR_AWAY = { kind: 'stick', size: 1, at: vec3(5, 0.1, 5) } as const
/** Somebody in front of a trunk who shakes it. */
const atTree = (radius: number, away: number, top: Vec3 = vec3(0, 8, -away)) => {
  const scene = handScene(FAR_AWAY)
  const foot = vec3(0, 0, -away)
  scene.world.addCapsule(foot, top, radius, { type: 'tree', id: 7 })
  scene.player.pitch = 0
  scene.go(0.1)
  const aim = scene.hands.aim(scene.view())
  if (aim?.type !== 'tree') throw new Error('No tree in reach')
  const axis = normalize(sub(top, foot))
  scene.hands.startShake(aim.point)
  return { ...scene, bark: (point: Vec3): number => length(cross(sub(point, foot), axis)) - radius }
}

describe('shaking a tree', () => {
  // A hazel, a young hornbeam, an old beech, and one that leans.
  it.each([
    { radius: 0.035, away: 1 }, { radius: 0.12, away: 1.2 }, { radius: 0.32, away: 1.5 }, { radius: 0.15, away: 1.2, top: vec3(0.5, 8, -1.6) },
  ])('both hands lie on a trunk of radius $radius all the time', ({ radius, away, top }) => {
    const { go, bark } = atTree(radius, away, top)
    let touched = 0
    go(1, ({ handling, pose }) => {
      for (const side of SIDES) {
        const grip = handling.grips[side]
        if (!grip || (handling.reaching[side]?.hand ?? 1) < 1) continue
        touched++
        expect(length(sub(pose.get(`${side}:hand`)!.position, grip.position))).toBeLessThan(0.005)
        const room = fingerEnds(side, grip).map(({ finger, at, glove }) => ({ finger, gap: bark(at) - glove }))
        expect(Math.min(...room.map(({ gap }) => gap))).toBeGreaterThan(-0.012)
        const touching = [0, 1, 2, 3, 4].filter((n) => room.some(({ finger, gap }) => finger === n && gap < 0.008))
        expect(touching.length).toBeGreaterThanOrEqual(4)
      }
    })
    expect(touched).toBeGreaterThan(30)
  })

  it('the body rocks to and fro, and stands upright again at the end', () => {
    const { go, hands } = atTree(0.15, 1.2)
    const leaned: number[] = []
    go(1.5, () => leaned.push(-hands.bendAt().z))
    const turns = leaned.slice(20, 50).filter((lean, i, all) => i > 0 && i < all.length - 1 && (lean - all[i - 1]!) * (all[i + 1]! - lean) < 0)
    expect(turns.length).toBeGreaterThanOrEqual(3)
    expect(Math.max(...leaned)).toBeGreaterThan(0.1)
    expect(leaned.at(-1)!).toBeLessThan(0.03)
    expect(hands.shaking).toBeNull()
  })
})
