import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { FlightShow, type FlightStage } from '../src/game/flyover/show'
import type { Onlooker } from '../src/game/systems/watching'
import { STEP } from '../src/physics/physicsWorld'
import { createLayout, type Layout } from '../src/world/layout'

let layout: Layout
/** What happened on the stage, in its order. */
let log: string[]
let watched: (Onlooker | null)[]
/** How far the year had got each time. */
let shares: number[]
let failed: unknown[]
let show: FlightShow
/** While this is set, the forest cannot be looked at: the graphics card is gone, or the like. */
let broken = false

const forest = {
  watch: (onlooker: Onlooker, share: number): void => {
    if (broken) throw new Error('The forest cannot be watched')
    watched.push(onlooker)
    shares.push(share)
    log.push('camera')
  },
  remind: (): void => { log.push('season') },
  leave: (): void => {
    watched.push(null)
    log.push('player')
  },
}
const said = (word: string) => async (): Promise<void> => { log.push(word) }
/** Everything that was waiting for the stage has gone on. */
const settled = (): Promise<void> => new Promise((done) => setTimeout(done))
const fly = (seconds: number): void => { for (let t = 0; t < seconds; t += STEP) show.step() }

beforeAll(() => { layout = createLayout() })

/** A show on a stage where everything happens at once, except what a test wants to wait for. */
const showOn = (other: Partial<FlightStage> = {}): FlightShow => new FlightShow({
  curtain: { close: said('dark'), open: said('light') },
  caption: { open: () => { log.push('caption') }, close: () => { log.push('no caption') }, name: () => undefined },
  settle: said('pictures'),
  onOver: () => { log.push('choice') },
  onFailed: (error) => { failed.push(error) },
  ...other,
})
/** Something that takes until the test says so. */
const pending = (): { readonly wait: () => Promise<void>; readonly end: () => void } => {
  let end = (): void => undefined
  const over = new Promise<void>((done) => { end = done })
  return { wait: () => over, end: () => end() }
}

beforeEach(() => {
  log = []
  watched = []
  shares = []
  failed = []
  broken = false
  show = showOn()
})

describe('the show of the flight over the forest', () => {
  it('tells the forest of new settings as long as the camera is in it', async () => {
    show.remind()
    show.begin(forest, layout)
    show.remind()
    expect(log).not.toContain('season')
    await settled()
    show.remind()
    expect(log.filter((word) => word === 'season')).toHaveLength(1)
    await show.land()
    show.remind()
    expect(log.filter((word) => word === 'season')).toHaveLength(1)
  })

  it('moves the camera to the lake only in the dark, and flies when the picture is back', async () => {
    expect(show.on).toBe(false)
    expect(show.cameraAt(1)).toBeNull()
    show.begin(forest, layout)
    expect(show.on).toBe(true)
    // Until it is dark, the eyes of the player are the camera.
    expect(show.cameraAt(1)).toBeNull()
    expect(show.state).toBeNull()
    await settled()
    expect(log).toEqual(['dark', 'camera', 'pictures', 'caption', 'light'])
    expect(watched[0]!.x).toBeGreaterThan(600)
    expect(show.state).toMatchObject({ seconds: 0, place: 'The lake' })
    expect(show.state!.round).toBeGreaterThan(400)
  })

  it('takes the forest along with every step, and shows the way between two steps', async () => {
    show.begin(forest, layout)
    await settled()
    const from = show.cameraAt(1)!
    fly(2)
    const [before, now] = [show.cameraAt(0)!, show.cameraAt(1)!]
    expect(show.state!.seconds).toBeCloseTo(2, 1)
    expect(now.x).toBeLessThan(from.x - 2)
    expect(watched.at(-1)).toMatchObject(now)
    // The picture between two steps lies between them: one step back at most.
    expect(before.x).toBeGreaterThan(now.x)
    expect(before.x - now.x).toBeLessThan(12 * STEP)
    expect(show.cameraAt(0.5)!.x).toBeCloseTo((before.x + now.x) / 2, 2)
  })

  it('takes the year along, evenly on each way', async () => {
    show.begin(forest, layout)
    await settled()
    expect(shares).toHaveLength(1)
    expect(shares[0]).toBeLessThan(0.1)
    fly(3)
    shares.slice(1).forEach((share, n) => expect(share).toBeGreaterThan(shares[n]!))
    const { round: lasts } = show.state!
    expect(shares.at(-1)! - shares[0]!).toBeCloseTo(3 / (lasts / 2), 2)
  })

  it('ends when asked: dark, the forest back around the player, then the choice how to begin', async () => {
    show.begin(forest, layout)
    await settled()
    fly(1)
    log.length = 0
    void show.land()
    // The camera flies on while the picture goes dark.
    expect(show.cameraAt(1)).not.toBeNull()
    void show.land()
    await settled()
    expect(log).toEqual(['dark', 'no caption', 'player', 'pictures', 'choice', 'light'])
    expect(show.on).toBe(false)
    expect(show.cameraAt(1)).toBeNull()
    expect(show.state).toBeNull()
    show.step()
    expect(watched.at(-1)).toBeNull()
  })

  it('goes on without end until somebody has seen enough, and can be watched again from the lake', async () => {
    show.begin(forest, layout)
    await settled()
    const { round: lasts } = show.state!
    log.length = 0
    // At the spring, over the lake where the round begins anew, and in the twentieth round.
    for (const round of [0.5, 1, 20]) {
      show.skip(lasts * round - 18)
      const before = show.cameraAt(1)!
      fly(27)
      await settled()
      expect(show.on, `round ${round}`).toBe(true)
      expect(show.state!.seconds).toBeCloseTo(lasts * round + 9, 1)
      // It has turned round.
      expect(Math.sin(before.yaw) * Math.sin(show.cameraAt(1)!.yaw), `round ${round}`).toBeLessThan(0)
    }
    expect(new Set(log)).toEqual(new Set(['camera']))
    await show.land()
    expect(log.at(-2)).toBe('choice')
    expect(show.on).toBe(false)
    show.begin(forest, layout)
    await settled()
    expect(show.state!.seconds).toBe(0)
    expect(show.cameraAt(1)!.x).toBeGreaterThan(600)
  })

  it('begins only once, and not at all when the walk begins meanwhile', async () => {
    show.begin(forest, layout)
    show.begin(forest, layout)
    show.abandon()
    await settled()
    expect(watched).toEqual([])
    expect(log.filter((word) => word === 'dark')).toHaveLength(1)
    expect(log.at(-1)).toBe('light')
    expect(show.on).toBe(false)
    // Neither a step nor a wish to land brings it back.
    show.step()
    await show.land()
    expect(log).not.toContain('choice')
  })

  it('gives up in the air when the walk begins: the forest is around the player at once', async () => {
    show.begin(forest, layout)
    await settled()
    fly(1)
    log.length = 0
    show.abandon()
    expect(log).toEqual(['no caption', 'player', 'light'])
    expect(show.cameraAt(1)).toBeNull()
  })

  it('gives the forest back when the walk begins while the lake is still being made', async () => {
    const pictures = pending()
    show = showOn({ settle: pictures.wait })
    show.begin(forest, layout)
    await settled()
    expect(log).toEqual(['dark', 'camera'])
    // Unseen, but the camera is over the lake already.
    expect(show.cameraAt(1)!.x).toBeGreaterThan(600)
    show.abandon()
    expect(log).toEqual(['dark', 'camera', 'no caption', 'player', 'light'])
    pictures.end()
    await settled()
    // The flight that was on its way does not begin after all.
    expect(log).not.toContain('caption')
    expect(show.on).toBe(false)
    expect(watched.filter((onlooker) => onlooker === null)).toHaveLength(1)
  })

  it('offers no choice when the walk begins while the picture goes dark for the landing', async () => {
    const dark = pending()
    let closed = 0
    show = showOn({ curtain: { close: () => (++closed === 1 ? said('dark')() : dark.wait()), open: said('light') } })
    show.begin(forest, layout)
    await settled()
    fly(1)
    void show.land()
    show.abandon()
    dark.end()
    await settled()
    expect(log).not.toContain('choice')
    expect(watched.filter((onlooker) => onlooker === null)).toHaveLength(1)
    expect(show.on).toBe(false)
  })

  it('says so when it cannot begin, and leaves the picture light', async () => {
    broken = true
    show.begin(forest, layout)
    await settled()
    expect(failed).toHaveLength(1)
    expect(log.at(-1)).toBe('light')
    expect(show.on).toBe(false)
    expect(show.cameraAt(1)).toBeNull()
  })
})
