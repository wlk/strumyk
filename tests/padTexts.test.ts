import { describe, expect, it } from 'vitest'
import type { Notice } from '../src/game/gear'
import { hints, type Situation } from '../src/ui/hints'
import { NOTICES, noticeFor, PAD_WELCOME, padWelcome, welcomeFor } from '../src/ui/messages'
import { padHints, withButtons } from '../src/ui/padTexts'

const NOTHING: Situation = { held: null, dragging: false, target: null, climbable: false, canDig: false, hasSoil: false, icy: false, kickable: false, bothHands: false }
/** What is written on a controller, or how people call it. */
const ON_THE_PAD = new Set(['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'D-pad ↓', 'Left stick', 'Right stick or pad', 'Menu', 'View'])
const named = (text: string): readonly string[] => [...text.matchAll(/\[([^\]]+)\]/g)].map(([, name]) => name!)

describe('texts for a controller', () => {
  it('name its buttons and never a key', () => {
    for (const held of [null, 'rock', 'stick', 'shovel', 'bark'] as const) for (const target of [null, 'tree', 'rock', 'branch', 'log', 'shovel'] as const) {
      for (const climbable of [false, true]) for (const canDig of [false, true]) for (const icy of [false, true]) for (const dragging of [false, true]) {
        const { around, hand } = padHints(hints({ ...NOTHING, held, target, climbable, canDig, icy, dragging, hasSoil: canDig }))
        for (const name of named(`${around} ${hand}`)) expect(ON_THE_PAD, `${around} ${hand}`).toContain(name)
      }
    }
    for (const notice of Object.keys(NOTICES) as Notice[]) for (const name of named(noticeFor(notice, 'pad'))) expect(ON_THE_PAD, notice).toContain(name)
    for (const name of named(PAD_WELCOME)) expect(ON_THE_PAD).toContain(name)
  })

  it('say the same as those for the keyboard', () => {
    expect(padHints(hints({ ...NOTHING, target: 'rock' })).around).toBe('[X] Pick up the rock')
    expect(padHints(hints({ ...NOTHING, icy: true })).around).toBe('[RT] Break the ice')
    // The keyboard kicks with X: that must not become the button X.
    expect(padHints(hints({ ...NOTHING, held: 'rock', icy: true })).around).toBe('[RB] Break the ice')
    expect(padHints(hints({ ...NOTHING, climbable: true })).around).toBe('[A] Climb onto the trunk')
    expect(withButtons('no key at all')).toBe('no key at all')
  })

  it('greet with the buttons, and say why there is no sound yet', () => {
    expect(welcomeFor('new', 'pad')).toBe(PAD_WELCOME)
    expect(padWelcome(false)).toBe(PAD_WELCOME)
    expect(padWelcome(true)).toMatch(/sound/)
  })
})
