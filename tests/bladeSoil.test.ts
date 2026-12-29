import { describe, expect, it } from 'vitest'
import { add, length, quatFromAxis, quatFromYaw, quatInverse, quatMultiply, rotate, sub, vec3, type Quat, type Vec3 } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { BladeSoil, MOST, type BladeAt } from '../src/render/clods/bladeSoil'
import { NUMBERS } from '../src/render/clods/clodNumbers'
import { SHOVEL } from '../src/world/itemShapes'

const PICTURE = 1 / 60
const BAG = vec3(-0.3, 1.1, 0.4)
/** A shovel that points ahead and a little down, turned over by `roll`. */
const held = (position: Vec3, roll = 0, yaw = 0): BladeAt =>
  ({ position, rotation: quatMultiply(quatMultiply(quatFromYaw(yaw + Math.PI / 2), quatFromAxis(vec3(0, 0, 1), -0.4)), quatFromAxis(vec3(1, 0, 0), roll)) })
const middleOf = ({ position, rotation }: BladeAt): Vec3 => add(position, rotate(rotation, vec3((SHOVEL.neck + SHOVEL.tip) / 2, 0, 0)))
const upOf = (rotation: Quat): number => rotate(rotation, vec3(0, 1, 0)).y

const scene = (ground = 0, random = createRandom(1)) => {
  const soil = new BladeSoil(random)
  const step = (blade: BladeAt | null, amount: number): void => soil.update(blade, amount, 0.5, { dt: PICTURE, bag: BAG, floorAt: () => ground })
  const places = (): readonly Vec3[] => soil.clods.map(({ at }) => at)
  const onBlade = (): readonly Vec3[] => soil.clods.filter(({ isLoose }) => !isLoose).map(({ at }) => at)
  const middle = (): Vec3 => { const all = onBlade(); return all.reduce((sum, p) => add(sum, vec3(p.x / all.length, p.y / all.length, p.z / all.length)), vec3(0, 0, 0)) }
  return { soil, step, places, onBlade, middle }
}

describe('soil on the blade', () => {
  it('is not there as long as nobody digs', () => {
    const { soil, step } = scene()
    step(held(vec3(0, 1, 0)), 0)
    expect(soil.clods).toHaveLength(0)
  })

  it('lies on the side of the blade that is up, and goes with it', () => {
    for (const roll of [0, Math.PI]) {
      const { step, onBlade } = scene()
      for (let n = 0; n < 40; n++) {
        const blade = held(vec3(n * 0.02, 1, 0), roll, n * 0.01)
        expect(Math.sign(upOf(blade.rotation))).toBe(roll === 0 ? 1 : -1)
        step(blade, 1)
        if (n < 10) continue
        expect(onBlade().length).toBeGreaterThan(20)
        for (const place of onBlade()) {
          const seen = rotate(quatInverse(blade.rotation), sub(place, middleOf(blade)))
          expect(Math.hypot(seen.x, seen.z)).toBeLessThan(0.19)
          expect(seen.y * (roll === 0 ? 1 : -1)).toBeGreaterThan(0)
        }
      }
    }
  })

  it('does not stick out of the back of the blade', () => {
    for (const side of [1, -1]) {
      const { soil, step } = scene()
      const blade = held(vec3(0, 1, 0), side === 1 ? 0 : Math.PI)
      for (let n = 0; n < 30; n++) step(blade, 1)
      const lowest = soil.clods.filter(({ isLoose }) => !isLoose).map(({ at, turn, radii }) => {
        const down = rotate(quatInverse(turn), rotate(blade.rotation, vec3(0, -side, 0)))
        return rotate(quatInverse(blade.rotation), sub(at, blade.position)).y * side - Math.hypot(down.x * radii.x, down.y * radii.y, down.z * radii.z)
      })
      expect(lowest.length).toBeGreaterThan(30)
      // The steel is bent by a little more than a centimetre, to one side or the other.
      expect(Math.min(...lowest)).toBeGreaterThan(0.012)
    }
  })

  it('slides off a blade that is turned over, as one mass, and is gone when it has landed', () => {
    const { soil, step, places } = scene()
    const at = vec3(0, 0.55, 0)
    for (let n = 0; n < 20; n++) step(held(at), 1)
    let [landed, widest] = [0, 0]
    for (let n = 1; n <= 60; n++) {
      const roll = Math.min(1.7, n * 0.2)
      step(held(at, roll), Math.max(0, 1 - n / 8))
      if (n === 8) {
        // All of it is on its way, close together, and hardly any has touched the ground.
        const all = places()
        widest = Math.max(...all.map((a) => Math.max(...all.map((b) => Math.hypot(a.x - b.x, a.z - b.z)))))
        expect(all.length).toBeGreaterThan(20)
      }
      if (soil.clods.length === 0 && landed === 0) landed = n * PICTURE
    }
    expect(widest).toBeLessThan(0.75)
    expect(landed).toBeGreaterThan(0.2)
    expect(landed).toBeLessThan(0.75)
  })

  it('lands on what is there, not in it', () => {
    const { step, places } = scene(0.3)
    const at = vec3(0, 0.9, 0)
    for (let n = 0; n < 20; n++) step(held(at), 1)
    for (let n = 1; n <= 60; n++) {
      step(held(at, Math.min(1.7, n * 0.2)), Math.max(0, 1 - n / 8))
      for (const place of places()) expect(place.y).toBeGreaterThan(0.24)
    }
  })

  it('is tossed into the bag from a blade that is not turned over', () => {
    const { soil, step, places } = scene()
    const at = vec3(-0.2, 1, -0.2)
    for (let n = 0; n < 20; n++) step(held(at), 1)
    let closest = Infinity
    for (let n = 1; n <= 40; n++) {
      step(held(at), Math.max(0, 1 - n / 5))
      if (n > 6) for (const place of places()) closest = Math.min(closest, length(sub(place, BAG)))
    }
    expect(closest).toBeLessThan(0.15)
    expect(soil.clods).toHaveLength(0)
  })

  it('never jumps, also when a stroke is broken off', () => {
    const { soil, step } = scene()
    const at = (n: number): Vec3 => vec3(Math.sin(n * 0.1) * 0.3, 1 + Math.cos(n * 0.13) * 0.2, 0)
    let before = new Map<number, Vec3>()
    for (let n = 0; n < 90; n++) {
      step(held(at(n), 0), n < 45 ? 1 : 0)
      const now = new Map(soil.clods.map(({ id, at: place }) => [id, place] as const))
      for (const [id, place] of now) {
        const last = before.get(id)
        if (last) expect(length(sub(place, last))).toBeLessThan(0.12)
      }
      before = now
    }
  })

  it('reaches the graphics card as it is, on the blade and in the air, and then nothing is left of it', () => {
    const { soil, step } = scene()
    const rows = new Float32Array((MOST + 1) * NUMBERS)
    let [most, inTheAir] = [0, 0]
    for (let n = 0; n < 120; n++) {
      step(held(vec3(Math.sin(n * 0.1) * 0.3, 1, n * 0.01), n * 0.02, n * 0.03), Math.min(1, Math.max(0, 1 - (n - 30) / 20)))
      const { clods } = soil
      expect(soil.write(rows, 1)).toBe(clods.length)
      clods.forEach(({ at, turn, radii, ochre }, i) => {
        const row = [...rows.subarray((i + 1) * NUMBERS, (i + 2) * NUMBERS)]
        const wanted = [at.x, at.y, at.z, row[3]!, turn.x, turn.y, turn.z, turn.w, radii.x, radii.y, radii.z, ochre]
        for (const [k, value] of wanted.entries()) expect(row[k], `number ${k} of clod ${i} in picture ${n}`).toBeCloseTo(value, 5)
        // It stays a turn however long it tumbles.
        expect(Math.hypot(turn.x, turn.y, turn.z, turn.w)).toBeCloseTo(1, 4)
      })
      most = Math.max(most, clods.length)
      inTheAir = Math.max(inTheAir, clods.filter(({ isLoose }) => isLoose).length)
    }
    expect(most).toBeGreaterThan(40)
    expect(inTheAir).toBeGreaterThan(5)
    expect(soil.isGone).toBe(true)
  })

  it('falls apart in another way with each load', () => {
    const random = createRandom(1)
    const fallen = (): readonly Vec3[] => {
      const { step, places } = scene(-9, random)
      for (let n = 0; n < 30; n++) step(held(vec3(0, 1, 0), Math.PI / 2), n < 10 ? 1 : 0)
      return places()
    }
    const [one, other] = [fallen(), fallen()]
    expect(one).toHaveLength(other.length)
    expect(one.filter((place, n) => length(sub(place, other[n]!)) > 0.01).length).toBeGreaterThan(one.length / 2)
  })

  it('is a smaller pile when there is less soil', () => {
    const wide = [1, 0.3].map((amount) => {
      const { step, onBlade, middle } = scene()
      for (let n = 0; n < 30; n++) step(held(vec3(0, 1, 0)), amount)
      return Math.max(...onBlade().map((place) => length(sub(place, middle()))))
    })
    expect(wide[1]!).toBeLessThan(wide[0]! * 0.8)
    expect(wide[1]!).toBeGreaterThan(0.05)
  })

  it('can be loaded again while the last soil still falls', () => {
    const { soil, step } = scene()
    const at = vec3(0, 2, 0)
    for (let n = 0; n < 20; n++) step(held(at), 1)
    const full = soil.clods.length
    for (let n = 1; n <= 9; n++) step(held(at, 1.7), Math.max(0, 1 - n / 8))
    for (let n = 0; n < 6; n++) step(held(at), 1)
    expect(soil.clods.length).toBeGreaterThan(full * 1.4)
  })
})
