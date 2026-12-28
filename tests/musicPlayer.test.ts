import { describe, expect, it } from 'vitest'
import { MusicPlayer, type Scene } from '../src/audio/music'
import { REGIONS } from '../src/audio/regions'
import { SEASONS, weathersOf } from '../src/config/settings'
import { createRandom } from '../src/core/random'
import { FakeAudio, type FakeNode } from './fakeAudio'

const TICK = 0.1
const FOREST: Scene = { season: 'lateAutumn', weather: 'fog', region: 'forest' }

const setUp = (scene: Scene = FOREST, volume = 0.5) => {
  const audio = new FakeAudio()
  const player = new MusicPlayer(audio.context, audio.output, createRandom(8))
  player.setVolume(volume)
  player.play(scene)
  /** Lets time pass, and returns what was seen every tenth of a second. */
  const run = <T>(seconds: number, look: (time: number) => T, scene?: Scene, byItself = false): readonly T[] =>
    Array.from({ length: Math.round(seconds / TICK) }, () => {
      audio.currentTime += TICK
      if (scene) player.play(scene, byItself)
      player.update()
      return look(audio.currentTime)
    })
  return { audio, player, run }
}
/** The gains that the pieces play through, one after the other: how loud each is now. */
const pieces = (audio: FakeAudio): readonly FakeNode[] => audio.nodes.filter((node) => node.kind === 'gain' && [...node.everyOutput].some((next) => 'kind' in next && next.kind === 'convolver'))

describe('the player of the music', () => {
  it('begins softly with what fits to season, weather and land', () => {
    const { audio, player, run } = setUp()
    run(3, () => null)
    expect(player.now).toEqual(FOREST)
    expect(player.changes).toBe(1)
    expect(audio.startedIn(0, 3).length).toBeGreaterThan(3)
  })

  it('writes nothing while it is switched off, and goes on later', () => {
    const { audio, player, run } = setUp(FOREST, 0)
    run(30, () => null)
    expect(audio.startedIn(0, 30)).toEqual([])
    expect(player.now).toEqual(FOREST)
    player.setVolume(0.5)
    run(5, () => null)
    expect(audio.startedIn(30, 35).length).toBeGreaterThan(3)
  })

  it('changes at once with season and weather, as somebody wanted it', () => {
    const { audio, player, run } = setUp()
    run(14, () => null)
    player.play({ ...FOREST, season: 'winter' })
    expect(player.now?.season).toBe('winter')
    expect(player.changes).toBe(2)
    run(7, () => null)
    const [old, fresh] = pieces(audio)
    expect(old!.gain.value).toBeLessThan(0.05)
    expect(fresh!.gain.value).toBeGreaterThan(0.5)
  })

  it('waits for the end of the bar when the land changes, and fades for eight to twelve seconds', () => {
    const { audio, player, run } = setUp()
    run(14, () => null)
    const rock: Scene = { ...FOREST, region: 'rock' }
    const seen = run(40, (time) => ({ time, region: player.now?.region, loud: pieces(audio).map(({ gain }) => gain.value) }), rock)
    const began = seen.find(({ region }) => region === 'rock')!.time
    // Bars of this piece are eleven seconds long.
    expect(began).toBeGreaterThan(14.2)
    expect(began).toBeLessThan(26)
    expect(player.changes).toBe(2)
    const [full, rests] = [seen.at(-1)!.loud[1]!, seen.find(({ loud }) => loud[1] !== undefined)!.loud[0]!]
    const first = seen.find(({ loud }) => (loud[1] ?? 0) > 0.02 * full)!.time
    const last = seen.find(({ loud }) => (loud[1] ?? 0) > 0.98 * full)!.time
    expect(last - first).toBeGreaterThan(7.5)
    expect(last - first).toBeLessThan(12)
    const gone = seen.find(({ loud }) => loud[0]! < 0.03 * rests)!.time
    expect(gone - first).toBeGreaterThan(6)
    expect(gone - first).toBeLessThan(12.5)
    // The first notes of the new piece begin with its bar.
    expect(audio.startedIn(first - 0.5, first + 3).length).toBeGreaterThan(3)
  })

  it('takes its time as well when the weather changes by itself: nobody has asked for it', () => {
    const { audio, player, run } = setUp()
    run(14, () => null)
    const clear: Scene = { ...FOREST, weather: 'clear' }
    const seen = run(40, (time) => ({ time, weather: player.now?.weather, loud: pieces(audio).map(({ gain }) => gain.value) }), clear, true)
    expect(seen[0]!.weather).toBe('fog')
    const began = seen.find(({ weather }) => weather === 'clear')!.time
    expect(began).toBeLessThan(26)
    expect(player.changes).toBe(2)
    const full = seen.at(-1)!.loud[1]!
    const first = seen.find(({ loud }) => (loud[1] ?? 0) > 0.02 * full)!.time
    const last = seen.find(({ loud }) => (loud[1] ?? 0) > 0.98 * full)!.time
    expect(last - first).toBeGreaterThan(7.5)
  })

  it('stays with its piece for whoever comes back before the bar is over', () => {
    const { player, run } = setUp()
    run(14, () => null)
    run(2, () => null, { ...FOREST, region: 'rock' })
    run(60, () => null, FOREST)
    expect(player.changes).toBe(1)
  })

  it('does not wait for the end of a pause', () => {
    const { audio, player, run } = setUp()
    const pauseAt = run(400, (time) => (player.isResting ? time : Infinity)).find(Number.isFinite)!
    expect(pauseAt).toBeLessThan(400)
    while (!player.isResting) run(TICK, () => null)
    const from = audio.currentTime
    run(3, () => null, { ...FOREST, region: 'lake' })
    expect(player.now?.region).toBe('lake')
    expect(audio.startedIn(from, from + 4).length).toBeGreaterThan(2)
  })

  it('never cuts a note: one that comes late begins late', () => {
    const { audio, run } = setUp()
    run(9, () => null)
    // The picture stands still for three seconds, just when the next bar was due.
    audio.currentTime += 3
    const before = audio.nodes.length
    run(0.2, () => null)
    const fresh = audio.nodes.slice(before).filter(({ isSource }) => isSource)
    expect(fresh.length).toBeGreaterThan(3)
    for (const node of fresh) expect(node.begins).toBeGreaterThan(12)
  })

  it('makes the notes of harp and kalimba ahead, one at a time: many at once would hold up the picture', () => {
    for (const region of ['fen', 'open', 'ruins'] as const) {
      const { audio, run } = setUp({ season: 'summer', weather: 'clear', region })
      const create = audio.createBuffer
      let made = 0
      audio.createBuffer = (...size) => { made++; return create(...size) }
      const each = run(200, () => { const count = made; made = 0; return count })
      expect(Math.max(...each), region).toBe(1)
      expect(each.filter((count) => count > 0).length, region).toBeGreaterThan(4)
    }
  })

  it('keeps a bounded number of nodes, however often the land changes', () => {
    const { audio, run } = setUp()
    let most = 0
    for (let n = 0; n < 24; n++) run(25, () => { most = Math.max(most, audio.alive()) }, { ...FOREST, region: REGIONS[n % REGIONS.length]! })
    expect(most).toBeLessThan(330)
    // After the last change only one piece is left.
    run(30, () => null)
    expect(pieces(audio).filter(({ outputs }) => outputs.size > 0).length).toBe(1)
  })

  it.each(SEASONS)('%s: plays every piece without asking an instrument for what it cannot do', (season) => {
    for (const weather of weathersOf(season)) for (const region of REGIONS) {
      const { audio, run } = setUp({ season, weather, region })
      run(24, () => null)
      expect(audio.startedIn(0, 24).length).toBeGreaterThan(5)
      expect(audio.alive()).toBeLessThan(200)
    }
  })
})
