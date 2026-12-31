import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Ambience, type AmbienceState } from '../src/audio/ambience'
import { landAt } from '../src/audio/surroundings/land'
import { targetEnvironment } from '../src/config/environment'
import { choirIn } from '../src/config/fauna'
import { DEFAULT_SETTINGS, type Settings } from '../src/config/settings'
import { createRandom } from '../src/core/random'
import { halfWidth, zAt } from '../src/world/stream'
import { FakeAudio, FakeNode } from './fakeAudio'

const TICK = 1 / 15
interface Scene extends Partial<Settings> { readonly x?: number; readonly fromWater?: number; readonly speed?: number; readonly insects?: number; readonly quietBirds?: boolean; readonly stillness?: number }

const stateOf = ({ x = 70, fromWater = 6, speed = 0.4, insects = 0, quietBirds = true, stillness = 0, ...patch }: Scene = {}): AmbienceState => {
  const settings: Settings = { ...DEFAULT_SETTINGS, season: 'lateAutumn', weather: 'overcast', ...patch }
  const [env, z] = [targetEnvironment(settings), zAt(x, halfWidth(x) + fromWater)]
  const choir = choirIn(settings)
  return { env, streamDistance: fromWater, streamSpeed: speed, choir: quietBirds ? { ...choir, perMinute: 0 } : choir, listener: { x, z, yaw: 0 }, land: landAt(x, z), wetTrees: env.treeWetTarget, insects, sky: 1, onFoot: true, stillness }
}
const setUp = (volume = 0.7) => {
  const audio = new FakeAudio()
  const ambience = new Ambience(audio.context, audio.output)
  ambience.setVolume(volume)
  /** Lets time pass, and returns the most nodes that were alive at once. */
  const run = (seconds: number, scene?: Scene): number => {
    const state = stateOf(scene)
    let most = 0
    for (let n = 0; n < seconds / TICK; n++) {
      audio.currentTime += TICK
      ambience.update(state)
      if (n % 15 === 0) most = Math.max(most, audio.alive())
    }
    return most
  }
  return { audio, ambience, run }
}
/** Loops that still play. */
const loops = (audio: FakeAudio): readonly FakeNode[] => audio.nodes.filter((node) => node.isSource && node.loop && node.begins <= audio.currentTime && node.ends > audio.currentTime)
const goesInto = (node: FakeNode, kind: string): boolean => [...node.outputs].some((next) => next instanceof FakeNode && (next.kind === kind || goesInto(next, kind)))

describe('the sounds around the player', () => {
  beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(createRandom(6)) })

  it('has nothing to play while it is switched off', () => {
    const { audio, ambience, run } = setUp(0)
    run(120, { weather: 'rain', wind: 0.9, quietBirds: false })
    ambience.step('leaves', 'run', 0.1)
    expect(audio.nodes.filter(({ isSource }) => isSource)).toEqual([])
  })

  it('stops what was playing when somebody switches it off', () => {
    const { audio, ambience, run } = setUp()
    run(5)
    expect(loops(audio).length).toBeGreaterThan(1)
    ambience.setVolume(0)
    run(10)
    expect(loops(audio)).toEqual([])
    ambience.setVolume(0.7)
    run(2)
    expect(loops(audio).length).toBeGreaterThan(1)
  })

  it('begins one murmur after the other, because each has to be made first', () => {
    const { audio, run } = setUp()
    const counts = Array.from({ length: 30 }, () => { run(TICK, { weather: 'rain', wind: 0.8 }); return loops(audio).length })
    for (const [n, count] of counts.entries()) expect(count - (counts[n - 1] ?? 0)).toBeLessThanOrEqual(1)
    expect(counts.at(-1)).toBeGreaterThan(5)
  })

  it('plays only what can be heard, and lets go of the rest', () => {
    const { audio, run } = setUp()
    run(20, { season: 'summer', wind: 0.8, weather: 'clear', insects: 1 })
    const summer = loops(audio).length
    run(20, { season: 'summer', weather: 'rain' })
    const rain = loops(audio).length
    run(20, { season: 'winter', weather: 'clear', wind: 0, fromWater: 40 })
    expect(rain).toBeGreaterThan(summer)
    // Only the wind is left, which is never quite still.
    expect(loops(audio).length).toBeLessThan(3)
    expect(loops(audio).length).toBeGreaterThan(0)
  })

  it('keeps a bounded number of nodes in every weather', () => {
    const { audio, run } = setUp()
    let most = 0
    for (const season of ['summer', 'autumn', 'lateAutumn', 'winter', 'spring'] as const) for (const weather of ['clear', 'fog', 'rain', 'overcast'] as const) most = Math.max(most, run(25, { season, weather, wind: 0.9, fromWater: 0.5, insects: season === 'summer' ? 1 : 0, quietBirds: false }))
    expect(most).toBeLessThan(110)
    run(25, { season: 'winter', weather: 'clear', wind: 0, fromWater: 40 })
    expect(audio.alive()).toBeLessThan(25)
  })

  it('has an echo between rock walls and nowhere else', () => {
    const { audio, ambience, run } = setUp()
    const lastStep = (): FakeNode => { const before = audio.nodes.length; ambience.step('stone', 'walk', 0); return audio.nodes.slice(before).find(({ isSource }) => isSource)! }
    run(2, { x: 70 })
    expect(goesInto(lastStep(), 'convolver')).toBe(false)
    run(2, { x: -40, fromWater: 1 })
    expect(goesInto(lastStep(), 'convolver')).toBe(true)
    // What murmurs all the time would only become louder.
    for (const loop of loops(audio)) expect(goesInto(loop, 'convolver')).toBe(false)
    run(6, { x: 70 })
    expect(goesInto(lastStep(), 'convolver')).toBe(false)
  })

  it('everything that happens has a sound, and none while it is switched off', () => {
    const listener = { x: 70, z: 0, yaw: 0 }
    const drops = [{ delay: 0.2, flight: 0.3, radius: 0.004, inWater: true }, { delay: 0.05, flight: 0.2, radius: 0.007, inWater: false }]
    const happenings: Readonly<Record<string, (ambience: Ambience) => void>> = {
      brush: (a) => { for (let n = 0; n < 40; n++) a.brush(0.07, 0.07) }, cry: (a) => a.cry('raven', { x: 60, z: 20 }, listener), dig: (a) => a.soil('dig'), flush: (a) => a.flush(), heap: (a) => a.soil('heap'), hole: (a) => a.ice(0.8, true, 3), ice: (a) => a.ice(0.2, false, 0),
      knock: (a) => a.knock('wood', 5, 2), leaves: (a) => a.leaves(0.1, 0), rustle: (a) => a.rustle(), shake: (a) => a.shake(0.6, 0.5, 0.5), splash: (a) => a.splash(0.7, 0.2, 2, drops as never), stirDig: (a) => a.stir('dig', 0.5, 0, false, 4), stirStep: (a) => a.stir('step', 0.6, 0.08, false, 5), stirWater: (a) => a.stir('step', 0.6, 0, true, 5), stone: (a) => a.knock('stone', 5, 2), swing: (a) => a.swing(), thud: (a) => a.knock('ground', 5, 2),
      ...Object.fromEntries((['earth', 'grass', 'ice', 'leaves', 'moss', 'mud', 'sand', 'snow', 'stone', 'water', 'wood'] as const).map((surface) => [`step on ${surface}`, (a: Ambience) => a.step(surface, 'walk', 0.05)])),
    }
    const [on, off] = [setUp(0.7), setUp(0)]
    for (const [name, happen] of Object.entries(happenings)) {
      const before = on.audio.nodes.length
      happen(on.ambience)
      happen(off.ambience)
      const sources = on.audio.nodes.slice(before).filter(({ isSource }) => isSource)
      expect(sources.length, name).toBeGreaterThan(0)
      for (const { begins } of sources) expect(begins, name).not.toBe(Infinity)
    }
    expect(off.audio.nodes.filter(({ isSource }) => isSource)).toEqual([])
  })

  it('a herd in the leaves is heard, but only from nearby, and it is no storm', () => {
    const begun = (distance: number): number => {
      const { audio, ambience } = setUp()
      const before = audio.nodes.length
      // Ten boars and their young at a walk, for ten seconds.
      for (let n = 0; n < 150; n++) {
        audio.currentTime += 1 / 15
        ambience.stir('step', 0.42, 0.07, false, distance)
      }
      return audio.nodes.slice(before).filter(({ isSource }) => isSource).length
    }
    expect(begun(6)).toBeGreaterThan(100)
    expect(begun(6)).toBeLessThan(1000)
    expect(begun(60)).toBe(0)
  })

  describe('twigs that somebody goes through', () => {
    /** Metres along twigs in one step of the simulation: somebody walks between three of them. */
    const THREE_TWIGS = 0.07
    const SECONDS = 5
    const through = ({ leaves = 0, twigs = 0, distance = 0 }): readonly FakeNode[] => {
      const { audio, ambience } = setUp()
      for (let n = 0; n < SECONDS * 60; n++) {
        audio.currentTime += 1 / 60
        ambience.brush(leaves, twigs, distance)
      }
      return audio.nodes.filter(({ isSource }) => isSource)
    }
    const meanLength = (sources: readonly FakeNode[]): number => sources.reduce((sum, { buffer }) => sum + buffer!.duration, 0) / sources.length

    it('rustle all the way, softly with leaves and with short ticks when they are bare', () => {
      const [leafy, bare] = [through({ leaves: THREE_TWIGS }), through({ twigs: THREE_TWIGS })]
      for (const sources of [leafy, bare]) expect(sources.length / SECONDS).toBeGreaterThan(4)
      expect(meanLength(leafy)).toBeGreaterThan(2.5 * meanLength(bare))
    })

    it('are no storm in the thickest hedge', () => {
      expect(through({ leaves: 40 * THREE_TWIGS, twigs: 40 * THREE_TWIGS }).length / SECONDS).toBeLessThan(45)
    })

    it('are not heard from far away', () => {
      expect(through({ leaves: THREE_TWIGS, twigs: THREE_TWIGS, distance: 80 })).toEqual([])
    })
  })

  it('keeps no more noises after a long walk than after a short one', () => {
    const { audio, ambience } = setUp()
    for (let n = 0; n < 3000; n++) {
      audio.currentTime += 0.5
      ambience.step('leaves', 'walk', 0.1)
      ambience.brush(1, 1)
      ambience.scrape(0.5, 0)
    }
    const lengths = new Set(audio.nodes.flatMap(({ buffer }) => (buffer ? [buffer] : [])))
    expect(lengths.size).toBeLessThan(200)
  })

  it('sounds come from both sides of the head', () => {
    const { audio, run } = setUp()
    run(240, { weather: 'fog' })
    const pans = audio.nodes.filter(({ kind }) => kind === 'panner').map(({ pan }) => pan.value)
    expect(pans.length).toBeGreaterThan(15)
    expect(Math.min(...pans)).toBeLessThan(-0.3)
    expect(Math.max(...pans)).toBeGreaterThan(0.3)
  })
})
