import { describe, expect, it } from 'vitest'
import type { Notice } from '../src/game/gear'
import { hints, type Situation } from '../src/ui/hints'
import { NOTICES, noticeFor, TOUCH_WELCOME, WELCOME, welcomeFor } from '../src/ui/messages'
import { padHints, withButtons } from '../src/ui/padTexts'
import { PAD_PICTURES } from '../src/ui/padPictures'

const NOTHING: Situation = { held: null, dragging: false, target: null, climbable: false, canDig: false, canDaub: false, canStandUp: false, hasSoil: false, icy: false, kickable: false, pushable: false, atBoulder: false, pushing: false, canPull: false, bothHands: false, seat: false, sitting: false }
/** What the picture at the beginning calls them: whoever has seen it knows what the hints mean. */
const ON_THE_PAD = new Set(Object.values(PAD_PICTURES).flatMap(({ left, right }) => [...left, ...right].map(({ name }) => name)))
const named = (text: string): readonly string[] => [...text.matchAll(/\[([^\]]+)\]/g)].map(([, name]) => name!)

describe('texts for a controller', () => {
  it('name its buttons and never a key', () => {
    for (const held of [null, 'rock', 'stick', 'shovel', 'bark'] as const) for (const target of [null, 'tree', 'rock', 'branch', 'log', 'shovel'] as const) {
      for (const climbable of [false, true]) for (const canDig of [false, true]) for (const icy of [false, true]) for (const dragging of [false, true]) {
        const { around, hand } = padHints(hints({ ...NOTHING, held, target, climbable, canDig, icy, dragging, hasSoil: canDig, canDaub: icy, canStandUp: held === 'stick' || dragging, seat: canDig }))
        for (const name of named(`${around} ${hand}`)) expect(ON_THE_PAD, `${around} ${hand}`).toContain(name)
      }
    }
    for (const notice of Object.keys(NOTICES) as Notice[]) for (const name of named(noticeFor(notice, 'pad'))) expect(ON_THE_PAD, notice).toContain(name)
  })

  it('say the same as those for the keyboard', () => {
    expect(padHints(hints({ ...NOTHING, target: 'rock' })).around).toBe('[X] Pick up the rock')
    expect(padHints(hints({ ...NOTHING, icy: true })).around).toBe('[RT] Break the ice')
    // The keyboard kicks with X: that must not become the button X.
    expect(padHints(hints({ ...NOTHING, held: 'rock', icy: true })).around).toBe('[RB] Break the ice')
    expect(padHints(hints({ ...NOTHING, climbable: true })).around).toBe('[A] Climb onto the trunk')
    expect(withButtons('no key at all')).toBe('no key at all')
  })

  it('call things by their names on the controller that is in the hands', () => {
    const seat = hints({ ...NOTHING, seat: true })
    expect(padHints(seat).around).toBe('[Right stick] Sit down')
    expect(padHints(seat, 'steam').around).toBe('[Right pad] Sit down')
    expect(padHints(hints({ ...NOTHING, target: 'rock' }), 'steam').around).toBe('[X] Pick up the rock')
    for (const kind of ['standard', 'steam'] as const) {
      const names = [...PAD_PICTURES[kind].left, ...PAD_PICTURES[kind].right].map(({ name }) => name)
      for (const name of named(padHints(hints({ ...NOTHING, held: 'shovel', canDig: true, hasSoil: true, icy: true, seat: true }), kind).around)) expect(names, kind).toContain(name)
    }
  })

  it('leave the greeting to the picture of the controller, but still say how the walk began', () => {
    expect(welcomeFor('new', 'pad')).toBe('')
    expect(welcomeFor('resumed', 'pad')).toMatch(/goes on where you left it\.$/)
    expect(welcomeFor('new', 'keys')).toBe(WELCOME)
    expect(welcomeFor('resumed', 'touch')).toMatch(new RegExp(`^Your walk goes on.*\\n${TOUCH_WELCOME}$`))
  })
})
