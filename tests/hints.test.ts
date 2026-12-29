import { describe, expect, it } from 'vitest'
import { hints, type Situation } from '../src/ui/hints'

const situation = (patch: Partial<Situation>): Situation => ({ held: null, dragging: false, target: null, climbable: false, canDig: false, canDaub: false, canStandUp: false, hasSoil: false, icy: false, kickable: false, pushable: false, atBoulder: false, pushing: false, canPull: false, bothHands: false, seat: false, sitting: false, ...patch })
const PUT_DOWN = /\[(G|Q)\] put down/

describe('hints', () => {
  it('say what the empty hand can do', () => {
    expect(hints(situation({}))).toEqual({ around: '', hand: '' })
    expect(hints(situation({ target: 'branch' })).around).toBe('[E] Hold to drag the branch')
    expect(hints(situation({ target: 'tree' })).around).toBe('[E] Shake the tree')
    expect(hints(situation({ climbable: true, target: 'tree' })).around).toBe('[Space] Climb onto the trunk')
  })

  it('say that a rock can be pushed too, if hands get at it', () => {
    expect(hints(situation({ target: 'rock' })).around).toBe('[E] Pick up the rock')
    expect(hints(situation({ target: 'rock', pushable: true })).around).toBe('[E] Pick up the rock   [X] Hold to push or pull it')
    expect(hints(situation({ target: 'rock', pushable: true, held: 'stick' })).around).toBe('[E] Put the rock into the backpack')
  })

  it('speak of pulling only to somebody whose hands can do it: a boot only pushes, and a boulder stays where it is', () => {
    expect(hints(situation({ target: 'rock', pushable: true, pushing: true, canPull: false, held: 'stick' }))).toEqual({ around: '', hand: 'Look where the rock should go, let go to stop' })
  })

  it('while pushing, say how to steer and to stop, and nothing else', () => {
    expect(hints(situation({ target: 'rock', pushable: true, pushing: true, canPull: true }))).toEqual({ around: '', hand: 'Look where the rock should go, walk back to pull it, let go to stop' })
  })

  it('always say how to put down what is in the hand, whatever the player looks at', () => {
    for (const held of ['rock', 'stick', 'shovel'] as const) for (const target of [null, 'tree', 'rock', 'stick', 'branch', 'shovel'] as const) {
      for (const climbable of [false, true]) for (const canDig of [false, true]) for (const hasSoil of [false, true]) {
        const { hand } = hints(situation({ held, target, climbable, canDig, hasSoil }))
        expect(hand, `${held} in hand, ${target} ahead`).toMatch(PUT_DOWN)
        // With the shovel G heaps up soil.
        expect(hand.includes('[Q] put down')).toBe(held === 'shovel')
      }
    }
  })

  it('with something in the hand: explain the way to a branch, collect other things', () => {
    expect(hints(situation({ held: 'rock', target: 'branch' })).around).toBe('To drag the branch, put the rock down first')
    expect(hints(situation({ held: 'rock', target: 'stick' })).around).toBe('[E] Put the stick into the backpack')
    expect(hints(situation({ held: 'rock', target: 'tree' })).around).toBe('[E] Shake the tree')
    expect(hints(situation({ held: 'rock', target: 'stick', bothHands: true })).around).toBe('To pack the stick, put the rock down first')
    expect(hints(situation({ held: 'rock', target: 'log', bothHands: true })).around).toBe('To drag the log, put the rock down first')
  })

  it('only stones and sticks are hard enough to hit something with', () => {
    expect(hints(situation({ held: 'stick' })).hand).toContain('[F] hit, hold to throw')
    for (const held of ['bark', 'fungus', 'moss'] as const) expect(hints(situation({ held })).hand).toBe('[F] hold to throw   [G] put down   [R] backpack')
  })

  it('shovel: dig and heap only where it works', () => {
    expect(hints(situation({ held: 'shovel' })).hand).toBe('[Q] put down   [R] backpack')
    expect(hints(situation({ held: 'shovel', canDig: true })).hand).toBe('[F] dig   [Q] put down   [R] backpack')
    expect(hints(situation({ held: 'shovel', canDig: true, hasSoil: true })).hand).toBe('[F] dig   [G] heap up soil   [Q] put down   [R] backpack')
  })

  it('shovel: soil goes on wood and stones where the player looks at them', () => {
    expect(hints(situation({ held: 'shovel', canDaub: true, hasSoil: true })).hand).toBe('[G] plaster it with soil   [Q] put down   [R] backpack')
    expect(hints(situation({ held: 'shovel', canDaub: true })).hand).toBe('[Q] put down   [R] backpack')
  })

  it('sticks and branches can be stood up', () => {
    expect(hints(situation({ held: 'stick', canStandUp: true })).hand).toBe('[F] hit, hold to throw   [V] stand it up   [G] put down   [R] backpack')
    expect(hints(situation({ held: 'branch', dragging: true, canStandUp: true })).hand).toBe('[V] lean it on something   Let go of [E] to leave the branch here')
  })

  it('ice within reach of a boot can be broken, if nothing more important is ahead', () => {
    expect(hints(situation({ icy: true })).around).toBe('[F] Break the ice')
    // With something in the hand F belongs to that thing.
    for (const held of ['rock', 'stick', 'shovel'] as const) expect(hints(situation({ icy: true, held })).around).toBe('[X] Break the ice')
    expect(hints(situation({ icy: true, target: 'stick' })).around).toBe('[E] Pick up the stick')
    // A tree beside the player is no reason to hide the ice: each has a key of its own.
    expect(hints(situation({ icy: true, target: 'tree' })).around).toBe('[E] Shake the tree   [F] Break the ice')
    expect(hints(situation({ icy: true, target: 'tree', held: 'rock' })).around).toBe('[E] Shake the tree   [X] Break the ice')
    expect(hints(situation({ icy: true, climbable: true })).around).toBe('[Space] Climb onto the trunk')
  })

  it('offer a seat after everything else, and never as the reason why something else does not work', () => {
    expect(hints(situation({ seat: true })).around).toBe('[Z] Sit down')
    expect(hints(situation({ seat: true, target: 'stick' })).around).toBe('[E] Pick up the stick   [Z] Sit down')
    expect(hints(situation({ seat: true, climbable: true })).around).toBe('[Space] Climb onto the trunk   [Z] Sit down')
    expect(hints(situation({ seat: true, held: 'rock', target: 'branch' })).around).toBe('To drag the branch, put the rock down first')
    expect(hints(situation({ seat: true, held: 'rock' })).hand).toMatch(PUT_DOWN)
  })

  it('leave somebody who sits in peace', () => {
    for (const held of [null, 'rock', 'shovel'] as const) for (const target of [null, 'tree', 'stick'] as const) {
      expect(hints(situation({ sitting: true, held, target, canDig: true, icy: true, climbable: true }))).toEqual({ around: '', hand: '' })
    }
  })

  it('say how to let go of a dragged branch, and nothing else', () => {
    expect(hints(situation({ held: 'branch', dragging: true, target: 'rock' }))).toEqual({ around: '', hand: 'Let go of [E] to leave the branch here' })
  })
})
