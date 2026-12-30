import type { Settings } from '../src/config/settings'
import { clamp, turnBetween, vec3, type Vec3 } from '../src/core/math'
import type { GameEvent, Simulation } from '../src/game/simulation'
import { Sitting } from '../src/game/systems/sitting'
import { FILTER, STEP, type Owner } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { findSeat } from '../src/player/seats'
import type { Seat } from '../src/player/sitting'
import { zAt } from '../src/world/stream'
import { startSession } from './session'

/** A place in the real forest from where somebody who looks that way sees a seat. */
export interface SeatSpot { readonly at: Vec3; readonly yaw: number; readonly seat: Seat; readonly on: Owner }
/** Seats are looked for on a grid around a place, metres and radians. */
const GRID = { reach: 8, step: 0.8, turn: Math.PI / 3 } as const
/** How fast somebody turns to look away from the seat, radians per second. */
const TURN = 3.5

interface Search { readonly suits?: (spot: SeatSpot) => boolean; readonly most?: number; /** Metres from one place of the grid to the next. */ readonly step?: number }

/** Leaves the player wherever it looked last. */
export const seatsAround = (sim: Simulation, x0: number, { suits = () => true, most = Infinity, step = GRID.step }: Search = {}): readonly SeatSpot[] => {
  const spots: SeatSpot[] = []
  sim.teleport(x0, zAt(x0, 2))
  for (let x = x0 - GRID.reach; x <= x0 + GRID.reach; x += step) for (let distance = -GRID.reach; distance <= GRID.reach; distance += step) {
    sim.player.teleport(x, zAt(x, distance))
    const at = sim.player.feet
    for (let yaw = 0; yaw < 2 * Math.PI - 0.01; yaw += GRID.turn) {
      const seat = findSeat(sim.physics, at, yaw, sim.footwork.carrying)
      const on = seat && sim.physics.castRay({ ...seat.top, y: seat.top.y + 0.05 }, { x: 0, y: -1, z: 0 }, 0.2, FILTER.boots)
      if (!seat || !on || !suits({ at, yaw, seat, on: on.owner })) continue
      spots.push({ at, yaw, seat, on: on.owner })
      if (spots.length >= most) return spots
      break
    }
  }
  return spots
}

/** The whole game with a player who stands in front of seats and sits down there. */
export const seatSession = async (settings: Partial<Settings> = {}) => {
  const session = await startSession(settings)
  const { sim } = session
  const sitting = sim.get(Sitting)
  const look = { yaw: 0, pitch: -0.2 }
  /** Time passes. While they sit down the view turns with the body, as the game does it. */
  const go = (seconds: number, intent: Partial<MoveIntent> = {}, seen?: () => void): readonly GameEvent[] => {
    const events: GameEvent[] = []
    for (let t = 0; t < seconds - 1e-9; t += STEP) {
      if (sitting.seat) look.yaw += clamp(turnBetween(look.yaw, sitting.seat.yaw), -TURN * STEP, TURN * STEP)
      events.push(...session.run(STEP / 2, { yaw: look.yaw, ...intent }, look.pitch))
      seen?.()
    }
    return events
  }
  const standBefore = ({ at, yaw }: SeatSpot, seconds = 1): void => {
    sim.player.teleport(at.x, at.z)
    look.yaw = yaw
    go(seconds)
  }
  /** Stands on whatever is highest there, up to `up` metres above the ground, and looks around. The poles of a deck have gaps. */
  const standOn = (x: number, z: number, yaw: number, pitch: number, up = 2.6): Vec3 => {
    sim.teleport(x, z)
    const from = sim.ground.heightAt(x, z) + up
    const heights = [-0.03, 0, 0.03].map((by) => sim.physics.castRay({ x: x + by, y: from, z: z + by }, { x: 0, y: -1, z: 0 }, up + 1, FILTER.boots)!.point.y)
    sim.player.resume(vec3(x, Math.max(...heights), z), false)
    look.yaw = yaw
    look.pitch = pitch
    go(0.8)
    return sim.player.feet
  }
  /** Sits down and comes to rest. */
  const sit = (spot: SeatSpot, seconds = 2.5): Seat => {
    standBefore(spot)
    sitting.switch()
    go(seconds)
    const { seat } = sitting
    if (!seat) throw new Error('Nobody sits here')
    return seat
  }
  return { ...session, sitting, look, go, standBefore, standOn, sit }
}
export type SeatSession = Awaited<ReturnType<typeof seatSession>>
