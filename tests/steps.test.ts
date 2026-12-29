import { describe, expect, it } from 'vitest'
import { total } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import { landingAt } from '../src/player/gait'
import { SIDES } from '../src/player/skeleton'
import { Steps, type DrivenStep } from '../src/player/steps'
import { stepLength, type Stride } from '../src/player/sway'

const [SNEAK, WALK, RUN] = [1.05, 2.1, 4.3]

interface Moment extends Stride { readonly landed: boolean; readonly distance: number; readonly time: number }
interface Way { readonly grounded?: boolean; readonly kick?: DrivenStep; readonly aside?: number }

/** Somebody who goes along with a given speed, m/s, which may change with the time. */
const walker = () => {
  const steps = new Steps()
  let [distance, time] = [0, 0]
  const go = (seconds: number, speed: number | ((since: number) => number), { grounded = true, kick, aside = 0 }: Way = {}): readonly Moment[] =>
    Array.from({ length: Math.round(seconds / STEP) }, (_, i) => {
      const now = typeof speed === 'number' ? speed : speed(i * STEP)
      time += STEP
      if (grounded) distance += now * STEP
      const landed = steps.update({ distance, speed: now, forward: aside ? 0 : 1, aside, grounded }, kick ?? null, STEP)
      return { ...steps.stride, landed, distance, time }
    })
  return { steps, go }
}
const footfalls = (moments: readonly Moment[]): readonly Moment[] => moments.filter(({ landed }) => landed)
const between = (moments: readonly Moment[], what: 'distance' | 'time'): readonly number[] =>
  footfalls(moments).slice(1).map((moment, i) => moment[what] - footfalls(moments)[i]![what])

describe('steps', () => {
  it.each([SNEAK, WALK, RUN])('are as long as people make them at %f m/s', (speed) => {
    const { go } = walker()
    go(1, speed)
    const lengths = between(go(4, speed), 'distance')
    expect(lengths.length).toBeGreaterThan(5)
    for (const length of lengths) expect(Math.abs(length - stepLength(speed))).toBeLessThan(speed * STEP + 1e-6)
    // Whatever a movement does beyond the end of a step belongs to the next one.
    expect(Math.abs(total(lengths) - lengths.length * stepLength(speed))).toBeLessThan(speed * STEP + 1e-6)
  })

  it('begin with half a one after a rest', () => {
    const [first, second] = footfalls(walker().go(2, (since) => WALK * (1 - Math.exp(-9 * since))))
    expect(first!.distance).toBeGreaterThan(stepLength(WALK) * 0.4)
    expect(first!.distance).toBeLessThan(stepLength(WALK) * 0.6)
    expect(second!.distance - first!.distance).toBeGreaterThan(stepLength(WALK) * 0.9)
  })

  it.each([0, 0.05, 0.09, 0.1, 0.11])('are over when somebody hardly moves any more, at %f m/s', (speed) => {
    const { go, steps } = walker()
    go(1.2, WALK)
    go(1, speed)
    // Both feet side by side.
    for (const { landed, progress } of go(8, speed)) expect([landed, progress]).toEqual([false, 0.5])
    expect(steps.stride.length).toBe(stepLength(WALK))
  })

  it('get shorter when somebody slows down, instead of ending in slow motion', () => {
    // From every part of a step.
    for (let late = 0; late < 0.3; late += STEP) {
      const { go } = walker()
      const before = go(1 + late, RUN)
      const times = between([...before, ...go(2, SNEAK)], 'time')
      expect(Math.max(...times), `${late.toFixed(2)} s later`).toBeLessThan(stepLength(SNEAK) / SNEAK + 0.12)
    }
  })

  it('stay long when something small is in the way for a moment', () => {
    for (let late = 0; late < 0.4; late += STEP) {
      const { go } = walker()
      const moments = [...go(1 + late, WALK), ...go(STEP, 0), ...go(1, WALK)]
      expect(Math.min(...moments.map(({ length }) => length)), `${late.toFixed(2)} s later`).toBeGreaterThan(stepLength(WALK) * 0.85)
    }
  })

  it.each([WALK, RUN])('get long in a jump at %f m/s: the next foot lands when it is over', (speed) => {
    for (let late = 0; late < 0.4; late += STEP) {
      const { go } = walker()
      const { count, progress, length } = go(1 + late, speed).at(-1)!
      const flight = go(0.6, speed, { grounded: false })
      flight.forEach((moment, i) => {
        expect([moment.count, moment.landed]).toEqual([count, false])
        expect(moment.progress).toBeCloseTo(Math.min(1, progress + ((i + 1) * STEP * speed) / length), 4)
      })
      const [landing, ...rest] = go(1, speed)
      expect([landing!.count, landing!.landed]).toEqual([count + 1, true])
      expect(landing!.progress).toBeLessThan((speed * STEP) / length + 1e-3)
      expect(footfalls(rest)[0]!.distance - landing!.distance).toBeGreaterThan(stepLength(speed) - 2 * speed * STEP)
    }
  })

  it('hardly notice that somebody was off the ground for a blink', () => {
    const blink = 0.05
    for (let late = 0; late < 0.4; late += STEP) {
      const [{ go }, other] = [walker(), walker()]
      for (const [seconds, grounded] of [[1 + late, true], [blink, false], [1, true]] as const) {
        const [hopping, walking] = [go(seconds, WALK, { grounded }).at(-1)!, other.go(seconds, WALK).at(-1)!]
        // At most a foot has to wait for the ground.
        expect(Math.abs(hopping.count + hopping.progress - walking.count - walking.progress), `${late.toFixed(2)} s later`).toBeLessThan(((blink + STEP) * WALK) / stepLength(WALK))
      }
    }
  })

  it('are not made by a jump on the spot', () => {
    const { go } = walker()
    for (const { landed, progress } of [...go(0.5, 0), ...go(0.6, 0, { grounded: false }), ...go(0.5, 0)]) expect([landed, progress]).toEqual([false, 0.5])
  })

  it('end with both feet side by side', () => {
    const { go, steps } = walker()
    go(1.1, WALK)
    expect(footfalls(go(1, 0))).toHaveLength(0)
    expect(steps.stride.progress).toBe(0.5)
  })
})

describe('the view', () => {
  type Walker = ReturnType<typeof walker>
  /** Metres that it goes aside and up in every step more or less than in the one before. */
  const jolts = (act: (walk: Walker['go']) => void, before: number, speed: number): number => {
    const { go, steps } = walker()
    const seen: { readonly aside: number; readonly up: number }[] = []
    const watched: Walker['go'] = (seconds, ...how) => Array.from({ length: Math.round(seconds / STEP) }, () => {
      const [moment] = go(STEP, ...how)
      seen.push(steps.swayAt(1))
      return moment!
    })
    go(1 + before, speed)
    watched(3 * STEP, speed)
    act(watched)
    const change = (what: 'aside' | 'up', i: number): number => seen[i + 2]![what] - 2 * seen[i + 1]![what] + seen[i]![what]
    return Math.max(...seen.slice(2).map((_, i) => Math.hypot(change('aside', i), change('up', i))))
  }

  // The body itself is stopped much more abruptly than this.
  it.each([['walks', WALK, 0.006], ['runs', RUN, 0.01]] as const)('does not jolt when somebody who %s jumps, is stopped or stops and goes on', (_, speed, most) => {
    const ways: Readonly<Record<string, (walk: Walker['go']) => void>> = {
      jumps: (walk) => { walk(0.5, speed, { grounded: false }); walk(0.6, speed) },
      hops: (walk) => { walk(0.1, speed, { grounded: false }); walk(0.6, speed) },
      'is stopped': (walk) => { walk(0.6, 0) },
      'goes on again': (walk) => { walk(0.15, 0); walk(0.6, speed) },
      // Not even for a step with the other foot: that waits until the body swings no more.
      'goes on to the side': (walk) => { walk(0.05, 0); walk(0.6, speed, { aside: 1 }) },
      'goes on to the other side': (walk) => { walk(0.05, 0); walk(0.6, speed, { aside: -1 }) },
    }
    for (const [name, act] of Object.entries(ways)) for (let late = 0; late < 0.8; late += 2 * STEP) {
      expect(jolts(act, late, speed), `${name} after ${late.toFixed(2)} s`).toBeLessThan(most)
    }
  })
})

it('nobody swings with their steps in the air', () => {
  for (let late = 0; late < 0.6; late += STEP) {
    const { go, steps } = walker()
    go(1 + late, RUN)
    go(0.4, RUN, { grounded: false })
    const { up, aside, weight, ahead } = steps.swayAt(1)
    expect(Math.hypot(up, aside), `after ${late.toFixed(2)} s`).toBeLessThan(0.001)
    expect(Math.hypot(weight, ahead), `after ${late.toFixed(2)} s`).toBeLessThan(0.05)
  }
})

describe('the first step to one side', () => {
  it.each(SIDES)('is made with the foot of that side, the %s one, whichever came down last', (side) => {
    for (const count of [0, 1]) {
      const steps = new Steps(count)
      let distance = 0
      for (let since = 0; since < 0.2; since += STEP) {
        const speed = WALK * (1 - Math.exp(-9 * since))
        distance += speed * STEP
        steps.update({ distance, speed, forward: 0, aside: side === 'right' ? 1 : -1, grounded: true }, null, STEP)
      }
      expect(landingAt(steps.stride.count + 1), `after ${count} steps`).toBe(side)
    }
  })

  it('is made with the foot whose turn it is by somebody who goes ahead', () => {
    for (const count of [0, 1]) {
      const steps = new Steps(count)
      steps.update({ distance: 0.01, speed: WALK, forward: 1, aside: 0.2, grounded: true }, null, STEP)
      expect(steps.stride.count).toBe(count)
    }
  })
})

describe('whoever walks to one side and back', () => {
  it.each([1, -1])('makes the steps back backward, and tells everybody who draws them: to side %i', (aside) => {
    const { steps, go } = walker()
    for (const { backwards } of go(1, WALK, { aside })) expect(backwards).toBe(false)
    // The speed goes through nothing in between.
    go(0.2, (since) => WALK * Math.abs(1 - since / 0.1), { aside: -aside })
    expect(go(1, WALK, { aside: -aside }).at(-1)!.backwards).toBe(true)
    expect(steps.strideAt(0.5).backwards).toBe(true)
    // Whoever has stood in between sets off forward.
    go(0.5, 0)
    expect(go(1, WALK, { aside: -aside }).at(-1)!.backwards).toBe(false)
  })
})

describe('the step of somebody who kicks', () => {
  it.each(SIDES)('is made with the leg that kicks, the %s one, if they stand', (side) => {
    for (const count of [0, 1]) {
      const steps = new Steps(count)
      steps.update({ distance: 0, speed: 0, forward: 1, aside: 0, grounded: true }, { side, share: null, pace: WALK }, STEP)
      expect(landingAt(steps.stride.count + 1)).toBe(side)
    }
  })

  it('goes on with the leg and not with the way, and ends with it', () => {
    const { go, steps } = walker()
    go(1.1, WALK)
    const { count, progress } = steps.stride
    const kick = (share: number | null): Way => ({ kick: { side: landingAt(count + 1), share, pace: WALK } })
    go(STEP, WALK, kick(0.5))
    expect(steps.stride.progress).toBeCloseTo((progress + 1) / 2, 5)
    expect(go(STEP, WALK, kick(1))[0]!.landed).toBe(true)
    expect(steps.stride.count).toBe(count + 1)
  })

  it.each([WALK, RUN])('is followed by a long one: they set off again to go at %f m/s', (pace) => {
    const { go, steps } = walker()
    go(1.1, 0.7)
    go(STEP, 0.7, { kick: { side: landingAt(steps.stride.count + 1), share: 1, pace } })
    const moments = go(0.5, (since) => 0.7 + (pace - 0.7) * (1 - Math.exp(-9 * since)))
    expect(Math.min(...moments.map(({ length }) => length))).toBeGreaterThan(stepLength(WALK) * 0.95)
  })
})
