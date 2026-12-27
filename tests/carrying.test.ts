import { beforeAll, describe, expect, it } from 'vitest'
import { add, rotate, sub, vec3 } from '../src/core/math'
import { loadRapier } from '../src/physics/physicsWorld'
import { TWO_HANDED } from '../src/player/grips'
import { SIDES, type Bone } from '../src/player/skeleton'
import { elbowIn, handScene, heightIn, type Lying } from './handScene'

beforeAll(loadRapier)

const STONES: readonly Lying[] = [0.5, 0.75, 1, 1.15, 1.3, 1.5].flatMap((size) => [0, 2].map((variant): Lying => ({ kind: 'rock', size, variant, at: vec3(0, 0.2, -0.8) })))
const nameOf = ({ size, variant }: Lying): string => `stone ${variant} x${size}`
const carry = (lying: Lying, pitch: number) => {
  const scene = handScene(lying)
  scene.hands.take(1, scene.item.body.translation())
  scene.go(1.9)
  scene.player.pitch = pitch
  scene.go(0.6)
  return { ...scene, picture: scene.step() }
}

describe('carrying', () => {
  it('nobody carries a stone with straight arms, or with the hands at the shoulders', () => {
    for (const lying of STONES) for (const pitch of [0.2, 0, -0.2]) {
      const { picture, item } = carry(lying, pitch)
      for (const side of SIDES) {
        if (!picture.handling.grips[side]) continue
        expect(elbowIn(picture.pose, side), `${nameOf(lying)}, ${side}, pitch ${pitch}`).toBeLessThan(item.mass > TWO_HANDED ? 138 : 146)
        expect(elbowIn(picture.pose, side), `${nameOf(lying)}, ${side}, pitch ${pitch}`).toBeGreaterThan(75)
      }
    }
  })

  it('whoever looks ahead sees the thing and the fingers around it at the lower edge of the picture, and the forest above it', () => {
    for (const lying of [...STONES, { kind: 'stick', size: 1, at: vec3(0, 0.1, -0.8) } as const]) {
      // What is really heavy hangs lower. Its hands are seen by somebody who looks at the way ahead.
      const { picture, item } = carry(lying, lying.size > 1.3 ? -0.25 : 0)
      const name = `${lying.kind} ${lying.variant ?? 0} x${lying.size}`
      const seen = (bone: Bone): number => heightIn(picture.view, picture.pose.get(bone)!.position)
      for (const side of SIDES) {
        if (!picture.handling.grips[side]) continue
        const highest = Math.max(...[10, 11, 12, 20, 21, 22, 0, 1, 2].map((n) => seen(`${side}:finger${Math.floor(n / 10)}${n % 10}` as Bone)))
        expect(highest, `${name}, ${side}`).toBeGreaterThan(-1)
      }
      if (item.shape.kind !== 'rock') continue
      const top = heightIn(picture.view, add(item.body.translation(), vec3(0, item.shape.radii.y * item.scale, 0)))
      expect(top, name).toBeGreaterThan(-0.8)
      expect(top, name).toBeLessThan(-0.3)
    }
  })

  it('a heavy stone in front of the body is balanced by a trunk that leans back, a light one is not', () => {
    const leanOf = (lying: Lying): number => {
      const { picture } = carry(lying, 0)
      const chest = picture.pose.get('chest')!
      // Forward is -z.
      return -rotate(chest.rotation, vec3(0, 1, 0)).z
    }
    const [light, heavy] = [leanOf(STONES[0]!), leanOf(STONES[8]!)]
    expect(light).toBeGreaterThan(-0.03)
    expect(heavy).toBeLessThan(light - 0.08)
    expect(heavy).toBeGreaterThan(-0.25)
  })

  it('a thing in the hands never gets into the body', () => {
    for (const lying of STONES) for (const pitch of [0.3, 0, -0.6, -1.2]) {
      const { picture, item } = carry(lying, pitch)
      if (item.shape.kind !== 'rock') continue
      const chest = picture.pose.get('chest')!.position
      const back = sub(chest, item.body.translation())
      // The jacket is 0.13 m deep in front of the spine.
      expect(back.z - item.shape.radii.x * item.scale, `${nameOf(lying)}, pitch ${pitch}`).toBeGreaterThan(0.02)
    }
  })
})
