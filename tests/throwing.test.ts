import { beforeAll, describe, expect, it } from 'vitest'
import { add, clamp, distance, dot, length, normalize, quatInverse, quatMultiply, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { THROW } from '../src/player/hands'
import { SIDES, type BonePose } from '../src/player/skeleton'
import { place } from './bones'
import { turningBetween } from './gearScene'
import { handScene, type Lying, type Picture } from './handScene'

beforeAll(loadRapier)

const SMALL: Lying = { kind: 'rock', size: 0.6, at: vec3(0, 0.1, -0.8) }
const MIDDLING: Lying = { kind: 'rock', size: 0.8, at: vec3(0, 0.1, -0.5) }
const HEAVY: Lying = { kind: 'rock', size: 1.3, at: vec3(0, 0.2, -0.8) }
const STICK: Lying = { kind: 'stick', size: 1, at: vec3(0, 0.1, -0.8) }
const CHARGE_SECONDS = 0.9
/** The camera cuts off what is closer than this, metres. */
const TOO_CLOSE = 0.08

/** Somebody who holds a thing in front of the body and looks ahead. */
const holding = (lying: Lying, pitch = 0) => {
  const scene = handScene(lying)
  scene.hands.take(1, scene.item.body.translation())
  scene.go(1.6)
  scene.player.pitch = pitch
  scene.go(0.4)
  return scene
}
/** Draws back for `charge` 0..1, as long as that takes. */
const windUp = (scene: ReturnType<typeof holding>, charge = 1): Picture => {
  let picture = scene.step()
  for (let t = 0; t < charge * CHARGE_SECONDS; t += STEP) {
    scene.player.charge = t / CHARGE_SECONDS
    picture = scene.step()
  }
  scene.player.charge = charge
  return picture
}
const release = (scene: ReturnType<typeof holding>, charge = 1, carried = vec3(0, 0, 0)) => {
  scene.hands.throwHeld(scene.view(), charge, carried)
  scene.player.charge = 0
}

describe('getting ready to throw', () => {
  it('a light thing goes back over the shoulder, the other arm points ahead and the left foot steps forward', () => {
    for (const lying of [SMALL, STICK]) {
      const scene = holding(lying)
      const [before, after] = [scene.step(), windUp(scene)]
      expect(place(after.pose, 'right:hand').z).toBeGreaterThan(place(before.pose, 'right:hand').z + 0.2)
      expect(place(after.pose, 'right:hand').y).toBeGreaterThan(place(before.pose, 'right:hand').y + 0.15)
      // Higher than the shoulder, and beside the head.
      expect(place(after.pose, 'right:hand').y).toBeGreaterThan(place(after.pose, 'right:upperArm').y)
      expect(place(after.pose, 'left:hand').z).toBeLessThan(place(before.pose, 'left:hand').z - 0.08)
      expect(place(after.pose, 'left:foot').z).toBeLessThan(place(after.pose, 'right:foot').z - 0.2)
      // The right shoulder is drawn back.
      expect(place(after.pose, 'right:upperArm').z - place(after.pose, 'left:upperArm').z).toBeGreaterThan(0.1)
    }
  })

  it('a heavy stone is brought to the chest with both hands, and the knees give', () => {
    const scene = holding(HEAVY)
    const [before, after] = [scene.step(), windUp(scene)]
    for (const side of SIDES) expect(after.handling.grips[side]).not.toBeNull()
    expect(after.at.position.z).toBeGreaterThan(before.at.position.z + 0.08)
    expect(place(after.pose, 'chest').y).toBeLessThan(place(before.pose, 'chest').y - 0.04)
  })

  it('the hands stay on the thing, and the longer it takes the further it goes back', () => {
    for (const lying of [SMALL, HEAVY, STICK]) {
      const scene = holding(lying)
      let last = -Infinity
      for (let t = 0; t < CHARGE_SECONDS; t += STEP) {
        scene.player.charge = t / CHARGE_SECONDS
        const picture = scene.step()
        expect(picture.at.position.z).toBeGreaterThan(last - 0.002)
        last = picture.at.position.z
        for (const side of SIDES) {
          const grip = picture.handling.grips[side]
          if (grip) expect(distance(place(picture.pose, `${side}:hand`), grip.position), lying.kind).toBeLessThan(0.005)
        }
      }
    }
  })
})

describe('the throw', () => {
  it('the hand takes the thing along, ever faster, and lets go at the speed at which it flies on', () => {
    for (const [lying, charge] of [[SMALL, 1], [SMALL, 0.4], [HEAVY, 1], [STICK, 1]] as const) {
      const scene = holding(lying)
      windUp(scene, charge)
      release(scene, charge)
      expect(scene.hands.state.mode).toBe('empty')
      const speeds: number[] = []
      let before = scene.item.body.translation()
      let held = 0
      let flown: Vec3 | null = null
      for (let i = 0; i < 60 && !flown; i++) {
        const picture = scene.step()
        const now = scene.item.body.translation()
        if (scene.hands.work.launch) {
          held++
          speeds.push(distance(now, before) / STEP)
          for (const side of SIDES) {
            const grip = picture.handling.grips[side]
            if (grip) expect(distance(place(picture.pose, `${side}:hand`), grip.position), `${lying.kind} ${lying.size}`).toBeLessThan(0.03)
          }
        } else flown = scale(sub(now, before), 1 / STEP)
        before = now
      }
      const wanted = THROW.speed(scene.item.mass, charge)
      // A tenth of a second at least: nobody throws without a movement.
      expect(held * STEP, `${lying.kind} ${lying.size}`).toBeGreaterThan(0.08)
      expect(held * STEP, `${lying.kind} ${lying.size}`).toBeLessThan(0.5)
      expect(length(flown!)).toBeGreaterThan(wanted * 0.85)
      expect(length(flown!)).toBeLessThan(wanted * 1.15)
      // The last step in the hand is a little shorter than the first one in the air: it still gets faster.
      expect(speeds.at(-1)!).toBeGreaterThan(wanted * 0.65)
      expect(speeds.at(-1)!).toBeLessThan(wanted * 1.15)
      expect(speeds[0]!).toBeLessThan(wanted * 0.6)
    }
  })

  it('nothing goes through the head, however high or low the player aims', () => {
    for (const lying of [SMALL, MIDDLING, HEAVY, STICK]) for (const pitch of [-0.6, 0, 0.4, 0.8, 1.2]) for (const charge of [0.5, 1]) {
      const scene = holding(lying, pitch)
      windUp(scene, charge)
      release(scene, charge)
      const { body } = scene.item
      scene.go(0.5, ({ view: { eye } }) => {
        const nearest = Math.min(...Array.from({ length: body.numColliders() }, (_, i) => distance(body.collider(i).projectPoint(eye, false)!.point, eye)))
        expect(nearest, `${lying.kind} ${lying.size}, looking ${pitch}`).toBeGreaterThan(TOO_CLOSE)
      })
    }
  })

  it('the shoulders turn along with the arm: softly at first, and still when the hand opens', () => {
    for (const [lying, charge] of [[SMALL, 1], [SMALL, 0.4], [STICK, 1]] as const) {
      const scene = holding(lying)
      windUp(scene, charge)
      release(scene, charge)
      let [before, last, opening] = [scene.hands.twistAt(), 0, 0]
      expect(before, `${lying.kind} ${charge}`).toBeLessThan(-0.2)
      for (let t = 0; t < 0.9; t += STEP) {
        scene.step()
        const [now, isHeld] = [scene.hands.twistAt(), scene.hands.work.launch !== null]
        const speed = (now - before) / STEP
        expect(Math.abs(speed - last), `${lying.kind} ${charge} after ${t.toFixed(2)} s`).toBeLessThan(8)
        if (isHeld) opening = speed
        ;[before, last] = [now, speed]
      }
      expect(opening, `${lying.kind} ${charge}`).toBeGreaterThan(2)
      expect(Math.abs(before), `${lying.kind} ${charge}`).toBeLessThan(0.05)
    }
  })

  it('it flies to where the player looks', () => {
    for (const pitch of [-0.4, 0, 0.35]) {
      const scene = holding(SMALL, pitch)
      windUp(scene)
      release(scene)
      const { eye, direction } = scene.view()
      while (scene.hands.work.launch) scene.step()
      for (let i = 0; i < 12; i++) scene.step()
      const way = normalize(sub(scene.item.body.translation(), eye))
      expect(dot(way, direction)).toBeGreaterThan(0.98)
    }
  })

  it('takes along the speed of a runner', () => {
    const fly = (carried: Vec3): Vec3 => {
      const scene = holding(SMALL)
      windUp(scene)
      release(scene, 1, carried)
      while (scene.hands.work.launch) scene.step()
      return scene.item.body.linvel()
    }
    expect(fly(vec3(0, 0, -4)).z).toBeLessThan(fly(vec3(0, 0, 0)).z - 2)
  })

  it('it goes on turning the way the hand turned it', () => {
    for (const lying of [SMALL, STICK]) {
      const scene = holding(lying)
      windUp(scene)
      release(scene)
      const { body } = scene.item
      let [before, now] = [body.rotation(), body.rotation()]
      while (scene.hands.work.launch) {
        scene.step()
        if (scene.hands.work.launch) [before, now] = [now, body.rotation()]
      }
      const inHand = turningBetween(before, now)
      expect(inHand, lying.kind).toBeGreaterThan(1)
      expect(length(body.angvel()), lying.kind).toBeGreaterThan(Math.min(inHand, 14) * 0.6)
      // Around the same axis.
      const { x, y, z } = quatMultiply(now, quatInverse(before))
      expect(dot(normalize(vec3(x, y, z)), normalize(body.angvel())), lying.kind).toBeGreaterThan(0.9)
    }
  })

  it('the hand goes on after the throw, and then down to the other side', () => {
    const scene = holding(SMALL)
    windUp(scene)
    release(scene)
    let opened = place(scene.step().pose, 'right:hand')
    while (scene.hands.work.launch) {
      const picture = scene.step()
      if (scene.hands.work.launch) opened = place(picture.pose, 'right:hand')
    }
    const after = Array.from({ length: 24 }, () => place(scene.step().pose, 'right:hand'))
    expect(Math.min(...after.slice(0, 10).map(({ z }) => z))).toBeLessThan(opened.z - 0.05)
    expect(Math.min(...after.map(({ x }) => x))).toBeLessThan(opened.x - 0.08)
    expect(after.at(-1)!.y).toBeLessThan(opened.y - 0.1)
    // It moves without a jump.
    for (let i = 1; i < after.length; i++) expect(distance(after[i]!, after[i - 1]!)).toBeLessThan(0.12)
  })

  it('one that comes too early waits until the thing is in the hand', () => {
    const scene = handScene(SMALL)
    scene.hands.take(1, scene.item.body.translation())
    scene.go(0.3)
    release(scene, 0.3)
    expect(scene.hands.state.mode).toBe('holding')
    let highest = 0
    scene.go(1.4, () => { if (scene.hands.state.mode === 'holding') highest = Math.max(highest, scene.item.body.translation().y) })
    expect(scene.hands.state.mode).toBe('empty')
    expect(highest).toBeGreaterThan(0.9)
  })

  /** Somebody who presses the key while the thing is still on its way up, and looks up or down meanwhile. Until shortly after the arm has begun to swing. */
  const tooEarly = (lying: Lying, charge: number, pitch: number) => {
    const scene = handScene(lying)
    scene.hands.take(1, scene.item.body.translation())
    scene.go(0.35)
    release(scene, charge)
    const seen: { readonly thing: BonePose; readonly hands: readonly Vec3[]; readonly elbows: readonly Vec3[]; readonly time: number | null }[] = []
    while (seen.length < 150 && (seen.at(-1)?.time ?? 0) < 0.05) {
      scene.player.pitch += clamp(pitch - scene.player.pitch, -0.07, 0.07)
      const picture = scene.step()
      seen.push({ thing: picture.at, hands: SIDES.map((side) => place(picture.pose, `${side}:hand`)), elbows: SIDES.map((side) => place(picture.pose, `${side}:foreArm`)), time: scene.hands.work.launch?.time ?? null })
    }
    const begins = seen.findIndex(({ time }) => time !== null)
    expect(begins, `${lying.kind} ${lying.size}`).toBeGreaterThan(5)
    return { seen, begins, eye: scene.view().eye }
  }

  it.each([['a tap', 0], ['half of the strength', 0.5], ['all of it', 1]] as const)('one that comes too early goes on from where the thing is: %s', (_, charge) => {
    for (const lying of [SMALL, MIDDLING, HEAVY, STICK]) for (const pitch of [0, -0.7, -1.3]) {
      const { seen, begins } = tooEarly(lying, charge, pitch)
      const where = `${lying.kind} ${lying.size}, looking ${pitch}`
      const ways = { thing: seen.map(({ thing }) => thing.position), 'left hand': seen.map(({ hands }) => hands[0]!), 'right hand': seen.map(({ hands }) => hands[1]!), 'left elbow': seen.map(({ elbows }) => elbows[0]!), 'right elbow': seen.map(({ elbows }) => elbows[1]!) }
      for (const [what, way] of Object.entries(ways)) for (let i = begins - 4; i < seen.length; i++) {
        const change = length(scale(add(sub(way[i]!, way[i - 1]!), sub(way[i - 2]!, way[i - 1]!)), 1 / STEP))
        expect(change, `${what}: ${where}, ${i - begins} steps after it began`).toBeLessThan(2.3)
      }
      for (let i = begins - 4; i < seen.length; i++) {
        expect(turningBetween(seen[i - 1]!.thing.rotation, seen[i]!.thing.rotation), `${where}, ${i - begins} steps after it began`).toBeLessThan(14)
      }
    }
  })

  it('one that comes too early draws back on the way up', () => {
    for (const lying of [SMALL, STICK]) {
      const [weak, strong] = [0, 1].map((charge) => { const { seen, begins, eye } = tooEarly(lying, charge, 0); return seen[begins]!.thing.position.z - eye.z }) as [number, number]
      expect(strong, lying.kind).toBeGreaterThan(weak + 0.15)
    }
  })

  it('one that had to wait takes along the speed that the player has by then', () => {
    const fly = (carried: Vec3): number => {
      const scene = handScene(SMALL)
      scene.hands.take(1, scene.item.body.translation())
      scene.go(0.3)
      // Somebody who ran when they let go of the key, and stands now.
      release(scene, 0.3, carried)
      for (let t = 0; t < 2 && !(scene.hands.state.mode === 'empty' && scene.item.body.isDynamic()); t += STEP) scene.step()
      return scene.item.body.linvel().z
    }
    expect(fly(vec3(0, 0, -4))).toBeCloseTo(fly(vec3(0, 0, 0)), 3)
  })
})
