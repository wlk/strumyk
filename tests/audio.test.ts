import { afterEach, describe, expect, it, vi } from 'vitest'
import { Audio } from '../src/audio/audio'
import { DEFAULT_SETTINGS, type Settings } from '../src/config/settings'
import { FakeAudio } from './fakeAudio'

const FOREST = { x: 70, z: 0 } as const
const MIST: Settings = { ...DEFAULT_SETTINGS, season: 'lateAutumn', weather: 'fog' }

const setUp = () => {
  const fake = new FakeAudio()
  vi.stubGlobal('AudioContext', function () { return fake.context })
  const audio = new Audio()
  audio.start(MIST)
  const run = (seconds: number, isDrifting = false): void => {
    for (let t = 0; t < seconds; t += 0.1) {
      fake.currentTime += 0.1
      audio.update(FOREST, { isDrifting })
    }
  }
  run(3)
  return { audio, run }
}

describe('sound and the settings', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('a weather that somebody chooses is heard at once', () => {
    const { audio, run } = setUp()
    audio.apply({ ...MIST, weather: 'rain' })
    run(0.1)
    expect(audio.piece?.weather).toBe('rain')
  })

  it('one that comes by itself waits for the end of the bar, also when the player turns the volume meanwhile', () => {
    const { audio, run } = setUp()
    audio.apply({ ...MIST, weather: 'rain' })
    run(0.1, true)
    expect(audio.piece?.weather).toBe('fog')
    audio.apply({ ...MIST, weather: 'rain', volume: 0.2 })
    run(0.1, true)
    expect(audio.piece?.weather).toBe('fog')
    run(30, true)
    expect(audio.piece?.weather).toBe('rain')
  })

  it('that one is heard at once as well when somebody chooses it before the bar is over', () => {
    const { audio, run } = setUp()
    audio.apply({ ...MIST, weather: 'rain' })
    run(0.1, true)
    expect(audio.piece?.weather).toBe('fog')
    run(0.1)
    expect(audio.piece?.weather).toBe('rain')
  })
})
