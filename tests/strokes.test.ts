import { beforeAll, describe, expect, it } from 'vitest'
import { add, length, rotate, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { STROKE_SECONDS, type Digging } from '../src/player/digging'
import { SIDES } from '../src/player/skeleton'
import { DIG, Ground } from '../src/world/ground'
import { SHOVEL } from '../src/world/itemShapes'
import { zAt } from '../src/world/stream'
import { beyondHuman, EYES, handScene, LOW_EYES, roomBeforeEyes, type Picture } from './handScene'

beforeAll(loadRapier)

type Action = Digging['action']
type Scene = ReturnType<typeof handScene>
const withShovel = (pitch = -0.85): Scene => {
  const scene = handScene({ kind: 'shovel', size: 1, at: vec3(0, 0.3, -0.9) })
  scene.hands.take(1, scene.item.body.translation())
  scene.go(2)
  scene.player.pitch = pitch
  scene.go(0.6)
  return scene
}
const spotOf = (scene: Scene): Vec3 => {
  const { eye, direction } = scene.view()
  return vec3(eye.x - (direction.x * eye.y) / direction.y, 0, eye.z - (direction.z * eye.y) / direction.y)
}
const onShovel = ({ at }: Picture, x: number): Vec3 => add(at.position, rotate(at.rotation, vec3(x, 0, 0)))
const bladeOf = (picture: Picture): Vec3 => onShovel(picture, (SHOVEL.neck + SHOVEL.tip) / 2)

/** One moment of a stroke: where blade and body are, and how much soil lies on the blade. */
interface Moment { readonly picture: Picture; readonly blade: Vec3; readonly tip: Vec3; readonly soil: number; readonly twist: number; readonly time: number }
/** Strokes that follow on each other as long as a key is held, each as a list of its moments. */
const strokes = (scene: Scene, actions: readonly Action[], spot = spotOf(scene)): readonly { readonly until: number; readonly moments: readonly Moment[] }[] =>
  actions.map((action) => {
    const until = scene.hands.startStroke(action, spot)
    const moments: Moment[] = []
    for (let time = STEP; scene.hands.isStroking; time += STEP) {
      const picture = scene.step()
      moments.push({ picture, blade: bladeOf(picture), tip: onShovel(picture, SHOVEL.tip), soil: scene.hands.soilOnBlade, twist: scene.hands.twistAt(), time })
    }
    return { until, moments }
  })
const speeds = (moments: readonly Moment[], of: (moment: Moment) => Vec3): readonly number[] => moments.slice(1).map((moment, n) => length(sub(of(moment), of(moments[n]!))) / STEP)
/** The player looks toward -z: this is how far a place is beside the feet, to the left, and how far ahead. */
const beside = ({ x }: Vec3): number => -x
const ahead = ({ z }: Vec3): number => -z

describe('heaping up soil', () => {
  it('brings a loaded blade from low beside the body, in an arc and with the trunk turning along', () => {
    const scene = withShovel()
    const spot = spotOf(scene)
    const [, { moments }] = strokes(scene, ['heap', 'heap'], spot) as [unknown, { moments: readonly Moment[] }]
    const back = moments.reduce((least, moment) => (ahead(moment.blade) < ahead(least.blade) ? moment : least))
    expect(beside(back.blade)).toBeGreaterThan(0.5)
    expect(ahead(back.blade)).toBeLessThan(0.45)
    expect(back.blade.y).toBeLessThan(0.7)
    expect(back.blade.y).toBeGreaterThan(0.12)
    const over = moments.find(({ blade, soil }) => soil > 0.95 && Math.hypot(blade.x - spot.x, blade.z - spot.z) < 0.2)!
    expect(over.time).toBeGreaterThan(back.time)
    // The shoulders turn to the right for this.
    expect(back.twist - over.twist).toBeGreaterThan(0.4)
    // Straight from there to the spot the blade would come much closer to the feet.
    const between = moments.filter(({ time }) => time > back.time && time < over.time)
    const middle = between.reduce((best, moment) => (Math.abs(beside(moment.blade) - beside(back.blade) / 2) < Math.abs(beside(best.blade) - beside(back.blade) / 2) ? moment : best))
    expect(ahead(middle.blade)).toBeGreaterThan((ahead(back.blade) + ahead(over.blade)) / 2 + 0.05)
  })

  it('slows down over the spot, and only there the soil slides off, before the blade goes back', () => {
    for (const pitch of [-0.7, -0.85, -1.1]) {
      const scene = withShovel(pitch)
      const spot = spotOf(scene)
      const { moments, until } = strokes(scene, ['heap', 'heap'], spot)[1]!
      const sliding = moments.filter(({ soil, time }) => soil > 0 && soil < 1 && time > STROKE_SECONDS * 0.3)
      expect(sliding.length * STEP).toBeGreaterThan(0.05)
      expect(sliding.length * STEP).toBeLessThan(0.3)
      for (const { blade, tip } of sliding) {
        expect(Math.hypot(blade.x - spot.x, blade.z - spot.z), `pitch ${pitch}`).toBeLessThan(0.25)
        expect(tip.y).toBeGreaterThan(0.1)
      }
      const swing = Math.max(...speeds(moments.filter(({ soil, time }) => soil > 0.95 && time < sliding[0]!.time), ({ blade }) => blade))
      expect(Math.max(...speeds(sliding, ({ blade }) => blade))).toBeLessThan(swing * 0.5)
      // It falls for a moment, and until then the blade has nothing on it any more.
      const landed = moments.find(({ time }) => time >= until)!
      expect(landed.soil).toBe(0)
      expect(landed.time - sliding.at(-1)!.time).toBeGreaterThan(0.02)
    }
  })

  it('shakes the blade a little', () => {
    const scene = withShovel()
    const { moments } = strokes(scene, ['heap', 'heap'])[1]!
    const slid = moments.findIndex(({ soil, time }) => soil < 0.5 && time > STROKE_SECONDS * 0.3)
    const after = moments.slice(slid, slid + Math.round(0.2 / STEP)).map(({ blade }) => blade.y)
    const lowest = Math.min(...after)
    expect(after[0]! - lowest).toBeGreaterThan(0.015)
    expect(after.at(-1)! - lowest).toBeGreaterThan(0.015)
  })
})

describe('digging', () => {
  it('lifts a clod out of the ground, and swings it back beside the body', () => {
    const scene = withShovel()
    const { moments, until } = strokes(scene, ['dig', 'dig'])[1]!
    const bitten = moments.findIndex(({ time }) => time >= until - 1e-9)
    // Nothing is on the blade before it is in the ground.
    for (const { soil, time } of moments.slice(Math.round(0.1 / STEP), bitten - 1)) expect(soil, `${time.toFixed(2)} s`).toBe(0)
    const lifted = moments.slice(bitten).filter(({ soil }) => soil > 0.95)
    expect(lifted.length * STEP).toBeGreaterThan(0.2)
    const highest = Math.max(...lifted.map(({ blade }) => blade.y))
    expect(highest).toBeGreaterThan(0.15)
    expect(beside(lifted.at(-1)!.blade)).toBeGreaterThan(0.25)
    expect(ahead(lifted.at(-1)!.blade)).toBeLessThan(ahead(lifted[0]!.blade) - 0.15)
    expect(moments.at(-1)!.soil).toBe(0)
  })

  it('drives the blade into the ground with force, and levers before it lifts', () => {
    const scene = withShovel()
    const { moments, until } = strokes(scene, ['dig', 'dig'])[1]!
    const down = moments.map(({ tip }, n) => (n ? (moments[n - 1]!.tip.y - tip.y) / STEP : 0))
    const bitten = moments.findIndex(({ time }) => time >= until - 1e-9)
    // It is fastest when it meets the ground, and not half way.
    const meets = moments.findIndex(({ tip }) => tip.y < 0)
    const fastest = down.indexOf(Math.max(...down.slice(0, bitten + 1)))
    expect(Math.abs(fastest - meets) * STEP).toBeLessThan(0.05)
    expect(down[fastest]!).toBeGreaterThan(1.8)
    // The handle goes down while the blade is still in the soil.
    const steep = ({ picture }: Moment): number => -rotate(picture.at.rotation, vec3(1, 0, 0)).y
    const leaves = moments.slice(bitten).find(({ tip }) => tip.y > 0)!
    expect(steep(moments[bitten]!) - steep(leaves)).toBeGreaterThan(0.12)
  })

  it('moves about as much soil in a second as it always has', () => {
    const ground = new Ground({ minX: 50, maxX: 66 })
    const volumes = Array.from({ length: 12 }, (_, n) => ground.dig(52 + n, zAt(52 + n, -5)))
    const perSecond = volumes.reduce((sum, v) => sum + v, 0) / volumes.length / STROKE_SECONDS
    expect(perSecond).toBeGreaterThan(0.028)
    expect(perSecond).toBeLessThan(0.034)
    expect(DIG.radius).toBeLessThan(0.36)
  })
})

describe('strokes one after the other', () => {
  const orders: readonly (readonly Action[])[] = [['dig', 'dig', 'dig'], ['heap', 'heap', 'heap'], ['dig', 'heap', 'dig', 'heap'], ['heap', 'dig']]
  it.each(orders)('%s %s %s: nothing jumps, arms stay human, and hands stay on the handle', (...actions) => {
    for (const pitch of [-0.7, -0.85, -1.2]) {
      const scene = withShovel(pitch)
      const all = strokes(scene, actions.filter(Boolean)).flatMap(({ moments }) => moments)
      const name = `${actions.join(' ')}, pitch ${pitch}`
      const tips = speeds(all, ({ tip }) => tip)
      expect(Math.max(...tips), name).toBeLessThan(9)
      // From one step to the next no speed changes as if something had hit the shovel.
      const turns = tips.slice(1).map((speed, n) => Math.abs(speed - tips[n]!))
      expect(Math.max(...turns), name).toBeLessThan(2.4)
      for (const { picture, time } of all) for (const side of SIDES) {
        const { beyond, what } = beyondHuman(picture.pose, side)
        expect(beyond, `${name}, ${side} at ${time.toFixed(2)} s: ${what}`).toBeLessThan(0)
        expect(length(sub(picture.pose.get(`${side}:hand`)!.position, picture.handling.grips[side]!.position)), `${name}, ${side} at ${time.toFixed(2)} s`).toBeLessThan(0.015)
      }
    }
  })

  it('take their time, but not too much of it', () => {
    expect(STROKE_SECONDS).toBeGreaterThanOrEqual(0.75)
    expect(STROKE_SECONDS).toBeLessThanOrEqual(0.95)
    const scene = withShovel()
    const spot = spotOf(scene)
    strokes(scene, ['dig'], spot)
    // No pause before the next one at the same spot.
    const [second] = strokes(scene, ['dig'], spot)
    expect(second!.moments.length * STEP).toBeLessThan(STROKE_SECONDS + 0.05)
  })
})

describe('strokes at a trunk, or from a crouch', () => {
  /** Mud on wood at this height, a step away from the player, metres. */
  const onTrunk = (height: number): Vec3 => vec3(0, height, -1.3)
  const places: readonly { readonly name: string; readonly action: Action; readonly eyes: number; readonly pitch: number; readonly spot?: Vec3 }[] = [
    ...[0.5, 0.9].flatMap((height) => (['dig', 'heap'] as const).map((action) => ({ name: `${action} ${height} m up a trunk`, action, eyes: EYES, pitch: -0.4, spot: onTrunk(height) }))),
    { name: 'heap 1.2 m up a trunk', action: 'heap', eyes: EYES, pitch: -0.3, spot: onTrunk(1.2) },
    ...[-0.35, -0.5].flatMap((pitch) => (['dig', 'heap'] as const).map((action) => ({ name: `${action} from a crouch, pitch ${pitch}`, action, eyes: LOW_EYES, pitch }))),
  ]
  it.each(places)('$name: the arms stay human and out of the eyes, and the hands on the handle', ({ action, eyes, pitch, spot }) => {
    const scene = withShovel(pitch)
    scene.player.eyes = eyes
    scene.go(0.8)
    const all = strokes(scene, [action, action], spot).flatMap(({ moments }) => moments)
    for (const { picture, time } of all) {
      expect(roomBeforeEyes(picture.pose, picture.view), `sleeves at ${time.toFixed(2)} s`).toBeGreaterThan(0)
      for (const side of SIDES) {
        const { beyond, what } = beyondHuman(picture.pose, side)
        expect(beyond, `${side} at ${time.toFixed(2)} s: ${what}`).toBeLessThan(0)
        expect(length(sub(picture.pose.get(`${side}:hand`)!.position, picture.handling.grips[side]!.position)), `${side} at ${time.toFixed(2)} s`).toBeLessThan(0.02)
      }
    }
  })
})
