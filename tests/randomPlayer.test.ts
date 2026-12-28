import { beforeAll, describe, expect, it } from 'vitest'
import { length, quatFromYaw, rotate, scale, sub, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { reachedAt } from '../src/player/pickUp'
import { SIDES } from '../src/player/skeleton'
import { palmTo, type GearScene, type Moment } from './gearScene'
import { playAtRandom } from './randomPlayer'

beforeAll(loadRapier)

/**
 * Speed of a head that is lowered and of a runner's foot in the air, m/s, how much a hand changes its speed from one step to the
 * next, and how far a palm is from what it moves, metres. A little more than what 96 of these players reached in 32 minutes, and
 * than what a single one of them stays below for all but `RARE` of the time.
 */
const MOST = { head: 6, foot: 16, hand: 12, apart: 0.25 } as const
const USUALLY = { head: 4, foot: 9, hand: 3, apart: 0.13 } as const
const RARE = 0.02
/**
 * Those out of 96 who pick up, throw, pack and dig the most: their hands move things in the most steps. Who that is changes
 * whenever things come to lie somewhere else, so they are chosen again then.
 */
const PLAYERS = [8, 9, 29, 69, 72, 90] as const
/** Those out of 96 who crouch all the time and lay down the most. */
const CROUCHING = [0, 3, 32, 90] as const
const SECONDS = 20
type Measure = keyof typeof MOST

/** Places from one step to the next. Hands are seen from the chest: they move with the body. */
const placesOf = ({ gear, player }: GearScene, { pose, bend }: Moment) => {
  const at = (bone: Parameters<typeof pose.get>[0]): Vec3 => pose.get(bone)!.position
  const seen = (point: Vec3): Vec3 => rotate(quatFromYaw(-player.yaw), sub(point, at('chest')))
  return { head: bend, feet: SIDES.map((side) => at(`${side}:foot`)), hands: SIDES.map((side) => seen(at(`${side}:hand`))), shovel: gear.hasShovel }
}

/** Every thing that is neither in one place nor in the world: in two of them, or left hanging in the air. */
const lost = ({ gear, world }: GearScene): readonly string[] => {
  const packed = gear.backpack.slots.flatMap((slot) => slot?.items.map(({ id }) => id) ?? [])
  const { hands } = gear
  return [...world.items.values()].flatMap(({ id, kind, body }) => {
    const owners = [...packed.filter((other) => other === id), hands.item?.id === id, hands.work.launch?.item.id === id, hands.work.laying?.item.id === id].filter((owner) => owner !== false).length
    return owners > 1 || (owners === 0 && !(body.isEnabled() && body.isDynamic())) ? [`${kind} ${id}`] : []
  })
}

describe('whatever is pressed at whatever moment', () => {
  const players = [...PLAYERS.map((seed) => [seed, 'upright'] as const), ...CROUCHING.map((seed) => [seed, 'crouching'] as const)]
  it.each(players)('nothing jumps, and nothing gets lost (player %i, %s)', (seed, how) => {
    let before: ReturnType<typeof placesOf> | null = null
    let speeds: readonly Vec3[] | null = null
    const [lying, loose] = [new Map<number, Vec3>(), new Set<number>()]
    const measured: Record<Measure, number[]> = { head: [], foot: [], hand: [], apart: [] }
    const measure = (what: Measure, value: number, when: string): void => {
      expect(value, `${what} ${when}`).toBeLessThan(MOST[what])
      measured[what].push(value)
    }
    playAtRandom(seed, SECONDS, (scene, moment, time) => {
      const when = `after ${time.toFixed(2)} s`
      for (const { position: { x, y, z } } of moment.pose.values()) expect(Number.isFinite(x + y + z), when).toBe(true)
      expect(lost(scene), when).toEqual([])
      expect(scene.gear.backpack.soil + scene.ground.volumeChange(), `soil ${when}`).toBeCloseTo(0, 6)
      const now = placesOf(scene, moment)
      const last = before
      if (last) {
        measure('head', length(sub(now.head, last.head)) / STEP, when)
        now.feet.forEach((foot, i) => measure('foot', length(sub(foot, last.feet[i]!)) / STEP, when))
        const faster = now.hands.map((hand, i) => scale(sub(hand, last.hands[i]!), 1 / STEP))
        speeds?.forEach((speed, i) => measure('hand', length(sub(faster[i]!, speed)), when))
        speeds = faster
      }
      before = now
      const { taken } = scene.gear.hands.work
      for (const item of scene.world.items.values()) {
        const [at, old] = [item.body.translation(), lying.get(item.id)]
        const isMoved = item.body.isEnabled() && item.body.isKinematic()
        // Nothing gets into the backpack that no hand has taken from the ground.
        expect(loose.has(item.id) && !item.body.isEnabled(), `${item.kind} ${item.id} is gone ${when}`).toBe(false)
        if (item.body.isEnabled() && item.body.isDynamic()) loose.add(item.id)
        else loose.delete(item.id)
        // What waits in the backpack for a hand moves with the back of the player.
        const isInPack = taken?.item === item && taken.from !== null && reachedAt(taken) < 1
        if (old && isMoved && !isInPack && length(sub(at, old)) > 0.004) measure('apart', palmTo(item, moment), `${item.kind} ${when}`)
        if (isMoved) lying.set(item.id, at)
        else lying.delete(item.id)
      }
    }, how === 'crouching')
    for (const what of Object.keys(MOST) as readonly Measure[]) {
      const values = measured[what].toSorted((a, b) => a - b)
      expect(values.length, what).toBeGreaterThan(100)
      expect(values[Math.floor(values.length * (1 - RARE))], what).toBeLessThan(USUALLY[what])
    }
  })
})
