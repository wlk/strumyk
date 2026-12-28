import { readdirSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { Queue } from '../src/core/queue'
import { vec3 } from '../src/core/math'
import { Happenings, type GameEvent } from '../src/game/events'
import { every } from '../src/game/systems/clock'
import { Stage, type System, type SystemType } from '../src/game/systems/stage'
import { SYSTEMS } from '../src/game/systems/systems'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { createLayout } from '../src/world/layout'

describe('a queue', () => {
  it('hands over what was added, in order, and only once', () => {
    const queue = new Queue<string>()
    queue.add('step')
    queue.add('splash')
    const taken = queue.take()
    queue.add('call')
    expect(taken).toEqual(['step', 'splash'])
    expect(queue.take()).toEqual(['call'])
    expect(queue.take()).toEqual([])
  })
})

describe('what happens in the forest', () => {
  const flush: GameEvent = { type: 'flush', position: vec3(1, 2, 3) }

  it('is heard by the systems at once, and by picture and sound when they ask', () => {
    const happenings = new Happenings()
    const heard: unknown[] = []
    happenings.on('flush', ({ position }, own) => heard.push([position.x, own]))
    happenings.on('swing', () => heard.push('swing'))
    happenings.add(flush)
    happenings.add(flush, false)
    expect(heard).toEqual([[1, true], [1, false]])
    expect(happenings.take()).toEqual([flush, flush])
  })

  it('comes before what follows from it', () => {
    const happenings = new Happenings()
    happenings.on('flush', () => happenings.add({ type: 'swing', by: 'hand' }))
    happenings.add(flush)
    expect(happenings.take().map(({ type }) => type)).toEqual(['flush', 'swing'])
  })
})

describe('something that is done now and then', () => {
  const dueIn = (due: () => boolean, steps: number): readonly number[] => Array.from({ length: steps }, (_, n) => (due() ? n + 1 : 0)).filter((n) => n > 0)

  it('is due once in so many seconds', () => {
    const [first, second, ...more] = dueIn(every(0.5), 95)
    expect(first! * STEP).toBeCloseTo(0.5, 1)
    expect((second! - first!) * STEP).toBeCloseTo(0.5, 1)
    expect(more).toHaveLength(1)
  })

  it('can begin at once', () => { expect(dueIn(every(0.5, 0), 20)).toEqual([1]) })
})

describe('the systems', () => {
  let stage: Stage
  beforeAll(async () => {
    await loadRapier()
    stage = new Stage(createLayout(7), DEFAULT_SETTINGS, null)
  })

  it('are made once, when somebody asks for them first', () => {
    class Counter { static made = 0; constructor(readonly on: Stage) { Counter.made++ } }
    class Reader { readonly counter: Counter; constructor(on: Stage) { this.counter = on.get(Counter) } }
    expect(stage.get(Reader).counter).toBe(stage.get(Counter))
    expect(stage.get(Counter).on).toBe(stage)
    expect(Counter.made).toBe(1)
  })

  it('say so when two of them cannot be made without each other', () => {
    class Hen { constructor(on: Stage) { on.get(Egg) } }
    class Egg { constructor(on: Stage) { on.get(Hen) } }
    expect(() => stage.get(Hen)).toThrow('Hen')
  })

  it('all have their place in the order of a step, also those that only wait for something to happen', async () => {
    const files = readdirSync(new URL('../src/game/systems/', import.meta.url)).filter((file) => file.endsWith('.ts'))
    const modules: readonly Readonly<Record<string, unknown>>[] = await Promise.all(files.map((file) => import(`../src/game/systems/${file.slice(0, -3)}.ts`)))
    const classes = modules.flatMap((module) => Object.values(module))
      .filter((value): value is SystemType<System> => typeof value === 'function' && value.prototype !== undefined)
    const steps = classes.filter(({ prototype }) => typeof (prototype as System).step === 'function')
    // Nobody asks for these by themselves: without a line in the list nothing would ever happen.
    const waits = classes.filter((type) => String(type).includes('events.on('))
    expect(steps.length).toBeGreaterThan(10)
    expect(waits.length).toBeGreaterThan(1)
    expect([...steps, ...waits].filter((type) => !SYSTEMS.includes(type)).map(({ name }) => name)).toEqual([])
    expect(new Set(SYSTEMS).size).toBe(SYSTEMS.length)
  })
})
