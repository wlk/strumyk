import { describe, expect, it } from 'vitest'
import { hints, type Situation } from '../src/ui/hints'
import { NOTICES, noticeFor, TOUCH_WELCOME } from '../src/ui/messages'
import { explanation, touchButtons } from '../src/ui/touchButtons'

const situation = (patch: Partial<Situation>): Situation => ({ held: null, dragging: false, target: null, climbable: false, canDig: false, canDaub: false, canStandUp: false, hasSoil: false, icy: false, kickable: false, pushable: false, atBoulder: false, pushing: false, canPull: false, bothHands: false, seat: false, sitting: false, ...patch })
const shown = (patch: Partial<Situation>): Record<string, string> =>
  Object.fromEntries(Object.entries(touchButtons(situation(patch))).filter((entry): entry is [string, string] => entry[1] !== null))

const ALL: readonly Situation[] = ([null, 'rock', 'stick', 'shovel'] as const).flatMap((held) => ([null, 'tree', 'rock', 'stick', 'branch', 'log', 'shovel'] as const).flatMap((target) =>
  [false, true].flatMap((climbable) => [false, true].flatMap((canDig) => [false, true].flatMap((hasSoil) => [false, true].map((icy) =>
    situation({ held, target, climbable, canDig, hasSoil, icy, canDaub: icy, canStandUp: held === 'stick' && icy, kickable: icy, bothHands: held === 'rock' && icy, seat: canDig })))))))

describe('buttons on the screen', () => {
  it('always offer to jump and to crouch, and nothing else without a reason', () => {
    expect(shown({})).toEqual({ jump: 'Jump', crouch: 'Crouch' })
    expect(shown({ climbable: true }).jump).toBe('Climb')
  })

  it('say what can be done with the thing ahead', () => {
    expect(shown({ target: 'rock' }).use).toBe('Pick up')
    expect(shown({ target: 'branch' }).use).toBe('Hold to drag')
    expect(shown({ target: 'log' }).use).toBe('Hold to drag')
    expect(shown({ target: 'shovel' }).use).toBe('Take')
    expect(shown({ target: 'tree' }).use).toBe('Shake')
    expect(shown({ held: 'rock', target: 'stick' }).use).toBe('Collect')
    expect(shown({ held: 'rock', target: 'log' }).use).toBeUndefined()
    expect(shown({ held: 'rock', target: 'stick', bothHands: true }).use).toBeUndefined()
  })

  it('offer everything that the thing in the hand can do', () => {
    expect(shown({ held: 'rock' })).toMatchObject({ primary: 'Hit / throw', drop: 'Put down', stow: 'Put away' })
    expect(shown({ held: 'bark' })).toMatchObject({ primary: 'Throw', drop: 'Put down', stow: 'Put away' })
    expect(shown({ held: 'shovel' })).toEqual({ jump: 'Jump', crouch: 'Crouch', drop: 'Put down', stow: 'Put away' })
    expect(shown({ held: 'shovel', canDig: true, hasSoil: true })).toMatchObject({ primary: 'Dig', secondary: 'Heap up' })
  })

  it('offer a kick, with full hands too, when the boot would meet something', () => {
    expect(shown({ kickable: true })).toEqual({ kick: 'Kick', jump: 'Jump', crouch: 'Crouch' })
    expect(shown({ held: 'shovel', canDig: true, hasSoil: true, icy: true, kickable: true })).toMatchObject({ kick: 'Kick', primary: 'Dig', secondary: 'Heap up' })
  })

  it('offer to stand wood up, also while a branch is dragged, and to plaster what is built', () => {
    expect(shown({ held: 'stick', canStandUp: true }).prop).toBe('Prop up')
    expect(shown({ held: 'branch', dragging: true, canStandUp: true })).toEqual({ use: 'Hold to drag', prop: 'Prop up', jump: 'Jump', crouch: 'Crouch' })
    expect(shown({ held: 'shovel', canDaub: true, hasSoil: true }).secondary).toBe('Plaster')
    expect(shown({ held: 'shovel', canDaub: true }).secondary).toBeUndefined()
    // Both have the same place on the screen.
    expect(ALL.map(touchButtons).filter(({ prop, secondary }) => prop && secondary)).toEqual([])
  })

  it('offer to push in front of a rock, also of one that will not move, and do not change below the thumb', () => {
    for (const now of [{ pushable: true, kickable: true }, { atBoulder: true }, { pushing: true }]) expect(shown(now).kick).toBe('Kick / push')
  })

  it('while a branch is dragged, the button below the thumb stays the same', () => {
    expect(shown({ held: 'branch', dragging: true, target: 'rock' })).toEqual({ use: 'Hold to drag', jump: 'Jump', crouch: 'Crouch' })
  })

  it('offer a seat where there is one, and whoever sits only the way up again', () => {
    expect(shown({ seat: true })).toEqual({ sit: 'Sit down', jump: 'Jump', crouch: 'Crouch' })
    for (const now of ALL) expect(shown({ ...now, sitting: true })).toEqual({ sit: 'Stand up' })
  })

  it('are there for every key that the hints for the keyboard name', () => {
    const keyOf = { E: 'use', V: 'prop', X: 'kick', R: 'stow', Q: 'drop', Space: 'jump', Z: 'sit' } as const
    for (const now of ALL) {
      const buttons = touchButtons(now)
      const { around, hand } = hints(now)
      for (const [, key] of `${around} ${hand}`.matchAll(/\[([^\]]+)\]/g)) {
        // G puts down, but with the shovel it heaps up soil. F kicks when the hands are empty.
        const button = key === 'G' ? (now.held === 'shovel' ? 'secondary' : 'drop')
          : key === 'F' ? (now.held === null ? 'kick' : 'primary') : keyOf[key as keyof typeof keyOf]
        expect(buttons[button], `${key} with ${JSON.stringify(now)}`).not.toBeNull()
      }
    }
  })
})

describe('texts on a touch screen', () => {
  it('never name a key', () => {
    for (const now of ALL) expect(explanation(now)).not.toMatch(/\[/)
    for (const notice of Object.keys(NOTICES) as (keyof typeof NOTICES)[]) expect(noticeFor(notice, 'touch')).not.toMatch(/\[/)
    expect(TOUCH_WELCOME).not.toMatch(/\[|mouse|key/i)
  })

  it('still explain what no button can do', () => {
    expect(explanation(situation({ held: 'rock', target: 'branch' }))).toBe('To drag the branch, put the rock down first')
    expect(explanation(situation({ held: 'rock', target: 'log' }))).toBe('To drag the log, put the rock down first')
    expect(explanation(situation({ held: 'rock', target: 'stick', bothHands: true }))).toBe('To pack the stick, put the rock down first')
    expect(explanation(situation({ target: 'rock' }))).toBe('')
  })

  it('are the same as with the keyboard where no key is named', () => {
    expect(noticeFor('roots', 'touch')).toBe(NOTICES.roots)
    expect(noticeFor('tooLong', 'keys')).toBe(NOTICES.tooLong)
  })
})
