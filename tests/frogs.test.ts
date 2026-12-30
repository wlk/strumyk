import { describe, expect, it } from 'vitest'
import { frogsIn } from '../src/config/frogs'
import { SEASONS, weathersOf } from '../src/config/settings'
import { levelDistance } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { fearOf, hushOf } from '../src/sim/frogs/alarm'
import { canSee } from '../src/sim/fauna/watcher'
import { FROGS_SEEN_FROM, Pondlife, type Frog } from '../src/sim/frogs/pondlife'
import { Shore } from '../src/sim/frogs/shore'
import { WaterSim } from '../src/sim/waterSim'
import { away, bedOf, behind, costOf, eyesAt, isThere, lifeIn, pond, POND, settled, STEP, visitPond, walkerAt, type Visit } from './frogPond'

describe('frogs through the year', () => {
  it('brown ones come to the water in spring, green ones live at it in summer, and nobody is out in the cold', () => {
    expect(frogsIn({ season: 'spring', weather: 'overcast' })?.kind).toBe('moorFrog')
    expect(frogsIn({ season: 'summer', weather: 'clear' })?.kind).toBe('waterFrog')
    for (const season of ['lateAutumn', 'winter'] as const) for (const weather of weathersOf(season)) expect(frogsIn({ season, weather }), `${season}, ${weather}`).toBeNull()
  })

  it('in autumn a single one is out now and then, and only when it is wet', () => {
    expect(frogsIn({ season: 'autumn', weather: 'clear' })).toBeNull()
    expect(frogsIn({ season: 'autumn', weather: 'overcast' })).toBeNull()
    const { most, every, calls } = lifeIn('autumn', 'rain')
    expect(most).toBe(1)
    expect(every).toBeGreaterThan(60)
    expect(calls).toBe(0)
  })

  it('rain suits them', () => {
    for (const season of ['spring', 'summer'] as const) {
      expect(lifeIn(season, 'rain').most, season).toBeGreaterThan(lifeIn(season, 'overcast').most)
      expect(lifeIn(season, 'rain').calls, season).toBeGreaterThan(lifeIn(season, 'overcast').calls)
    }
  })

  it('they are a small find and no zoo', () => {
    for (const season of SEASONS) for (const weather of weathersOf(season)) expect(frogsIn({ season, weather })?.most ?? 0).toBeLessThanOrEqual(10)
  })

  it('spawn only in spring', () => {
    const spawning = SEASONS.filter((season) => weathersOf(season).some((weather) => frogsIn({ season, weather })?.spawn))
    expect(spawning).toEqual(['spring'])
  })
})

describe('somebody who comes', () => {
  it('scares them from further away the faster they are, and least of all when they stand or crouch', () => {
    const fear = (speed: number, isCrouching = false): number => fearOf(walkerAt(0, 0, { speed, isCrouching }))
    const [standing, slowly, walking, running] = [0, 1.05, 2.1, 4.3].map((speed) => fear(speed))
    expect(standing).toBeLessThan(slowly!)
    expect(slowly).toBeLessThan(walking!)
    expect(walking).toBeLessThan(running!)
    expect(fear(1.05, true)).toBeLessThan(slowly!)
    expect(standing).toBeLessThan(1.2)
    expect(running).toBeGreaterThan(4)
  })

  it('silences them before they leave, but not by standing there', () => {
    expect(hushOf(walkerAt(0, 0, { speed: 2.1 }))).toBeGreaterThan(fearOf(walkerAt(0, 0, { speed: 2.1 })) * 2)
    expect(hushOf(walkerAt(0, 0))).toBe(0)
    // Whoever has been sitting still for a while is hardly minded any more.
    expect(fearOf(walkerAt(0, 0, { stillness: 1 }))).toBeLessThan(fearOf(walkerAt(0, 0)) * 0.6)
    expect(fearOf(walkerAt(0, 0, { stillness: 0 }))).toBe(fearOf(walkerAt(0, 0)))
  })
})

describe('where frogs are', () => {
  it('they sit on gentle ground right beside still water that is deep enough to jump into', () => {
    const { life } = settled('spring')
    const sitting = life.frogs.filter(({ doing }) => doing === 'sits')
    expect(sitting.length).toBeGreaterThan(1)
    for (const { x, y, z } of sitting) {
      const beyond = Math.hypot(x, z) - POND
      expect(beyond).toBeGreaterThan(-0.05)
      expect(beyond).toBeLessThan(0.4)
      expect(y).toBeCloseTo(bedOf(x, z), 3)
    }
  })

  it('they keep apart from each other, and there are never more than the season has', () => {
    const { life, run } = visitPond('summer')
    run(60, () => away, () => { expect(life.frogs.length).toBeLessThanOrEqual(lifeIn('summer').most) })
    const { frogs } = life
    expect(frogs.length).toBeGreaterThan(2)
    for (const a of frogs) for (const b of frogs) if (a !== b) expect(levelDistance(a, b)).toBeGreaterThan(1)
  })

  it('nobody sits at fast water, beside a puddle of a finger, or where there is none', () => {
    const channel = new WaterSim({ nx: 500, nz: 60, cell: 0.1, minX: -25, minZ: -3, seepage: 0, bed: (x, z) => -0.015 * x + Math.min(0.5, Math.max(0, Math.abs(z) - 0.8) * 0.4) })
    for (let i = 0; i < 500; i++) for (let k = 24; k < 36; k++) channel.addWater(i * 60 + k, 0.12)
    for (let t = 0; t < 20; t += STEP) channel.step(STEP, 0.09)
    expect(Math.hypot(channel.velocityAt(0, 0).x, channel.velocityAt(0, 0).z)).toBeGreaterThan(0.15)
    const land = { heightAt: () => 0, isFree: () => true }
    const flat = (level: number): Shore => {
      const water = new WaterSim({ nx: 300, nz: 300, cell: 0.1, minX: -15, minZ: -15, seepage: 0, closed: true, bed: (x, z) => (Math.hypot(x, z) < 4 ? 0 : 0.2) })
      if (level > 0) water.fillTo(level)
      return new Shore(water, land)
    }
    for (const shore of [new Shore(channel, land), flat(0.02), flat(0)]) {
      const { life, run } = visitPond('spring', { shore })
      run(30, () => ({ eyes: eyesAt(0, 7, Math.PI), walkers: [] }))
      expect(life.frogs).toEqual([])
    }
  })

  it('nobody sits where a trunk or a rock is', () => {
    const { water } = pond()
    const isFree = (x: number): boolean => x > 0
    const { life, run } = visitPond('spring', { shore: new Shore(water, { heightAt: bedOf, isFree }) })
    run(40, () => away)
    expect(life.frogs.length).toBeGreaterThan(0)
    expect(life.frogs.filter(({ doing }) => doing === 'sits').every(({ x }) => x > 0)).toBe(true)
  })
})

/** Around the pond and across the view, now faster and now slower, with the head turning. */
const wandering = (time: number): Visit => {
  const angle = time * 0.09
  const [x, z] = [Math.cos(angle) * (POND + 3.5), Math.sin(angle) * (POND + 3.5)]
  return { eyes: eyesAt(x, z, -angle - Math.PI + Math.sin(time * 0.7) * 1.4), walkers: [walkerAt(x, z, { speed: 0.85 })] }
}

describe('nobody appears out of nothing', () => {
  it.each([1, 2, 3])('they come where nobody looks, or up from the bed of the pond, and go the same way (%s)', (seed) => {
    const { life, run } = visitPond('spring', { seed })
    const known = new Map<number, { readonly x: number; readonly z: number; readonly there: boolean }>()
    let came = 0
    run(300, wandering, (_time, { eyes }) => {
      const seesIt = (at: { readonly x: number; readonly z: number }): boolean => canSee({ ...eyes, range: FROGS_SEEN_FROM }, at)
      const now = new Map(life.frogs.map((frog) => [frog.id, frog]))
      for (const [id, { there, ...before }] of known) if (!now.has(id) && there) expect(seesIt(before)).toBe(false)
      for (const frog of life.frogs) {
        const before = known.get(frog.id)
        if (!before?.there && isThere(frog)) {
          came++
          // Whoever comes up from the bed is still below it in the first picture.
          if (frog.doing === 'rises') expect(frog.y).toBeLessThan(bedOf(frog.x, frog.z))
          else expect(seesIt(frog)).toBe(false)
        }
        if (before?.there && !isThere(frog)) expect(frog.y).toBeLessThan(bedOf(frog.x, frog.z))
      }
      known.clear()
      for (const frog of life.frogs) known.set(frog.id, { x: frog.x, z: frog.z, there: isThere(frog) })
    })
    expect(came).toBeGreaterThan(3)
  })

  it('nobody jumps from place to place: they leap, swim and climb', () => {
    const { life, run } = visitPond('summer', { seed: 5 })
    const known = new Set<number>()
    run(240, wandering, () => {
      for (const { id, x, y, z, before, doing } of life.frogs) {
        if (known.has(id) && doing !== 'hides') expect(Math.hypot(x - before.x, y - before.y, z - before.z), doing).toBeLessThan(0.075)
        if (doing === 'hides') known.delete(id)
        else known.add(id)
      }
    })
  })
})

describe('when somebody comes near', () => {
  it('a frog leaps into the water in an arc, with a plop, dives and is gone', () => {
    const { life, run, frog } = settled('spring')
    const from = behind(frog, 9)
    const comes = (time: number): Visit => {
      const share = Math.min(1, (time * 4.3) / 8)
      const at = { x: from.x + (frog0.x - from.x) * share, z: from.z + (frog0.z - from.z) * share }
      return { eyes: eyesAt(at.x, at.z), walkers: [walkerAt(at.x, at.z, { speed: 4.3 })] }
    }
    const frog0 = { x: frog.x, z: frog.z }
    const done: string[] = []
    let highest = -Infinity
    const news = run(1.9, comes, () => {
      const it = life.frogs.find(({ id }) => id === frog.id)
      if (it && done.at(-1) !== it.doing) done.push(it.doing)
      if (it?.doing === 'leaps') highest = Math.max(highest, it.y)
    })
    expect(done.slice(0, 3)).toEqual(['sits', 'leaps', 'dives'])
    expect(highest).toBeGreaterThan(0.08)
    const plop = news.find((one) => one.type === 'plop')
    expect(plop).toBeDefined()
    expect(levelDistance(plop!, frog0)).toBeGreaterThan(0.3)
    expect(levelDistance(plop!, frog0)).toBeLessThan(1.6)
    expect(Math.hypot(plop!.x, plop!.z)).toBeLessThan(POND)
    run(3, () => comes(9))
    expect(life.frogs.find(({ id }) => id === frog.id)?.doing).toBe('hides')
  })

  it('a runner scares it from further away than somebody who walks', () => {
    const leavesAt = (speed: number): number => {
      const { life, run, frog } = settled('spring', 2)
      let [metres, done] = [9, false]
      run(12, (time) => {
        if (!done) metres = 9 - time * speed
        const at = behind({ x: place.x, z: place.z }, metres)
        return { eyes: eyesAt(at.x, at.z), walkers: [walkerAt(at.x, at.z, { speed })] }
      }, () => { done ||= life.frogs.find(({ id }) => id === frog.id)?.doing !== 'sits' })
      return metres
    }
    const place = (() => { const { frog } = settled('spring', 2); return { x: frog.x, z: frog.z } })()
    expect(leavesAt(4.3)).toBeGreaterThan(leavesAt(2.1) + 0.8)
    expect(leavesAt(2.1)).toBeGreaterThan(1.2)
  })

  it('it stays for somebody who comes crouched and slowly, and looks at them from a step away', () => {
    const { life, run, frog } = settled('spring', 3)
    const place = { x: frog.x, z: frog.z }
    run(30, (time) => {
      const at = behind(place, Math.max(1.6, 7 - time))
      return { eyes: eyesAt(at.x, at.z), walkers: [walkerAt(at.x, at.z, { speed: time < 5.4 ? 1 : 0, isCrouching: true })] }
    })
    expect(life.frogs.find(({ id }) => id === frog.id)?.doing).toBe('sits')
  })

  it('a stone in the water scares those around it', () => {
    const { life, run, frog } = settled('spring', 4)
    const [near, far] = [life.frogs.filter((other) => levelDistance(other, frog) < 2.5).length, life.frogs.filter((other) => levelDistance(other, frog) > 6 && other.doing === 'sits').map(({ id }) => id)]
    life.startle(frog.x, frog.z, 3)
    run(0.8, () => away)
    expect(near).toBeGreaterThan(0)
    expect(life.frogs.find(({ id }) => id === frog.id)?.doing).not.toBe('sits')
    for (const id of far) expect(life.frogs.find((other) => other.id === id)?.doing).toBe('sits')
  })
})

describe('after a while of quiet', () => {
  it('a head comes up, and later somebody sits at the edge again', () => {
    const { life, run, frog } = settled('spring')
    life.startle(frog.x, frog.z, 1)
    const place = behind(frog, 3)
    const waits: Visit = { eyes: eyesAt(place.x, place.z), walkers: [walkerAt(place.x, place.z)] }
    const done: string[] = []
    let highest = -Infinity
    run(240, () => waits, () => {
      const it = life.frogs.find(({ id }) => id === frog.id)
      if (it && done.at(-1) !== it.doing) done.push(it.doing)
      if (it?.doing === 'floats') highest = Math.max(highest, it.y)
    })
    expect(done.slice(1, 6)).toEqual(['leaps', 'dives', 'hides', 'rises', 'floats'])
    // It is as high as the water, not above it.
    expect(highest).toBeCloseTo(0, 2)
    expect(done).toContain('climbs')
    expect(done.lastIndexOf('sits')).toBeGreaterThan(done.indexOf('climbs'))
  })

  it('it does not come up as long as somebody walks about', () => {
    const { life, run, frog } = settled('spring')
    life.startle(frog.x, frog.z, 1)
    const place = behind(frog, 2)
    run(4, () => away)
    run(120, (time) => {
      const at = behind(place, Math.sin(time) * 1.2)
      return { eyes: eyesAt(at.x, at.z), walkers: [walkerAt(at.x, at.z, { speed: 1.2 })] }
    }, () => { expect(life.frogs.find(({ id }) => id === frog.id)?.doing ?? 'hides').toBe('hides') })
  })
})

describe('no two frogs are alike', () => {
  const looksIn = (season: 'spring' | 'summer' | 'autumn', weather: 'overcast' | 'rain' = 'overcast') => {
    const seen = new Map<string, { readonly look: string; readonly isMale: boolean }>()
    for (let seed = 1; seed <= 12; seed++) {
      const { life, run } = visitPond(season, { seed, weather })
      // In autumn they are rare: longer steps, so that an hour does not take a minute.
      if (season === 'autumn') for (let t = 0; t < 900; t += 0.25) life.step(0.25, away.eyes, away.walkers)
      else run(20, () => away)
      for (const { id, look, isMale } of life.frogs) seen.set(`${seed} ${id}`, { look, isMale })
    }
    return [...seen.values()]
  }

  it('in spring some males are blue, and nobody else', () => {
    const spring = looksIn('spring')
    expect(spring.length).toBeGreaterThan(30)
    const blue = spring.filter(({ look }) => look === 'moorFrogBlue')
    expect(blue.length).toBeGreaterThan(3)
    expect(blue.length).toBeLessThan(spring.length * 0.6)
    expect(blue.every(({ isMale }) => isMale)).toBe(true)
    expect(spring.some(({ look, isMale }) => look === 'moorFrog' && isMale)).toBe(true)
    expect(new Set(looksIn('summer').map(({ look }) => look))).toEqual(new Set(['waterFrog']))
    expect(new Set(looksIn('autumn', 'rain').map(({ look }) => look))).toEqual(new Set(['moorFrog']))
  })

  it('the same numbers bring the same frogs, other numbers bring others', () => {
    const story = (seed: number): string => {
      const { life, run } = visitPond('spring', { seed })
      const seen: string[] = []
      run(60, wandering, (time) => { if (Math.round(time / STEP) % 60 === 0) seen.push(life.frogs.map(({ id, look, doing, x }) => `${id} ${look} ${doing} ${x.toFixed(3)}`).join()) })
      return seen.join('\n')
    }
    expect(story(7)).toBe(story(7))
    expect(story(7)).not.toBe(story(8))
  })
})

describe('when the water runs off', () => {
  it('one that floated sits on the bed, and does not hang in the air', () => {
    const { water, shore } = pond()
    const { life, run } = visitPond('spring', { shore })
    run(40, () => away)
    life.startle(0, 0, 2 * POND)
    const floating = (): Frog | undefined => life.frogs.find(({ doing }) => doing === 'floats')
    for (let n = 0; n < 1200 && !floating(); n++) run(0.1, () => away)
    const { id } = floating()!
    water.depth.fill(0)
    run(0.1, () => away)
    const { doing, x, y, z } = life.frogs.find((frog) => frog.id === id)!
    expect(doing).toBe('sits')
    expect(y).toBeCloseTo(bedOf(x, z), 3)
  })
})

describe('when the season changes', () => {
  it('of those of spring one brown frog at most is still there in autumn', () => {
    const { life, run } = visitPond('spring', { seed: 5 })
    run(40, () => away)
    const blue = (): readonly Frog[] => life.frogs.filter(({ look }) => look === 'moorFrogBlue')
    expect(life.frogs.length).toBeGreaterThan(2)
    expect(blue().length).toBeGreaterThan(0)
    // Somebody looks on: those who do not fit leave by the water, the others may stay as long as they are seen.
    const { x, z } = blue().find(({ doing }) => doing === 'sits')!
    const place = behind({ x, z }, 4)
    life.configure(lifeIn('autumn', 'rain'))
    run(12, () => ({ eyes: eyesAt(place.x, place.z, Math.atan2(place.x - x, place.z - z)), walkers: [] }))
    expect(blue()).toEqual([])
    run(5, () => away)
    expect(life.frogs.length).toBeLessThanOrEqual(1)
  })

  it('whoever moves a slider in the settings does not call more of them', () => {
    // One comes every three minutes on average. The settings are given to everybody whenever any of them changes.
    const early = Array.from({ length: 20 }, (_, n) => {
      const { life, run } = visitPond('autumn', { seed: n + 1, weather: 'rain' })
      run(8, () => away, () => life.configure(lifeIn('autumn', 'rain')))
      return life.frogs.length
    }).reduce((sum, count) => sum + count, 0)
    expect(early).toBeLessThan(6)
  })

  it('those who do not belong to it leave by the water, and nobody follows', () => {
    const { life, run } = settled('spring')
    const { x, z } = life.frogs.find(({ doing }) => doing === 'sits')!
    const looksOn: Visit = { eyes: eyesAt(...Object.values(behind({ x, z }, 4)) as [number, number]), walkers: [] }
    life.configure(null)
    run(12, () => looksOn)
    expect(life.frogs).toEqual([])
    run(30, () => looksOn)
    expect(life.frogs).toEqual([])
  })
})

describe('the work of a step', () => {
  it('is next to nothing, also far from any still water', () => {
    const { shore } = pond()
    const life = new Pondlife(shore, createRandom(1))
    life.configure(lifeIn('spring'))
    const spent = (x: number): number => {
      const [eyes, walkers] = [eyesAt(x, POND + 5), [walkerAt(x, POND + 5, { speed: 2 })]]
      return costOf(() => life.step(STEP, eyes, walkers))
    }
    // Milliseconds. A whole step of the simulation has 2.5 of them.
    expect(spent(0)).toBeLessThan(0.05)
    expect(spent(500)).toBeLessThan(0.02)
  })
})
