import { describe, expect, it } from 'vitest'
import { Instruments, seatsFor } from '../src/audio/instruments'
import { registerOf, VOICES, type Voice } from '../src/audio/score'
import { createRandom } from '../src/core/random'
import { FakeAudio, type FakeBuffer } from './fakeAudio'

const setUp = () => {
  const audio = new FakeAudio()
  const instruments = new Instruments(audio.context, createRandom(3))
  const seats = seatsFor(audio.context, audio.output)
  return { audio, play: (voice: Voice, midi: number, at = 1) => instruments.play({ voice, midi, start: 0, duration: 2, velocity: 0.6 }, at, 1000, seats) }
}
const bufferOf = (sounding: { readonly source: unknown }): FakeBuffer => (sounding.source as { readonly buffer: FakeBuffer }).buffer

describe('the instruments', () => {
  it.each(VOICES)('%s begins when it should and says when it is over', (voice) => {
    const { audio, play } = setUp()
    const soundings = play(voice, Math.round((registerOf(voice)[0] + registerOf(voice)[1]) / 2))
    expect(soundings.length).toBeGreaterThan(0)
    for (const { until } of soundings) expect(until).toBeGreaterThan(1.2)
    // The one that only makes the others tremble is no sound of its own.
    expect(soundings.length - audio.startedIn(1, 1.001).length).toBeLessThanOrEqual(1)
    expect(audio.alive(Math.max(...soundings.map(({ until }) => until)) + 0.01)).toBe(0)
  })

  it('make a plucked note once, and forget those that nobody has played for long', () => {
    const { play } = setUp()
    const [first] = play('harp', 60)
    expect(bufferOf(play('harp', 60)[0]!)).toBe(bufferOf(first!))
    for (let midi = 45; midi < 85; midi++) if (midi !== 60) {
      play('harp', midi)
      // This one is played again and again.
      play('harp', 64)
    }
    const often = bufferOf(play('harp', 64)[0]!)
    expect(bufferOf(play('harp', 60)[0]!)).not.toBe(bufferOf(first!))
    expect(bufferOf(play('harp', 64)[0]!)).toBe(often)
  })
})
