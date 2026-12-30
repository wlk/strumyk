import { beforeAll, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { length, sub, turnBetween, vec3 } from '../src/core/math'
import { COMMANDS, type Commanded } from '../src/game/shell/commands'
import { situationOf } from '../src/game/shell/situation'
import { listenerOf, soundscapeOf } from '../src/game/shell/soundscape'
import { Simulation } from '../src/game/simulation'
import { Pushing } from '../src/game/systems/pushing'
import { Sitting } from '../src/game/systems/sitting'
import { Watching } from '../src/game/systems/watching'
import { FILTER, STEP } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { findSeat } from '../src/player/seats'
import { limitToRange } from '../src/world/land/range'
import { zAt } from '../src/world/stream'
import { seatsAround, seatSession, type SeatSession, type SeatSpot } from './seatSession'
import { goesOn } from './session'

/** Stretches of the stream with trunks, with loose logs and with boulders. */
const PLACES = { trunks: 32, logs: 80, boulders: 377 } as const
/** Seats that are tried on each of them, and how far apart they are looked for, metres: a coarser grid than usual still finds many more. */
const TRIED = 3
const APART = 1.6
/** The eyes of somebody who sits are about this far above the seat, metres. */
const EYES = 0.82

const isWood = ({ on, seat }: SeatSpot): boolean => on.type === 'wood' && !seat.hangs
const isLog = ({ seat }: SeatSpot): boolean => seat.item !== null

/** One forest for all of these tests: every one of them begins with somebody who stands. */
let scene: SeatSession
let trunk: SeatSpot
beforeAll(async () => {
  scene = await seatSession()
  trunk = seatsAround(scene.sim, PLACES.trunks, { suits: isWood, most: 1 })[0]!
}, 120_000)

describe('the key to sit down', () => {
  it('makes the player sit on what is ahead of them, and stand up again', () => {
    const { sim, sitting, go, standBefore } = scene
    standBefore(trunk)
    expect([sitting.isSitting, sitting.canSit, situationOf(sim, trunk.yaw).seat]).toEqual([false, true, true])
    const { feet } = sim.player
    sitting.switch()
    go(2)
    expect(sim.player.isSitting).toBe(true)
    expect(situationOf(sim, scene.look.yaw)).toMatchObject({ seat: false, sitting: true })
    expect(sim.player.eye().y - sitting.seat!.top.y).toBeCloseTo(EYES, 1)
    // Both the body and the eyes are turned away from the trunk by now.
    expect(Math.abs(turnBetween(scene.look.yaw, sitting.seat!.yaw))).toBeLessThan(0.05)
    sitting.switch()
    expect(sitting.seat).toBeNull()
    go(1.2)
    expect(sim.player.isSitting).toBe(false)
    expect(length(sub(sim.player.feet, feet))).toBeLessThan(0.05)
    expect(sitting.canSit).toBe(true)
  })

  it('does nothing where there is no seat, and nobody is told of one', () => {
    const { sim, sitting, go } = scene
    const { x, z } = Array.from({ length: 200 }, (_, n) => ({ x: PLACES.trunks + (n % 20) / 2, z: zAt(PLACES.trunks + (n % 20) / 2, 3 + n / 40) }))
      .find((at) => {
        sim.player.teleport(at.x, at.z)
        return [0, 1, 2, 3, 4, 5].every((n) => findSeat(sim.physics, sim.player.feet, (n * Math.PI) / 3) === null)
      })!
    sim.player.teleport(x, z)
    go(1)
    expect(sitting.canSit).toBe(false)
    sitting.switch()
    go(1)
    expect(sitting.isSitting).toBe(false)
  })

  it('waits for the last step, but not for a walk', () => {
    const { sim, sitting, go, standBefore } = scene
    standBefore(trunk)
    go(0.35, { forward: -1 })
    expect(sitting.canSit).toBe(false)
    sitting.switch()
    go(0.2, { forward: 1 })
    expect(sitting.isSitting).toBe(false)
    go(0.5)
    expect(sitting.isSitting).toBe(true)
    sim.player.standUp()
    go(1)
    sitting.switch()
    go(1, { forward: -1 })
    go(1)
    expect(sitting.isSitting).toBe(false)
  })
})

describe('sitting', () => {
  it('goes on until the player wants to go: any step, a jump or crouching', () => {
    const { sitting, go, sit } = scene
    for (const intent of [{ forward: 1 }, { right: -1 }, { jump: true }, { crouch: true }]) {
      sit(trunk, 1.6)
      go(0.4)
      expect(sitting.isSitting).toBe(true)
      go(0.2, intent)
      expect(sitting.seat).toBeNull()
      go(1.2)
      expect(sitting.isSitting).toBe(false)
    }
  })

  it('is no way out of the forest, and never puts eyes or feet into anything', () => {
    const { sim, sitting, go, standBefore } = scene
    const rapier = sim.physics.rapier
    let sat = 0
    for (const x of Object.values(PLACES)) {
      const spots = seatsAround(sim, x, { step: APART })
      expect(spots.length).toBeGreaterThan(TRIED)
      const every = Math.floor(spots.length / TRIED)
      for (const spot of spots.filter((_, n) => n % every === 0)) {
        const where = `${spot.on.type} at ${spot.at.x.toFixed(1)}, ${spot.at.z.toFixed(2)}`
        standBefore(spot, 0.7)
        const { feet } = sim.player
        const watch = (): void => {
          const [eye, now] = [sim.player.eye(), sim.player.feet]
          let inside = false
          rapier.intersectionsWithPoint(eye, () => { inside = true; return false }, undefined, FILTER.world)
          expect(inside, `eyes in something: ${where}`).toBe(false)
          expect(eye.y, where).toBeGreaterThan(sim.ground.heightAt(eye.x, eye.z) + 0.5)
          expect(now.y, where).toBeGreaterThan(sim.ground.heightAt(now.x, now.z) - 0.15)
          expect(limitToRange(now.x, now.z).limited, where).toBe(false)
        }
        sitting.switch()
        go(1.3, {}, watch)
        if (!sitting.isSitting) continue
        sat++
        go(0.1, { jump: true }, watch)
        go(1.1, {}, watch)
        expect(sitting.isSitting, where).toBe(false)
        expect(length(sub(sim.player.feet, feet)), where).toBeLessThan(0.35)
      }
    }
    // Some lie over the stream, where the boots would stand in deep water.
    expect(sat).toBeGreaterThan(TRIED)
  }, 120_000)

  it('ends when somebody takes the log away', () => {
    const { sim, sitting, go, sit, standBefore } = scene
    // On a slope somebody slips a little until they stand, and then the first one may be too high for them.
    const spot = seatsAround(sim, PLACES.logs, { suits: isLog, most: 6 }).find((one) => { standBefore(one); return sitting.canSit })!
    const { item } = sit(spot)
    const log = sim.physics.items.get(item!)!
    go(1)
    expect(sitting.isSitting).toBe(true)
    const { x, y, z } = log.body.translation()
    log.body.setTranslation({ x: x + 3, y: y + 0.3, z }, true)
    go(0.2)
    expect(sitting.seat).toBeNull()
    go(1)
    expect(sitting.isSitting).toBe(false)
    expect(sim.player.isGrounded).toBe(true)
    expect(sim.player.feet.y).toBeGreaterThan(sim.ground.heightAt(sim.player.feet.x, sim.player.feet.z) - 0.05)
  })

  it('ends when the water rises to the seat, but not for a wave', () => {
    const { sim, sitting, go, sit } = scene
    const { top, boots } = sit(trunk)
    const { sim: water } = sim.water
    /** For one step the water stands so high all around. */
    const flood = (surface: number): void => {
      for (let i = 0; i < water.nx; i++) {
        const x = water.minX + (i + 0.5) * water.cell
        if (Math.abs(x - top.x) > 2) continue
        for (let k = 0; k < water.nz; k++) {
          const c = i * water.nz + k
          if (Math.abs(water.minZ + (k + 0.5) * water.cell - top.z) < 2) water.depth[c] = Math.max(0, surface - water.bed[c]!)
        }
      }
    }
    go(1, {}, () => flood(boots.y + 0.2))
    expect(sitting.isSitting).toBe(true)
    go(0.3, {}, () => flood(boots.y + 0.4))
    expect(sitting.seat).toBeNull()
    go(1.2, {}, () => flood(0))
    expect(sitting.isSitting).toBe(false)
    go(1, {}, () => flood(-10))
  })

  it('keeps what they hold in front of them while they look around, and lets go of a throw', () => {
    const { sim, sitting, look, go, standBefore } = scene
    standBefore(trunk)
    const { feet } = sim.player
    const rock = [...sim.physics.items.values()].find(({ kind, mass }) => kind === 'rock' && mass > 1 && mass < 3)!
    rock.body.setTranslation({ x: feet.x, y: feet.y + 1.2, z: feet.z }, true)
    sim.gear.hands.take(rock.id, rock.body.translation())
    go(1.5)
    sim.gear.primaryStart()
    go(0.4)
    expect(sim.gear.charge).toBeGreaterThan(0)
    sitting.switch()
    go(2.2)
    expect(sim.gear.charge).toBe(0)
    sim.gear.primaryEnd(vec3(0, 0, 0))
    go(0.5)
    expect(sim.gear.hands.item).toBe(rock)
    const { yaw } = sitting.seat!
    for (const turned of [2.6, -2.6]) {
      look.yaw = yaw
      // The view goes wherever the player wants: here they look back over a shoulder.
      for (let n = 0; n < 90; n++) sim.step({ ...IDLE, yaw: yaw + turned * Math.min(1, n / 40) }, -0.1)
      sim.takeEvents()
      const way = sub(rock.body.translation(), sim.player.eye())
      expect(Math.abs(turnBetween(yaw, Math.atan2(-way.x, -way.z))), `${turned}`).toBeLessThan(1.75)
      expect(Math.sign(turnBetween(yaw, Math.atan2(-way.x, -way.z)))).toBe(Math.sign(turned))
      for (let n = 0; n < 90; n++) sim.step({ ...IDLE, yaw: yaw + turned * Math.max(0, 1 - n / 40) }, -0.1)
    }
    sitting.rise()
    go(1)
    sim.gear.putDown()
    go(0.5)
  })

  it('waits until nobody pushes a rock any more, and the key that pushes only gets them up', () => {
    const { sim, sitting, go, standBefore, sit } = scene
    standBefore(trunk)
    const pushes = vi.spyOn(sim.get(Pushing), 'isPushing', 'get').mockReturnValue(true)
    sitting.switch()
    go(1)
    expect([sitting.canSit, sitting.isSitting]).toEqual([false, false])
    pushes.mockRestore()
    sit(trunk)
    COMMANDS.kick({ simulation: sim } as Commanded)
    expect(sitting.seat).toBeNull()
    go(1.2)
    COMMANDS.kickEnd({ simulation: sim } as Commanded)
    expect([sitting.isSitting, sim.footwork.swingAt()]).toEqual([false, null])
  })

  it('leaves no room to dig, and nobody is told that they could', () => {
    const { sim, sitting, look, go, standBefore } = scene
    standBefore(trunk)
    const { feet } = sim.player
    const shovel = sim.physics.items.get(sim.shovelId)!
    shovel.body.setTranslation({ x: feet.x, y: feet.y + 1.2, z: feet.z }, true)
    sim.gear.hands.take(shovel.id, shovel.body.translation())
    go(1.5)
    sitting.switch()
    look.pitch = -1.1
    go(2.2)
    expect(sim.gear.digSpot()).not.toBeNull()
    expect(situationOf(sim, look.yaw)).toMatchObject({ held: 'shovel', canDig: false, sitting: true })
    look.pitch = -0.2
    sitting.rise()
    go(1)
    sim.gear.putDown()
    go(0.5)
  })

  it('waits until a stick stands in the ground that somebody has just begun to stand up', () => {
    const { sim, sitting, look, go, standBefore } = scene
    standBefore(trunk)
    const stick = [...sim.physics.items.values()].find(({ kind }) => kind === 'stick')!
    sim.gear.hands.take(stick.id, stick.body.translation())
    go(1.5)
    // Beside the trunk, where there is soil.
    look.yaw += Math.PI / 2
    look.pitch = -0.95
    go(0.2)
    expect(sim.gear.canStandUp).toBe(true)
    sim.gear.standUp()
    go(0.1)
    expect(sim.gear.hands.work.raising).not.toBeNull()
    look.yaw = trunk.yaw
    sitting.switch()
    while (sim.gear.hands.work.raising) {
      expect(sitting.isSitting).toBe(false)
      go(STEP)
    }
    expect(sim.physics.isFast(stick)).toBe(true)
    look.pitch = -0.2
    go(0.3)
    sitting.switch()
    go(1)
    expect(sitting.isSitting).toBe(true)
    sitting.rise()
    go(1.2)
  })

  it('is not saved: whoever comes back stands beside the seat', () => {
    const { sim, sitting, look, sit, standBefore } = scene
    standBefore(trunk)
    const { feet } = sim.player
    sit(trunk)
    const walk = sim.remember(look)
    expect(length(sub(vec3(walk.player.x, walk.player.y, walk.player.z), feet))).toBeLessThan(0.05)
    const later = new Simulation(sim.layout, DEFAULT_SETTINGS, { settleSeconds: 0.2, waterSeconds: 0.2 }, 0, walk)
    for (let t = 0; t < 0.5; t += STEP) later.step(IDLE, 0)
    expect(later.get(Sitting).isSitting).toBe(false)
    expect(length(sub(later.player.feet, feet))).toBeLessThan(0.15)
    later.dispose()
    sitting.rise()
  }, 60_000)
})

describe('a forest that gets used to somebody', () => {
  it('needs about 15 seconds for that, and forgets them as soon as they stand up', () => {
    const { sitting, go, sit, standBefore } = scene
    standBefore(trunk, 2)
    expect(sitting.stillness).toBe(0)
    sit(trunk, 1.5)
    const begun = sitting.stillness
    expect(begun).toBeLessThan(0.1)
    // With all of the game: nobody may get up by themselves meanwhile.
    go(7)
    expect(sitting.stillness).toBeGreaterThan(0.4)
    expect(sitting.stillness).toBeLessThan(0.6)
    go(8.5)
    expect(sitting.isSitting).toBe(true)
    expect(sitting.stillness).toBe(1)
    sitting.switch()
    go(0.5)
    expect(sitting.stillness).toBeLessThan(0.75)
    go(1.5)
    expect(sitting.stillness).toBe(0)
  })

  it('tells the animals and the ears of it, but not while a camera flies somewhere else', () => {
    const { sim, sitting, look, go, sit } = scene
    const step = vi.spyOn(sim.wildlife, 'step')
    const known = (): readonly (number | undefined)[] =>
      [step.mock.lastCall?.[1].stillness, soundscapeOf(sim, DEFAULT_SETTINGS, listenerOf(sim, look.yaw)).stillness]
    go(0.1)
    expect(known()).toEqual([0, 0])
    sit(trunk, 1.5)
    goesOn(sim, [Sitting], 7.5)
    go(0.1)
    expect(sitting.stillness).toBeGreaterThan(0.4)
    expect(known()).toEqual([sitting.stillness, sitting.stillness])
    sim.get(Watching).watch({ x: sim.player.feet.x + 5, y: 5, z: 4, yaw: 0 })
    go(0.1)
    expect(known()).toEqual([0, 0])
    sim.get(Watching).watch(null)
    go(0.1)
    expect(known()[0]).toBeGreaterThan(0.4)
    sitting.rise()
    go(2)
    step.mockRestore()
  })
})
