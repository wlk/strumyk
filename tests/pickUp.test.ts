import { beforeAll, describe, expect, it } from 'vitest'
import { distance, dot, length, normalize, quatFromYaw, quatInverse, quatMultiply, rotate, sub, vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { fasten, fromPack, placeOn } from '../src/player/pickUp'
import { SIDES, type Side } from '../src/player/skeleton'
import { rockSurface } from '../src/player/touch'
import { place } from './bones'
import { askew, beyondHuman, EYES, fingerEnds, handScene, type Lying, type Picture } from './handScene'

beforeAll(loadRapier)

/** Stones and sticks on the ground around the feet of the player. */
const STONES: readonly Lying[] = [
  { kind: 'rock', size: 0.6, at: vec3(0.1, 0.1, -0.7) },
  { kind: 'rock', size: 0.7, variant: 1, at: vec3(0.35, 0.1, -1.1), turn: quatFromYaw(1) },
  { kind: 'rock', size: 0.7, variant: 2, at: vec3(-0.5, 0.1, -0.8) },
  { kind: 'rock', size: 1.3, at: vec3(0, 0.2, -0.75) },
  { kind: 'rock', size: 1.5, variant: 3, at: vec3(0.2, 0.2, -1), turn: quatFromYaw(2) },
]
const STICKS: readonly Lying[] = [0, 0.8, 1.6, 2.4, 3.2, 4.8].map((turn, i) =>
  ({ kind: 'stick', size: 1, variant: i % 3, at: vec3(0.15 * (i % 2), 0.05, -0.75 - 0.1 * (i % 3)), turn: quatFromYaw(turn) }))

/** Room between the gloves and a stone, for every finger that is drawn. */
const roomOf = (scene: ReturnType<typeof handScene>, { handling, at }: Picture, side: Side): readonly number[] => {
  const { shape, scale } = scene.item
  if (shape.kind !== 'rock') throw new Error('Not a stone')
  const surface = rockSurface(shape, scale)
  const back = quatInverse(at.rotation)
  const ends = fingerEnds(side, handling.grips[side]!)
  return [0, 1, 2, 3, 4].map((finger) => Math.min(...ends.filter((end) => end.finger === finger).map((end) => surface(rotate(back, sub(end.at, at.position))) - end.glove)))
}

describe('picking something up', () => {
  it('the thing stays where it lies until the hands are there, and then goes up with them', () => {
    for (const lying of [...STONES, ...STICKS]) {
      const scene = handScene(lying)
      const start = scene.item.body.translation()
      scene.hands.take(1, start)
      let touched = 0
      let risen = 0
      scene.go(2, (picture) => {
        const { grips, reaching } = picture.handling
        const moved = distance(scene.item.body.translation(), start)
        const there = SIDES.every((side) => (reaching[side]?.hand ?? 1) >= 1)
        if (!there) { expect(moved, `${lying.kind} ${lying.size}`).toBeLessThan(0.005); touched += STEP; return }
        if (risen === 0) risen = touched
        // The arms are long enough: the drawn hand is where the grip is, all the time.
        for (const side of SIDES) if (grips[side]) expect(distance(place(picture.pose, `${side}:hand`), grips[side]!.position), `${lying.kind} ${lying.size}, ${side}`).toBeLessThan(0.004)
      })
      expect(risen).toBeGreaterThan(0.2)
      expect(risen).toBeLessThan(0.75)
      expect(scene.item.body.translation().y).toBeGreaterThan(EYES - 0.75)
    }
  })

  it('hangs in the hands from the moment it leaves the ground, and no longer once they are open: until then the water below shows it', () => {
    for (const lying of [STONES[0]!, STICKS[0]!]) {
      const scene = handScene(lying)
      const { hands, item } = scene
      const isAloft = (): boolean => hands.aloft.includes(item)
      const start = item.body.translation()
      const lies = (): boolean => distance(item.body.translation(), start) < 0.005
      expect(isAloft(), lying.kind).toBe(false)
      hands.take(1, start)
      let reached = 0
      scene.go(2, () => {
        if (!isAloft()) { expect(lies(), lying.kind).toBe(true); reached += STEP }
      })
      expect(reached).toBeGreaterThan(0.2)
      expect(isAloft()).toBe(true)
      hands.drop(scene.view())
      scene.go(1)
      expect(isAloft()).toBe(false)
    }
  })

  it('fingers lie on the stone from the first touch until it is carried', () => {
    for (const lying of STONES) {
      const scene = handScene(lying)
      scene.hands.take(1, lying.at)
      let touching = 0
      scene.go(1.6, (picture) => {
        for (const side of SIDES) {
          if (!picture.handling.grips[side] || (picture.handling.reaching[side]?.hand ?? 1) < 1) continue
          touching += STEP
          const room = roomOf(scene, picture, side)
          expect(room.filter((gap) => gap < 0.006).length).toBeGreaterThanOrEqual(4)
          expect(Math.min(...room)).toBeGreaterThan(-0.012)
        }
      })
      expect(touching).toBeGreaterThan(0.6)
    }
  })

  it('the body bends down to what lies on the ground, with both feet on it, and gets up again', () => {
    const scene = handScene(STONES[0]!)
    const before = scene.go(0.1)
    scene.hands.take(1, STONES[0]!.at)
    let lowest = before
    const after = scene.go(2, (picture) => { if (place(picture.pose, 'chest').y < place(lowest.pose, 'chest').y) lowest = picture })
    expect(place(lowest.pose, 'chest').y).toBeLessThan(place(before.pose, 'chest').y - 0.35)
    for (const side of SIDES) expect(place(lowest.pose, `${side}:foot`).y).toBeLessThan(0.2)
    expect(scene.hands.bendAt()).toEqual(expect.objectContaining({ y: expect.closeTo(0, 2) }))
    expect(place(after.pose, 'chest').y).toBeCloseTo(place(before.pose, 'chest').y, 1)
  })

  it('does not bend for something at the height of the hands', () => {
    const scene = handScene({ kind: 'rock', size: 0.6, at: vec3(0.2, 0.2, -0.6) })
    scene.item.body.setTranslation(vec3(0.2, 1.25, -0.5), true)
    scene.item.body.setGravityScale(0, true)
    scene.item.body.setLinvel(vec3(0, 0, 0), true)
    scene.hands.take(1, scene.item.body.translation())
    scene.go(1.2, () => expect(length(scene.hands.bendAt())).toBeLessThan(0.12))
    expect(scene.hands.isReady).toBe(true)
  })

  it('the head neither jumps nor shakes on the way down and up', () => {
    for (const lying of [...STONES, ...STICKS]) {
      const scene = handScene(lying)
      scene.hands.take(1, lying.at)
      let [last, speed] = [scene.hands.bendAt(), vec3(0, 0, 0)]
      scene.go(2, () => {
        const now = scene.hands.bendAt()
        const next = sub(now, last)
        // Speed in metres per second, and how much it changes from one step to the next.
        expect(length(next) / STEP).toBeLessThan(5)
        expect(distance(next, speed) / STEP).toBeLessThan(0.75)
        ;[last, speed] = [now, next]
      })
    }
  })

  it('takes longer if the thing falls down while the hand reaches for it: nobody dives after it', () => {
    const scene = handScene({ kind: 'rock', size: 0.6, at: vec3(0.2, 0.2, -0.6) })
    scene.item.body.setTranslation(vec3(0.2, 1.2, -0.6), true)
    scene.item.body.setLinvel(vec3(0, -3, 0), true)
    scene.hands.take(1, scene.item.body.translation())
    let [last, fastest] = [scene.hands.bendAt(), 0]
    scene.go(2, () => {
      fastest = Math.max(fastest, distance(scene.hands.bendAt(), last) / STEP)
      last = scene.hands.bendAt()
    })
    expect(fastest).toBeGreaterThan(1)
    expect(fastest).toBeLessThan(4.3)
    expect(scene.hands.isReady).toBe(true)
  })

  it('a thing that has to turn half around does that in one direction, also if the hand is not quite still', () => {
    const { world, item, view } = handScene(STONES[0]!)
    fasten(world, item)
    const [lies, halfAround] = [{ position: vec3(0, 1, -0.5), rotation: quatFromYaw(0) }, quatFromYaw(Math.PI)]
    let pickUp = fromPack(item, () => ({ left: null, right: null }), ['right'], halfAround, () => lies)
    const turnedBy: number[] = []
    for (let time = pickUp.reaching; time < pickUp.reaching + pickUp.lifting; time += STEP) {
      const before = item.body.rotation()
      pickUp = placeOn({ ...pickUp, time }, { ...lies, rotation: quatFromYaw(Math.PI + 0.1 * Math.sin(time * 30)) }, view(), view())
      world.step()
      const { y } = quatMultiply(quatInverse(before), item.body.rotation())
      turnedBy.push(2 * Math.asin(Math.min(1, Math.abs(y))))
    }
    // Radians in one step: half a turn within a third of a second.
    expect(Math.max(...turnedBy)).toBeLessThan(0.5)
  })

  it('hands follow a thing that drifts away while they reach for it', () => {
    const scene = handScene(STONES[0]!)
    scene.hands.take(1, STONES[0]!.at)
    scene.go(0.15)
    scene.item.body.setLinvel(vec3(0.8, 0, 0), true)
    const picture = scene.go(0.5)
    expect(picture.handling.reaching.right?.hand ?? 1).toBe(1)
    expect(distance(place(picture.pose, 'right:hand'), picture.handling.grips.right!.position)).toBeLessThan(0.004)
  })

  it('a hand that has not arrived yet lets the thing lie', () => {
    const scene = handScene(STONES[0]!)
    const start = scene.item.body.translation()
    scene.hands.take(1, start)
    scene.go(0.12)
    expect(scene.hands.drop(scene.view())).toBe(1)
    scene.go(0.6)
    expect(distance(scene.item.body.translation(), start)).toBeLessThan(0.01)
    expect(length(scene.hands.bendAt())).toBeLessThan(0.04)
  })

  it('the hand opens on the way and closes at the end', () => {
    const scene = handScene(STONES[0]!)
    scene.hands.take(1, STONES[0]!.at)
    // From the tip of the thumb to that of the middle finger.
    const spans: number[] = []
    scene.go(1.2, (picture) => {
      const tip = (finger: number) => place(picture.pose, `right:finger${finger}2` as 'right:finger22')
      spans.push(distance(tip(0), tip(2)))
    })
    const widest = Math.max(...spans)
    expect(widest).toBeGreaterThan(spans[0]! + 0.005)
    expect(widest).toBeGreaterThan(spans.at(-1)! + 0.005)
  })
})

describe('the backpack', () => {
  it('something from it comes from behind the hip, in the hand', () => {
    const scene = handScene({ kind: 'rock', size: 0.6, at: vec3(0, 0.2, -5) })
    scene.hands.take(1)
    const first = scene.step().at.position
    expect(first.z).toBeGreaterThan(-0.05)
    expect(first.x).toBeGreaterThan(0.15)
    const last = scene.go(0.8)
    expect(last.at.position.z).toBeLessThan(-0.3)
    expect(distance(place(last.pose, 'right:hand'), last.handling.grips.right!.position)).toBeLessThan(0.004)
  })

  it('the left hand packs what the right one has no room for', () => {
    const scene = handScene(STONES[0]!)
    scene.hands.collect(scene.item)
    const hands = new Set<string>()
    let highest = 0
    scene.go(1.6, ({ handling }) => {
      for (const side of SIDES) if (handling.grips[side]) hands.add(side)
      if (scene.item.body.isEnabled()) highest = Math.max(highest, scene.item.body.translation().y)
    })
    expect([...hands]).toEqual(['left'])
    expect(highest).toBeGreaterThan(0.8)
    expect(scene.item.body.isEnabled()).toBe(false)
  })
})

describe('carrying', () => {
  it('keeps the thing close to the body, in front of the chest, wherever the player looks', () => {
    for (const lying of [STONES[0]!, STONES[3]!, STICKS[0]!]) {
      const scene = handScene(lying)
      scene.hands.take(1, lying.at)
      scene.go(1.5)
      for (const pitch of [-1.2, -0.6, 0, 0.6]) {
        scene.player.pitch = pitch
        const picture = scene.go(0.3)
        for (const side of SIDES) {
          const grip = picture.handling.grips[side]
          if (!grip) continue
          expect(distance(place(picture.pose, `${side}:hand`), grip.position), `${lying.kind} ${lying.size} at ${pitch}`).toBeLessThan(0.004)
          // Elbows stay bent: nobody carries with straight arms.
          const [shoulder, elbow, wrist] = [`${side}:upperArm`, `${side}:foreArm`, `${side}:hand`].map((bone) => place(picture.pose, bone as 'left:hand'))
          const angle = Math.PI - Math.acos(dot(normalize(sub(shoulder!, elbow!)), normalize(sub(wrist!, elbow!))))
          expect(angle, `${lying.kind} ${lying.size} at ${pitch}`).toBeGreaterThan(0.3)
        }
      }
    }
  })
})

describe('a second thing', () => {
  it('is fetched by the left hand, and what the right hand holds goes down and up with the body', () => {
    for (const held of [{ kind: 'rock', size: 0.6 }, { kind: 'stick', size: 1 }, { kind: 'shovel', size: 1 }] as const) {
      const scene = handScene({ ...held, at: vec3(0.1, 0.15, -0.8) })
      scene.hands.take(1, scene.item.body.translation())
      scene.go(2)
      const second = scene.world.addItem({ id: 2, kind: 'rock', variant: 0, scale: 0.6 }, vec3(-0.1, 0.12, -1), quatFromYaw(0))
      scene.go(0.5)
      scene.hands.collect(second)
      let lowest = Infinity
      scene.go(2, (picture) => {
        const [shoulder, hand] = [place(picture.pose, 'right:upperArm'), place(picture.pose, 'right:hand')]
        lowest = Math.min(lowest, shoulder.y)
        expect(hand.y, held.kind).toBeLessThan(shoulder.y - 0.1)
        expect(distance(hand, picture.handling.grips.right!.position), held.kind).toBeLessThan(0.004)
        expect(beyondHuman(picture.pose, 'right').beyond, held.kind).toBeLessThan(0)
        expect(askew(picture, 'right'), held.kind).toBeLessThan(1)
      })
      expect(lowest).toBeLessThan(1)
      expect(scene.hands.state).toEqual({ mode: 'holding', itemId: 1 })
    }
  })
})
