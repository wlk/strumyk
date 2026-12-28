import { describe, expect, it } from 'vitest'
import { Introduction } from '../src/game/shell/introduction'
import { STEP } from '../src/physics/physicsWorld'
import type { PadKind } from '../src/player/pad'
import { IDLE, type MoveIntent } from '../src/player/player'

/** Seconds after which everybody has noticed the picture. */
const NOTICED = 2.5

/** Somebody at the beginning of a walk, and what is on their screen. */
const beginner = () => {
  const screen: string[] = []
  const introduction = new Introduction({ show: (kind) => screen.push(kind), hide: () => screen.push('gone') })
  let view = { yaw: 0.4, pitch: -0.1 }
  let inHand: PadKind | null = null
  return {
    introduction, screen,
    take(kind: PadKind) {
      inHand = kind
      introduction.give(kind)
    },
    /** Its battery is empty, or the player touches the screen instead. */
    lose() { inHand = null },
    /** Time passes. The player does the same all the while. */
    wait(seconds: number, intent: Partial<MoveIntent> = {}) {
      for (let t = 0; t < seconds; t += STEP) introduction.step({ ...IDLE, yaw: view.yaw, ...intent }, view.pitch, inHand)
    },
    turn(yaw: number, pitch = 0) { view = { yaw: view.yaw + yaw, pitch: view.pitch + pitch } },
  }
}
/** The same, with the picture on the screen for a while. */
const reader = () => {
  const one = beginner()
  one.take('standard')
  one.wait(NOTICED)
  expect(one.screen).toEqual(['standard'])
  return one
}

describe('the picture of the controller', () => {
  it('is not there before somebody has a controller', () => {
    const one = beginner()
    one.wait(1, { forward: 1 })
    one.introduction.acted()
    one.introduction.cover()
    expect(one.screen).toEqual([])
  })

  it('stays while the player reads, and goes by itself in the end', () => {
    const one = beginner()
    one.take('steam')
    one.wait(12)
    expect(one.screen).toEqual(['steam'])
    one.wait(6)
    expect(one.screen).toEqual(['steam', 'gone'])
  })

  it('goes as soon as the player walks, jumps or crouches', () => {
    for (const intent of [{ forward: 1 }, { forward: -0.3 }, { right: 0.5 }, { jump: true }, { crouch: true }]) {
      const one = reader()
      one.wait(STEP, intent)
      expect(one.screen, JSON.stringify(intent)).toEqual(['standard', 'gone'])
    }
  })

  it('goes when the player looks around, but not from a thumb that only rests on its pad', () => {
    const one = reader()
    for (let n = 0; n < 120; n++) {
      one.turn(n % 2 ? 0.02 : -0.02, n % 3 ? 0.01 : -0.02)
      one.wait(STEP)
    }
    expect(one.screen).toEqual(['standard'])
    one.turn(0.3)
    one.wait(STEP)
    expect(one.screen).toEqual(['standard', 'gone'])
  })

  it('goes when the player uses something', () => {
    const one = reader()
    one.introduction.acted()
    one.wait(STEP)
    expect(one.screen).toEqual(['standard', 'gone'])
  })

  it('is seen for a moment also by somebody who walks on at once', () => {
    const one = beginner()
    one.take('standard')
    one.wait(1, { forward: 1 })
    expect(one.screen).toEqual(['standard'])
    one.wait(1, { forward: 1 })
    expect(one.screen).toEqual(['standard', 'gone'])
  })

  it('goes after that moment when something was used meanwhile, also if the player then stands still', () => {
    const [picker, jumper] = [beginner(), beginner()]
    for (const one of [picker, jumper]) {
      one.take('standard')
      one.wait(1)
    }
    picker.introduction.acted()
    jumper.wait(STEP, { jump: true })
    for (const one of [picker, jumper]) {
      expect(one.screen).toEqual(['standard'])
      one.wait(1)
      expect(one.screen).toEqual(['standard', 'gone'])
    }
  })

  it('stays for somebody who stops to read it', () => {
    const one = beginner()
    one.take('standard')
    // The button that began the walk is pressed twice, the mouse is pushed aside, and a few steps are made.
    one.wait(0.3)
    one.introduction.acted()
    one.turn(0.8)
    one.wait(0.8, { forward: 1 })
    one.wait(8)
    expect(one.screen).toEqual(['standard'])
  })

  it('makes room for a panel, and does not come back to somebody who has seen it', () => {
    const one = reader()
    one.introduction.cover()
    expect(one.screen).toEqual(['standard', 'gone'])
    one.take('standard')
    one.wait(1)
    expect(one.screen).toEqual(['standard', 'gone'])
  })

  it('comes back when a panel has covered it before anybody could read it', () => {
    const one = beginner()
    // The first button of all was the one for the settings.
    one.take('standard')
    one.introduction.cover()
    one.wait(1)
    expect(one.screen).toEqual(['standard', 'gone'])
    one.take('standard')
    one.wait(1)
    expect(one.screen).toEqual(['standard', 'gone', 'standard'])
    one.wait(1, { forward: 1 })
    expect(one.screen).toEqual(['standard', 'gone', 'standard', 'gone'])
  })

  it('goes with its controller, and comes back with it if nobody could read it', () => {
    const [seen, unseen] = [reader(), beginner()]
    unseen.take('standard')
    for (const one of [seen, unseen]) {
      one.lose()
      one.wait(STEP)
      expect(one.screen).toEqual(['standard', 'gone'])
      one.take('standard')
    }
    expect(seen.screen).toEqual(['standard', 'gone'])
    expect(unseen.screen).toEqual(['standard', 'gone', 'standard'])
  })

  it('comes once for each kind of controller', () => {
    const one = reader()
    one.wait(STEP, { forward: 1 })
    one.take('standard')
    one.take('steam')
    expect(one.screen).toEqual(['standard', 'gone', 'steam'])
    // As long as every other one: nobody has seen this one yet.
    one.wait(0.5, { forward: 1 })
    expect(one.screen).toEqual(['standard', 'gone', 'steam'])
    one.wait(2, { forward: 1 })
    one.take('steam')
    expect(one.screen).toEqual(['standard', 'gone', 'steam', 'gone'])
  })
})
