import { beforeAll, describe, expect, it } from 'vitest'
import { vec3, type Vec3 } from '../src/core/math'
import { gazeOf } from '../src/game/ownPosture'
import { viewDirection, type Simulation } from '../src/game/simulation'
import { STEP, type Item } from '../src/physics/physicsWorld'
import { IDLE, type MoveIntent } from '../src/player/player'
import { growForest, openPlace, stoneOf, YAW } from './kickScene'

let sim: Simulation
beforeAll(async () => { sim = await growForest() }, 60_000)

const go = (seconds: number, pitch: number, wish: (time: number) => Partial<MoveIntent> = () => ({})): void => {
  for (let t = STEP; t < seconds; t += STEP) sim.step({ ...IDLE, yaw: YAW, crouch: true, ...wish(t) }, pitch)
}
const beside = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z)

/** Somebody crouches on level ground with a thing in the hands and looks at a place on it, so many metres from the feet. */
const crouchesWith = (item: Item, away: number): { readonly spot: Vec3; readonly pitch: number } => {
  const place = openPlace()
  sim.teleport(place.x, place.z)
  const near = { x: place.x - 0.6, z: place.z }
  item.body.setTranslation({ ...near, y: sim.ground.heightAt(near.x, near.z) + 0.15 }, true)
  item.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  item.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  go(1, -1)
  const [lies, { eye }] = [item.body.worldCom(), gazeOf(sim, YAW, -1)]
  sim.step({ ...IDLE, crouch: true, yaw: Math.atan2(eye.x - lies.x, eye.z - lies.z) }, Math.atan2(lies.y - eye.y, Math.hypot(lies.x - eye.x, lies.z - eye.z)))
  sim.gear.use()
  go(1.8, -0.6)
  if (sim.hands.item !== item) throw new Error('It is not in the hand')
  const wanted = vec3(sim.player.feet.x - away, sim.ground.heightAt(sim.player.feet.x - away, sim.player.feet.z), sim.player.feet.z)
  let pitch = -0.6
  for (let n = 0; n < 5; n++) {
    const from = gazeOf(sim, YAW, pitch).eye
    pitch = Math.atan2(wanted.y - from.y, Math.hypot(wanted.x - from.x, wanted.z - from.z))
    go(0.1, pitch)
  }
  return { spot: sim.physics.castRay(gazeOf(sim, YAW, pitch).eye, viewDirection(YAW, pitch), 10)!.point, pitch }
}

describe('somebody who crouches and wants to lay a thing further away than the hands get', () => {
  it.each([[3, 1.7], [3, 2.4], [3, 3.2], [10, 2], [22, 2.4]])('goes there first: a stone of about %d kg to a place %d m away', (mass, away) => {
    const stone = stoneOf(mass)
    const { spot, pitch } = crouchesWith(stone, away)
    const from = sim.player.feet
    sim.gear.putDown()
    go(6, pitch)
    expect(sim.hands.item).toBeNull()
    expect(beside(stone.body.translation(), spot)).toBeLessThan(0.08)
    expect(sim.player.isCrouching).toBe(true)
    // No step more than it takes.
    expect(beside(sim.player.feet, from)).toBeLessThan(away - 0.6)
    expect(beside(sim.player.feet, from)).toBeGreaterThan(away - 1.5)
  })

  it('stays where they are for a place that the hands reach', () => {
    const stone = stoneOf(3)
    const { spot, pitch } = crouchesWith(stone, 1.1)
    const from = sim.player.feet
    sim.gear.putDown()
    go(3, pitch)
    expect(beside(sim.player.feet, from)).toBeLessThan(0.05)
    expect(beside(stone.body.translation(), spot)).toBeLessThan(0.05)
  })

  it('goes to where they looked when they asked for it, and may look elsewhere on the way', () => {
    const stone = stoneOf(3)
    const { spot, pitch } = crouchesWith(stone, 2.4)
    sim.gear.putDown()
    go(5, pitch - 0.4)
    expect(beside(stone.body.translation(), spot)).toBeLessThan(0.08)
  })

  it('stands still while the other hand collects something on the way', () => {
    const stone = stoneOf(3)
    const { pitch } = crouchesWith(stone, 3)
    sim.gear.putDown()
    go(0.4, pitch)
    expect(sim.hands.layPace).not.toBeNull()
    const bark = [...sim.physics.items.values()].find(({ kind }) => kind === 'bark')!
    const { x, y, z } = sim.player.feet
    bark.body.setTranslation({ x: x - 0.55, y: y + 0.05, z: z + 0.12 }, true)
    sim.hands.collect(bark)
    const from = sim.player.feet
    let collecting = 0
    go(1.2, pitch, () => { if (sim.hands.isCollecting) { collecting += STEP; expect(sim.hands.layPace).toBeNull() } return {} })
    expect(collecting).toBeGreaterThan(0.2)
    expect(beside(sim.player.feet, from)).toBeLessThan(1)
    go(6, pitch)
    expect(sim.hands.item).toBeNull()
  })

  it('keeps it in the hand if they rather walk away, or jump', () => {
    for (const wish of [{ forward: -1 }, { jump: true }]) {
      const stone = stoneOf(3)
      const { pitch } = crouchesWith(stone, 3)
      sim.gear.putDown()
      go(0.3, pitch)
      go(1, pitch, () => wish)
      go(2, pitch)
      expect(sim.hands.item === stone, JSON.stringify(wish)).toBe(true)
      sim.gear.putDown()
      go(5, -1)
      expect(sim.hands.item).toBeNull()
    }
  })

  it('stays low until it lies, also if the key is let go meanwhile', () => {
    const stone = stoneOf(3)
    const { spot, pitch } = crouchesWith(stone, 2.4)
    sim.gear.putDown()
    let wasUp = false
    go(6, pitch, () => { if (sim.hands.item === stone) wasUp ||= !sim.player.isCrouching; return { crouch: false } })
    expect(wasUp).toBe(false)
    expect(sim.player.isCrouching).toBe(false)
    expect(beside(stone.body.translation(), spot)).toBeLessThan(0.08)
  })

  it('lays it down as close as they get where something is in the way', () => {
    const stone = stoneOf(3)
    const { pitch } = crouchesWith(stone, 3)
    const { x, y, z } = sim.player.feet
    for (const aside of [-0.5, 0, 0.5]) sim.physics.addCapsule(vec3(x - 0.9, y - 1, z + aside), vec3(x - 0.9, y + 0.35, z + aside), 0.24, { type: 'wood' })
    sim.gear.putDown()
    go(5, pitch)
    expect(sim.hands.item).toBeNull()
    expect(stone.body.isDynamic()).toBe(true)
    expect(beside(sim.player.feet, { x, y, z })).toBeLessThan(1)
  })
})
