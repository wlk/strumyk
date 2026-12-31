import { beforeAll, describe, expect, it } from 'vitest'
import { add, quatFromYaw, rotate, vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { SIDES } from '../src/player/skeleton'
import { spinsOf } from './bodyWatch'
import { askew, beyondHuman, handScene, type Lying, type Picture } from './handScene'

beforeAll(loadRapier)

type Scene = ReturnType<typeof handScene>
const THINGS: Readonly<Record<string, Lying>> = {
  'a small stone': { kind: 'rock', size: 0.5, at: vec3(0, 0.1, -0.8) },
  'a stone for one hand': { kind: 'rock', size: 0.75, variant: 1, at: vec3(0.1, 0.1, -0.7), turn: quatFromYaw(1) },
  'a stone for two hands': { kind: 'rock', size: 1.2, at: vec3(0, 0.2, -0.8) },
  'a heavy stone': { kind: 'rock', size: 1.8, variant: 2, at: vec3(0, 0.3, -0.85) },
  'a stick that points ahead': { kind: 'stick', size: 1, at: vec3(0, 0.1, -0.8), turn: quatFromYaw(1.5) },
  'a stick that lies across': { kind: 'stick', size: 1, variant: 1, at: vec3(0, 0.1, -0.8) },
  'a slab of bark that lies across': { kind: 'bark', size: 1, at: vec3(0, 0.1, -0.8) },
  'a slab of bark that points ahead': { kind: 'bark', size: 1.1, variant: 3, at: vec3(0.1, 0.1, -0.75), turn: quatFromYaw(1.5) },
  'a fungus': { kind: 'fungus', size: 1, at: vec3(0, 0.1, -0.8) },
  'a cushion of moss': { kind: 'moss', size: 1, at: vec3(0.1, 0.1, -0.75) },
}

/** Degrees: a hand that lies further askew on what it holds than this can be seen to. */
const ASKEW = 6
/** Looks at every picture and remembers by how much the worst one goes beyond what people can do, and how the hands lie on the thing in the end. */
const watch = () => {
  let worst = { beyond: -Infinity, at: '' }
  const [hands, ends] = [new Map<string, number>(), new Map<string, number>()]
  return {
    seen: (what: string) => (picture: Picture): void => SIDES.forEach((side) => {
      const { pose, handling } = picture
      const isThere = handling.grips[side] !== null || what === 'afterwards'
      hands.set(what, (hands.get(what) ?? 0) + (isThere ? 1 : 0))
      if (!isThere) return
      ends.set(`${what}, ${side}`, askew(picture, side))
      const arm = beyondHuman(pose, side)
      if (arm.beyond > worst.beyond) worst = { beyond: arm.beyond, at: `${what}, ${side}: ${arm.what}` }
    }),
    worst: () => {
      // Hands that hold nothing would pass every test.
      for (const [what, count] of hands) expect(count, `hands ${what}`).toBeGreaterThan(0)
      // No wrist would break if the hands did not hold it at all.
      for (const [what, off] of ends) expect(off, `askew when it was ${what}`).toBeLessThan(ASKEW)
      return worst
    },
  }
}
const take = (scene: Scene): void => { scene.hands.take(1, scene.item.body.translation()) }
const draw = (scene: Scene, seen: (picture: Picture) => void, charge = 1): void => {
  for (let t = 0; t < charge * 0.9; t += STEP) {
    scene.player.charge = t / 0.9
    seen(scene.step())
  }
}

describe.each(Object.entries(THINGS))('no wrist is bent further than a person can: %s', (_, lying) => {
  it('is picked up and carried, whatever the player looks at', () => {
    const scene = handScene(lying)
    const { seen, worst } = watch()
    take(scene)
    scene.go(1.8, seen('picked up'))
    for (const pitch of [0.5, 0.2, 0, -0.4, -0.8, -1.2]) {
      scene.player.pitch = pitch
      scene.go(0.4, seen(`carried at ${pitch}`))
    }
    expect(worst().beyond, worst().at).toBeLessThan(0)
  })

  it.each([0, -0.4, 0.35])('is thrown at a pitch of %s', (pitch) => {
    for (const charge of [1, 0.35, 0]) {
      const scene = handScene(lying)
      const { seen, worst } = watch()
      take(scene)
      scene.go(1.8)
      scene.player.pitch = pitch
      scene.go(0.4)
      draw(scene, seen('drawn back'), charge)
      scene.hands.throwHeld(scene.view(), charge)
      scene.player.charge = 0
      while (scene.hands.work.launch) seen('thrown')(scene.step())
      scene.go(0.8, seen('afterwards'))
      expect(worst().beyond, `charge ${charge}, ${worst().at}`).toBeLessThan(0)
    }
  })

  it('comes down on something', () => {
    for (const pitch of [0, -0.6]) {
      const scene = handScene(lying)
      const { seen, worst } = watch()
      take(scene)
      scene.go(1.8)
      scene.player.pitch = pitch
      scene.go(0.4)
      scene.hands.startSwing()
      scene.go(0.6, seen('brought down'))
      expect(worst().beyond, `pitch ${pitch}, ${worst().at}`).toBeLessThan(0)
    }
  })
})

/** Radians per second: a hand that is thrown open turns about half as fast. */
const FLIPS = 40
describe.each(Object.entries(THINGS))('no hand flips round within a moment: %s', (_, lying) => {
  it.each<readonly [string, (scene: Scene) => void]>([
    ['laid down', ({ hands, view }) => { hands.drop(view()) }], ['thrown', ({ hands, view }) => { hands.throwHeld(view(), 0.6) }], ['packed', ({ hands }) => { hands.putAway() }],
  ])('is taken, carried and %s', (what, letGo) => {
    for (const pitch of [-0.4, -0.9]) {
      const scene = handScene(lying)
      let [before, worst] = [scene.step().pose, { speed: 0, at: '' }]
      const seen = (when: string) => ({ pose }: Picture): void => {
        for (const side of SIDES) for (const [bone, speed] of spinsOf(before, pose, side)) if (bone === 'hand' && speed > worst.speed) worst = { speed, at: `${side}, ${when}` }
        before = pose
      }
      take(scene)
      scene.go(1.8, seen('taken'))
      scene.player.pitch = pitch
      scene.go(0.5, seen('carried'))
      letGo(scene)
      scene.go(1.6, seen(what))
      expect(worst.speed, `${worst.at}, pitch ${pitch}`).toBeLessThan(FLIPS)
    }
  })
})

describe('no wrist is bent further than a person can: wood is dragged', () => {
  /** `beside`: from where it is balanced, metres along the wood. */
  const drag = (lying: Lying, beside?: number) => {
    const scene = handScene(lying)
    const { seen, worst } = watch()
    const { body } = scene.item
    if (beside === undefined) take(scene)
    else scene.hands.take(1, add(body.worldCom(), rotate(body.rotation(), vec3(beside, 0, 0))))
    scene.go(2, seen('taken'))
    scene.go(2, (picture) => {
      scene.player.feet = vec3(0, 0, scene.player.feet.z + 0.9 * scene.hands.slowdown(vec3(0, 0, 1)) * STEP)
      seen('pulled')(picture)
    })
    return worst()
  }

  it('a log by its end, in every direction: it slopes, and the hands slide to where that is easy', () => {
    for (const { variant, size, beside } of [{ variant: 1, size: 1, beside: 0.5 }, { variant: 2, size: 1, beside: -0.5 }, { variant: 4, size: 0.8, beside: 0.5 }, { variant: 4, size: 1, beside: -0.5 }]) {
      for (let turn = 0; turn < Math.PI * 2; turn += 0.8) {
        const { beyond, at } = drag({ kind: 'log', variant, size, at: vec3(0, 0.2, -0.9), turn: quatFromYaw(turn) }, beside)
        // For a moment on the way there it may be a little more.
        expect(beyond, `log ${variant}, taken ${beside} m beside the middle, turned ${turn.toFixed(1)}, ${at}`).toBeLessThan(11)
      }
    }
  })

  it.each([{ variant: 1, size: 1 }, { variant: 2, size: 0.9 }, { variant: 4, size: 0.7 }])('log $variant, in every direction', (log) => {
    for (let turn = 0; turn < Math.PI * 2; turn += 0.4) {
      const { beyond, at } = drag({ ...log, kind: 'log', at: vec3(0, 0.2, -0.9), turn: quatFromYaw(turn) })
      expect(beyond, `turned ${turn.toFixed(1)}, ${at}`).toBeLessThan(0)
    }
  })

  it.each([0, 1, 2, 3, 4])('branch %i, in every direction: two hands keep it level although twigs are in the way at the middle', (variant) => {
    for (let turn = 0; turn < Math.PI * 2; turn += 0.4) {
      const { beyond, at } = drag({ kind: 'branch', size: 1.1, variant, at: vec3(0, 0.2, -0.9), turn: quatFromYaw(turn) })
      // Just when it comes up a wrist may do a little more.
      expect(beyond, `turned ${turn.toFixed(1)}, ${at}`).toBeLessThan(6)
    }
  })

  it('a branch that lies across', () => {
    for (const variant of [0, 1, 2, 3]) {
      for (const turn of [-0.4, 0, 0.4]) {
        const { beyond, at } = drag({ kind: 'branch', size: 0.9, variant, at: vec3(0, 0.2, -0.9), turn: quatFromYaw(turn) })
        expect(beyond, `branch ${variant}, turned ${turn}, ${at}`).toBeLessThan(0)
      }
    }
  })
})
