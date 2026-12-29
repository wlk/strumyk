import { beforeAll, describe, expect, it } from 'vitest'
import { add, cross, distance, dot, length, lerp3, normalize, quatFromYaw, rotate, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { roomOn } from '../src/player/alongWood'
import { SIDES, type Bone } from '../src/player/skeleton'
import { ITEM_SHAPES } from '../src/world/itemShapes'
import { elbowIn, fingerEnds, handScene, heightIn, type Lying, type Picture } from './handScene'
import { barkOf } from './wood'

beforeAll(loadRapier)

type Scene = ReturnType<typeof handScene>
const WOOD: readonly Lying[] = [
  { kind: 'branch', size: 1, at: vec3(0, 0.2, -0.9) },
  { kind: 'branch', size: 1, variant: 2, at: vec3(0, 0.2, -1), turn: quatFromYaw(1.4) },
  { kind: 'log', size: 1, variant: 0, at: vec3(0, 0.2, -0.8), turn: quatFromYaw(0.5) },
  { kind: 'log', size: 1, variant: 2, at: vec3(0.1, 0.2, -0.9), turn: quatFromYaw(2.6) },
  { kind: 'log', size: 1, variant: 4, at: vec3(0, 0.25, -0.9) },
  // It points away from the player, and its middle is nearly out of reach.
  { kind: 'branch', size: 1, variant: 3, at: vec3(0, 0.2, -0.9), turn: quatFromYaw(4.68) },
]
/** Room between the bark and the hips, thighs and shins of a player, metres. */
const roomBeside = (scene: Scene, picture: Picture): number => {
  const bark = barkOf(scene.item, picture.at)
  const bone = (name: Bone): Vec3 => picture.pose.get(name)!.position
  const parts: readonly (readonly [Vec3, Vec3, number])[] = [
    [bone('pelvis'), lerp3(bone('pelvis'), bone('chest'), 0.7), 0.13],
    ...SIDES.flatMap((side) => [[bone(`${side}:thigh`), bone(`${side}:shin`), 0.08], [bone(`${side}:shin`), bone(`${side}:foot`), 0.055]] as const),
  ]
  return Math.min(...parts.flatMap(([from, to, radius]) => [0, 0.25, 0.5, 0.75, 1].map((t) => bark(lerp3(from, to, t)) - radius)))
}
const grab = (lying: Lying): Scene => {
  const scene = handScene(lying)
  scene.hands.take(1, scene.item.body.translation())
  return scene
}

describe('dragging wood', () => {
  it('both hands take hold of it where it lies, and nothing moves before they are there', () => {
    for (const lying of WOOD) {
      const scene = grab(lying)
      const start = scene.item.body.translation()
      const name = `${lying.kind} ${lying.variant ?? 0}`
      let arrived = false
      scene.go(1, (picture) => {
        const { grips, reaching } = picture.handling
        if (!arrived && (reaching.right?.hand ?? 1) < 1) {
          // A round log may still roll a little by itself.
          expect(distance(scene.item.body.translation(), start), name).toBeLessThan(0.03)
          return
        }
        arrived = true
        const bark = barkOf(scene.item, picture.at)
        for (const side of SIDES) {
          expect(distance(picture.pose.get(`${side}:hand`)!.position, grips[side]!.position), `${name}, ${side}`).toBeLessThan(0.01)
          const room = fingerEnds(side, grips[side]!).map(({ at, glove }) => bark(at) - glove)
          expect(Math.min(...room), `${name}, ${side}`).toBeGreaterThan(-0.02)
          expect(Math.min(...room), `${name}, ${side}`).toBeLessThan(0.01)
        }
      })
      expect(arrived, name).toBe(true)
    }
  })

  it('hands close around bare wood: not where a twig grows out of it, and not beyond its ends', () => {
    for (const kind of ['branch', 'log', 'stick'] as const) {
      ITEM_SHAPES[kind].forEach((shape, variant) => {
        if (shape.kind === 'rock') return
        const [size, main] = [0.9, shape.limbs[0]!]
        const [from, to] = [main[0]!.x * size, main.at(-1)!.x * size]
        for (let share = 0; share <= 1; share += 0.05) {
          const wished = from + (to - from) * share
          for (const hands of [[0], [-0.12, 0.12]]) {
            const x = roomOn(shape, size, wished, hands)
            const name = `${kind} ${variant}, wished ${wished.toFixed(2)}, got ${x.toFixed(2)}`
            for (const hand of hands) {
              expect(x + hand, name).toBeGreaterThan(from + 0.04)
              expect(x + hand, name).toBeLessThan(to - 0.04)
              for (const { x: root } of shape.limbs.slice(1).map((limb) => limb[0]!)) expect(Math.abs(x + hand - root * size), name).toBeGreaterThan(0.045)
            }
            // Not far from where somebody has aimed at.
            expect(Math.abs(x - Math.min(to - 0.17, Math.max(from + 0.17, wished))), name).toBeLessThan(0.2)
          }
        }
      })
    }
  })

  it('is lifted by the hands and follows a player who walks backwards', () => {
    for (const lying of WOOD) {
      const scene = grab(lying)
      const name = `${lying.kind} ${lying.variant ?? 0}`
      scene.go(1)
      const from = scene.item.body.translation().z
      scene.go(3, () => { scene.player.feet = vec3(0, 0, scene.player.feet.z + 0.9 * scene.hands.slowdown(vec3(0, 0, 1)) * STEP) })
      expect(scene.hands.state.mode, name).toBe('dragging')
      expect(scene.item.body.translation().z, name).toBeGreaterThan(from + 0.4)
    }
  })

  it('goes past the body when it points at the player, not through it', () => {
    for (const lying of [{ kind: 'log', size: 1, variant: 1 }, { kind: 'log', size: 0.8, variant: 2 }, { kind: 'branch', size: 0.8, variant: 1 }, { kind: 'branch', size: 1, variant: 3 }] as const) {
      for (let turn = 0; turn < Math.PI * 2; turn += 0.52) {
        const scene = grab({ ...lying, at: vec3(0, 0.2, -0.9), turn: quatFromYaw(turn) })
        scene.go(2.5)
        let closest = Infinity
        scene.go(2.5, (picture) => {
          scene.player.feet = vec3(0, 0, scene.player.feet.z + 0.9 * scene.hands.slowdown(vec3(0, 0, 1)) * STEP)
          closest = Math.min(closest, roomBeside(scene, picture))
        })
        const name = `${lying.kind} ${lying.variant}, turned ${turn.toFixed(2)}`
        expect(scene.hands.state.mode, name).toBe('dragging')
        expect(closest, name).toBeGreaterThan(-0.03)
      }
    }
  })

  it('holds wood where it is balanced, although somebody has aimed beside that place: then it stays level in the air', () => {
    for (const variant of [0, 1, 2, 3]) for (const turn of [0, Math.PI / 2, 4]) for (const beside of [-0.2, 0, 0.2]) {
      const scene = handScene({ kind: 'log', size: 1, variant, at: vec3(0, 0.25, -1.05), turn: quatFromYaw(turn) })
      const { body } = scene.item
      scene.hands.take(1, add(body.worldCom() as Vec3, rotate(body.rotation(), vec3(beside, 0, 0))))
      scene.go(3)
      const name = `log ${variant}, turned ${turn.toFixed(1)}, taken ${beside} m beside the middle`
      expect(body.translation().y, name).toBeGreaterThan(0.6)
      // Where it is crooked the hands have to go a little further.
      expect(Math.abs(rotate(body.rotation(), vec3(1, 0, 0)).y), name).toBeLessThan(0.25)
    }
  })

  it('is dragged by the end that somebody takes, and never held behind the middle, where it would hang down on their feet', () => {
    // It points at the player. The far end of the wood is that of its positive x.
    const take = (from: number): Vec3 => {
      const scene = handScene({ kind: 'log', size: 1, variant: 2, at: vec3(0, 0.25, -1.2), turn: quatFromYaw(Math.PI / 2) })
      const { body } = scene.item
      scene.hands.take(1, add(body.worldCom() as Vec3, rotate(body.rotation(), vec3(from, 0, 0))))
      scene.go(3)
      return rotate(body.rotation(), vec3(1, 0, 0))
    }
    // By the end that is close: the other one stays on the ground.
    expect(take(-0.7).y).toBeLessThan(-0.25)
    expect(Math.abs(take(0.5).y)).toBeLessThan(0.17)
  })

  it('light wood is held at the height of the elbows: the back stays straight, and the hands are in the picture of somebody who looks a little down', () => {
    for (const lying of [{ kind: 'branch', size: 0.8, variant: 1 }, { kind: 'branch', size: 1, variant: 2 }, { kind: 'log', size: 0.6, variant: 1 }] as const) for (const turn of [0, 0.8, Math.PI / 2, 2.4, Math.PI, 4.5]) {
      const scene = grab({ ...lying, at: vec3(0, 0.2, -0.9), turn: quatFromYaw(turn) })
      const isAcross = Math.abs(Math.cos(turn)) > 0.9
      scene.player.pitch = isAcross ? -0.5 : -0.65
      const { pose, view } = scene.go(3)
      const name = `${lying.kind} ${lying.variant}, turned ${turn.toFixed(1)}`
      const heights = SIDES.map((side) => heightIn(view, pose.get(`${side}:hand`)!.position))
      // Of wood that goes past the body one hand is ahead, and the other one beside the hip.
      expect(isAcross ? Math.min(...heights) : Math.max(...heights), name).toBeGreaterThan(-1)
      if (isAcross) for (const side of SIDES) expect(elbowIn(pose, side), `${name}, ${side}`).toBeLessThan(155)
      expect(rotate(pose.get('chest')!.rotation, vec3(0, 1, 0)).y, name).toBeGreaterThan(Math.cos(0.2))
    }
  })

  it('arms do not get longer: wood that does not move holds the player back', () => {
    const scene = grab(WOOD[0]!)
    // Until it has come up: something that is locked while it moves keeps its speed.
    scene.go(3)
    scene.item.body.setLinvel(vec3(0, 0, 0), true)
    scene.item.body.lockTranslations(true, true)
    expect(scene.hands.slowdown(vec3(0, 0, -1))).toBeGreaterThan(0.5)
    scene.go(4, () => { scene.player.feet = vec3(0, 0, scene.player.feet.z + 2 * scene.hands.slowdown(vec3(0, 0, 1)) * STEP) })
    expect(scene.hands.state.mode).toBe('dragging')
    expect(scene.hands.slowdown(vec3(0, 0, 1))).toBeLessThan(0.1)
    const { pose, handling } = scene.step()
    for (const side of SIDES) expect(distance(pose.get(`${side}:hand`)!.position, handling.grips[side]!.position)).toBeLessThan(0.02)
  })

  it('is taken from above or from both sides, however it lies, with the thumbs ahead or to the middle of the body', () => {
    for (let turn = 0; turn < Math.PI * 2; turn += 0.35) {
      const scene = grab({ kind: 'log', size: 1, variant: 2, at: vec3(0, 0.2, -0.9), turn: quatFromYaw(turn) })
      const touch: Picture[] = []
      scene.go(0.9, (picture) => { if ((picture.handling.reaching.right?.hand ?? 1) >= 1 && !touch.length) touch.push(picture) })
      const { left, right } = touch[0]!.handling.grips
      for (const [side, grip] of [['left', left!], ['right', right!]] as const) {
        const thumb = rotate(grip.rotation, vec3(0, 0, -1))
        const palm = rotate(grip.rotation, vec3(side === 'right' ? -1 : 1, 0, 0))
        // Nobody gets below something that lies on the ground.
        expect(palm.y, `turned ${turn}, ${side}`).toBeLessThan(0.3)
        expect(grip.position.y, `turned ${turn}, ${side}`).toBeGreaterThan(0.1)
        expect(dot(thumb, normalize(vec3(side === 'right' ? -0.8 : 0.8, 0, -0.6))), `turned ${turn}, ${side}`).toBeGreaterThan(-0.5)
      }
      // Side by side on the wood, or one on each side of it.
      expect(length(cross(sub(left!.position, right!.position), rotate(scene.item.body.rotation(), vec3(1, 0, 0))))).toBeLessThan(0.25)
    }
  })
})
