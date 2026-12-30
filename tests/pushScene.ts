import { add, dot, quatFromYaw, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { Pushing } from '../src/game/systems/pushing'
import type { GameEvent, Simulation } from '../src/game/simulation'
import { STEP, type Item } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import { IDLE, type MoveIntent } from '../src/player/player'
import type { FigurePose, Side } from '../src/player/skeleton'
import { drawnPlayer } from './drawnPlayer'
import { openPlace, PITCH, YAW } from './kickScene'
import { ofType } from './session'

/** One step of somebody who holds the key. */
export interface Pushed {
  readonly time: number
  readonly feet: Vec3
  readonly stone: Vec3
  readonly pose: FigurePose
  readonly events: readonly GameEvent[]
  readonly pressing: boolean
  readonly kicking: boolean
  /** The boot that is set against the rock. Null while none is. */
  readonly sole: { readonly side: Side; readonly isOn: boolean } | null
}
interface Scene {
  readonly stone: Item
  readonly ahead?: number
  readonly aside?: number
  /** For how long the key is down, seconds, and how long somebody looks on afterwards. */
  readonly holds: number
  readonly after?: number
  readonly during?: (time: number) => Partial<MoveIntent>
}

/** No thing of the forest has such a number. */
const HUGE = { id: 987_654, kind: 'rock', variant: 0, scale: 1.8 } as const

/** Lays a stone in front of somebody, on level ground, and lets it come to rest there. */
export const layAhead = (sim: Simulation, stone: Item, ahead = 0.65, aside = 0): Vec3 => {
  const spot = openPlace()
  sim.teleport(spot.x, spot.z)
  const { x, z } = add(spot, add(scale(aheadOf(YAW), ahead), vec3(0, 0, -aside)))
  stone.body.setTranslation({ x, y: sim.ground.heightAt(x, z) + stone.floats[0]!.radius + 0.02, z }, true)
  stone.body.setRotation(quatFromYaw(0), true)
  stone.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  stone.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  const usual = stone.body.linearDamping()
  stone.body.setLinearDamping(30)
  for (let t = 0; t < 1; t += STEP) sim.step({ ...IDLE, yaw: YAW }, PITCH)
  stone.body.setLinearDamping(usual)
  sim.takeEvents()
  return spot
}

/** Somebody presses the key in front of a stone and lets go of it after a while. */
export const pushed = (sim: Simulation, { stone, ahead, aside, holds, after = 0, during = () => ({}) }: Scene): readonly Pushed[] => {
  layAhead(sim, stone, ahead, aside)
  const draw = drawnPlayer(sim)
  const pushing = sim.get(Pushing)
  pushing.press('kick')
  const moments: Pushed[] = []
  let isDown = true
  for (let time = STEP; time < holds + after; time += STEP) {
    if (isDown && time > holds) { pushing.release('kick'); isDown = false }
    const intent = { ...IDLE, yaw: YAW, ...during(time) }
    sim.step(intent, PITCH)
    moments.push({
      time, feet: sim.player.feet, stone: stone.body.translation(), pose: draw(intent.yaw, PITCH), events: sim.takeEvents(),
      pressing: pushing.isPushing, kicking: sim.footwork.swingAt() !== null,
      sole: sim.footwork.isAgainst === null ? null : { side: sim.footwork.swingAt()!.side, isOn: sim.footwork.isAgainst },
    })
  }
  if (isDown) pushing.release('kick')
  return moments
}
/** A loose rock that is heavier than any that lies in the forest: nobody can move it. */
export const hugeRock = (sim: Simulation): Item => {
  const spot = openPlace()
  return sim.physics.items.get(HUGE.id) ?? sim.physics.addItem(HUGE, { ...spot, y: spot.y + 1 }, quatFromYaw(0))
}
/** Walks up to boulders until there is one that is high enough for the hands. Returns where the player looks then. */
export const inFrontOfBoulder = (sim: Simulation): number => {
  for (const [n, { x, z, scale }] of sim.layout.boulders.filter(({ scale }) => scale > 0.35 && scale < 3).entries()) {
    const yaw = ((n % 4) * Math.PI) / 2
    sim.teleport(x + Math.sin(yaw) * (scale + 1.6), z + Math.cos(yaw) * (scale + 1.6))
    for (let t = 0; t < 2; t += STEP) sim.step({ ...IDLE, yaw, forward: t < 1.6 ? 1 : 0 }, -0.5)
    if (!sim.footwork.kickTarget() && sim.hands.meetsBoulder(sim.player.feet.y)) return yaw
  }
  throw new Error('No boulder that is high enough')
}
/** Somebody takes the thing into the hands, does something, and puts it down again. */
export const holding = (sim: Simulation, item: Item, act: () => void): void => {
  const wait = (seconds: number): void => { for (let t = 0; t < seconds; t += STEP) sim.step({ ...IDLE, yaw: YAW }, -1) }
  // Close enough for an arm, also if it rolls on a little.
  layAhead(sim, item, 0.55)
  // A thin stick lies so deep among bumps that the eyes meet the ground beside it.
  const lies = item.body.translation()
  item.body.setTranslation({ ...lies, y: lies.y + 0.12 }, true)
  const eye = sim.player.eye()
  const { x, y, z } = item.body.collider(0).projectPoint(item.body.worldCom(), true)!.point
  sim.step({ ...IDLE, yaw: Math.atan2(eye.x - x, eye.z - z) }, Math.atan2(y - eye.y, Math.hypot(x - eye.x, z - eye.z)))
  sim.gear.use()
  wait(1.6)
  if (sim.hands.item !== item) throw new Error('It is not in the hand')
  try { act() } finally {
    sim.gear.putDown()
    wait(1.2)
  }
}

/** How far the stone went ahead, metres. */
export const wayOf = (moments: readonly Pushed[]): number => dot(sub(moments.at(-1)!.stone, moments[0]!.stone), aheadOf(YAW))
/** What the player was told meanwhile. */
export const noticesOf = (moments: readonly Pushed[]): readonly string[] => ofType(moments.flatMap(({ events }) => events), 'notice').map(({ notice }) => notice)
