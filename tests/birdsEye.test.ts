import { describe, expect, it } from 'vitest'
import { length, sub, turnBetween, vec3 } from '../src/core/math'
import { BirdsEye, type Raised, type Sitter } from '../src/game/lookout/birdsEye'
import { drift } from '../src/game/lookout/rise'
import { cameraOn, type Perch, type SpotSearch } from '../src/game/lookout/spot'
import { STEP } from '../src/physics/physicsWorld'

const EYE = vec3(10, 1.5, 3)
const GAZE = { eye: EYE, level: EYE, yaw: 0.4, pitch: -0.1 }
const SITS: Sitter = { sits: true, playing: true, ready: true, gaze: GAZE }
const PLACE: Perch = { middle: vec3(10.4, 1.1, 2.6), reach: 6, distance: 11, tilt: 0.98, yaw: 0.6, room: { left: 0.5, right: 0.3 } }

/** Somebody on a seat, and a forest where the place for the camera is known after a while. */
const scene = ({ place = PLACE, takes = 3 }: { readonly place?: Perch | null; readonly takes?: number } = {}) => {
  const eyes = new BirdsEye()
  let searches = 0
  const look = (): SpotSearch => {
    searches++
    let left = takes / STEP
    return { step: () => { left-- }, get isDone() { return left <= 0 }, get found() { return left <= 0 ? place : null } } as SpotSearch
  }
  /** Lets time pass, and returns where the camera was in every step. */
  const go = (seconds: number, sitter: Partial<Sitter> = {}): readonly (Raised | null)[] => {
    const now = { ...SITS, ...sitter }
    return Array.from({ length: Math.round(seconds / STEP) }, () => {
      eyes.step(now, look)
      return eyes.cameraAt(1, now.gaze)
    })
  }
  return { eyes, go, get searches() { return searches } }
}
const last = <T>(all: readonly T[]): T => all[all.length - 1]!

describe('the view from above', () => {
  it('comes when somebody has been sitting for 15 seconds without doing anything', () => {
    const { eyes, go } = scene()
    expect(go(14.8).every((camera) => camera === null)).toBe(true)
    expect(eyes.on).toBe(false)
    go(0.5)
    expect(eyes.on).toBe(true)
    const { camera, share, outside } = last(go(14))!
    expect(outside).toBe(true)
    expect(share).toBeGreaterThan(0.99)
    // It has swung a little around them by then.
    expect(length(sub(vec3(camera.x, camera.y, camera.z), cameraOn(PLACE)))).toBeLessThan(2.5)
    expect(camera.pitch).toBeCloseTo(-PLACE.tilt, 1)
  })

  it('is taken to be watched for ten minutes, and not for the whole night', () => {
    const { eyes, go } = scene()
    go(10)
    expect(eyes.isWatched).toBe(false)
    go(60)
    expect(eyes.isWatched).toBe(true)
    go(8 * 60)
    expect(eyes.isWatched).toBe(true)
    go(3 * 60)
    expect([eyes.on, eyes.isWatched]).toEqual([true, false])
    eyes.stir()
    go(30)
    expect(eyes.isWatched).toBe(true)
  })

  it('waits for as long as somebody looks around, walks, or reads the settings', () => {
    const { eyes, go } = scene()
    for (let n = 0; n < 8; n++) go(5, { gaze: { ...GAZE, yaw: n } })
    go(20, { sits: false })
    go(20, { playing: false })
    expect(eyes.on).toBe(false)
    go(12)
    expect(eyes.stir()).toBe(false)
    go(12)
    expect(eyes.on).toBe(false)
    go(4)
    expect(eyes.on).toBe(true)
  })

  it('waits until the player can be drawn from outside', () => {
    const { eyes, go } = scene()
    go(40, { ready: false })
    expect(eyes.on).toBe(false)
    go(0.1)
    expect(eyes.on).toBe(true)
  })

  it('does not mind a table that trembles', () => {
    const { eyes, go } = scene()
    for (let n = 0; n < 160; n++) go(0.1, { gaze: { ...GAZE, yaw: GAZE.yaw + (n % 2) * 0.004 } })
    expect(eyes.on).toBe(true)
  })

  it('stays away where no camera can be, and does not look for a place again and again', () => {
    const moment = scene({ place: null })
    moment.go(60)
    expect(moment.eyes.on).toBe(false)
    expect(moment.searches).toBe(1)
    moment.eyes.stir()
    moment.go(12)
    expect(moment.searches).toBe(2)
  })

  it('is gone again within three seconds after any key, and the key does nothing else', () => {
    const { eyes, go } = scene()
    go(30)
    expect(eyes.stir()).toBe(true)
    expect(eyes.stir()).toBe(false)
    const way = go(3)
    expect(way[30]).not.toBeNull()
    expect(last(way)).toBeNull()
    // And it does not come back at once.
    expect(go(10).every((camera) => camera === null)).toBe(true)
  })

  it('also comes back when they have to stand up, or when a panel opens', () => {
    for (const change of [{ sits: false }, { playing: false }]) {
      const { eyes, go } = scene()
      go(30)
      expect(last(go(3, change))).toBeNull()
      expect(eyes.on).toBe(false)
    }
  })

  it('never jumps, neither on the way up nor on the way back, however early that begins', () => {
    for (const until of [0.4, 2, 5, 40]) {
      const { eyes, go } = scene()
      go(15.1)
      const up = go(until)
      eyes.stir()
      const way = [...up, ...go(4)]
      const poses = way.map((raised) => raised?.camera ?? { ...EYE, yaw: GAZE.yaw, pitch: GAZE.pitch })
      for (let n = 2; n < poses.length; n++) {
        const [a, b, c] = [poses[n - 2]!, poses[n - 1]!, poses[n]!]
        expect(length(sub(vec3(c.x, c.y, c.z), vec3(b.x, b.y, b.z))) / STEP, `speed ${n}`).toBeLessThan(10)
        expect(Math.abs(turnBetween(b.yaw, c.yaw)) / STEP, `turn ${n}`).toBeLessThan(2)
        // No jerk either: the speed changes a little from step to step.
        const change = length(vec3(c.x - 2 * b.x + a.x, c.y - 2 * b.y + a.y, c.z - 2 * b.z + a.z)) / STEP
        expect(change, `jerk ${n}`).toBeLessThan(0.7)
      }
    }
  })

  it('looks up from the lap before the camera leaves the head, and never through the body', () => {
    const { go } = scene()
    const down = { gaze: { ...GAZE, pitch: -1.3 } }
    const seen = go(30, down).filter((raised) => raised !== null)
    const first = seen.find(({ outside }) => outside)!
    expect(first.camera.pitch).toBeGreaterThan(-0.4)
    expect(first.camera.y - EYE.y).toBeLessThan(0.45)
  })

  it('swings slowly from side to side and stays in the room that it has', () => {
    const room = { left: 0.5, right: 0.3 }
    let [least, most, fastest] = [0, 0, 0]
    for (let t = 0; t < 300; t += 0.1) {
      const now = drift(room, t)
      fastest = Math.max(fastest, Math.abs(drift(room, t + 0.1) - now) / 0.1)
      least = Math.min(least, now)
      most = Math.max(most, now)
    }
    expect(drift(room, 0)).toBeCloseTo(0)
    expect(least).toBeCloseTo(-0.5, 2)
    expect(most).toBeCloseTo(0.3, 2)
    expect(fastest).toBeLessThan(0.05)
    expect(drift({ left: 0, right: 0 }, 12)).toBe(0)
  })
})
