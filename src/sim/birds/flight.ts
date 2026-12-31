import { HABITS, type SkyBird } from '../../config/skyBirds'
import { clamp, smoothstep } from '../../core/math'
import type { Member } from './flocks'
import { trackPoint, type Track } from './track'

/** Birds on their way. Where each of them is follows from the time alone: nothing moves from step to step. */
export interface Passage {
  readonly id: number
  readonly bird: SkyBird
  readonly track: Track
  readonly members: readonly Member[]
  /** Metres per second. */
  readonly speed: number
  /** When the first one set out, by the clock of the sky, seconds. */
  readonly began: number
  /** When they were no longer at home here, or null. They are gone a moment later. */
  readonly ended: number | null
}

/** One bird in the air. Written in place: this is asked for every bird in every picture. */
export interface BirdSpot {
  x: number
  y: number
  z: number
  /** Like the eyes of a walker: yaw 0 looks toward -z. Radians. */
  yaw: number
  pitch: number
  /** More than zero: the left wing is down. */
  roll: number
  /** 0 = not there, 1 = as large as birds of its kind are. */
  size: number
  /** Where the wings are in their beat, radians, and how strongly they beat, 0..1. */
  beat: number
  flap: number
}
export const birdSpot = (): BirdSpot => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, size: 0, beat: 0, flap: 0 })

/** Somebody whom no bird flies into the face, and the room that they keep, metres. */
export interface Face { readonly x: number; readonly y: number; readonly z: number; readonly room: number }

/** They come and go where nobody can tell a bird from a twig: over so many metres of their way they grow and shrink. */
const FADE = 16
/** Birds that stay fade in and out over so many seconds, when the season changes. */
const APPEAR = 1.5
/** No bird keeps its place exactly: how slowly it drifts to the sides, and up and down, radians per second. */
const DRIFTS = [0.55, 0.9] as const
/** A bird leans into a turn as far as its speed asks for, but not further than this, radians. */
const LEANS = 1.05
const GRAVITY = 9.81
/** Small birds on their way sink while their wings rest and rise when they beat: height, metres, for bouts shorter than so many seconds. */
const BOUNCE = { height: 0.28, until: 2 } as const
/** Whoever climbs this steeply beats all the time. */
const CLIMBS = [0.06, 0.16] as const
/** It takes a bird so long to go from beating to gliding, seconds. */
const SETTLES = 0.22
const TURN = 2 * Math.PI

const point = trackPoint()

/** How strongly the wings beat at a place of the bout, 0..1. */
const flapAt = (bout: number, glides: number, seconds: number): number => {
  if (glides === 0) return 1
  const soft = Math.min(0.12, SETTLES / seconds)
  return smoothstep(0, soft, bout) * (1 - smoothstep(1 - glides, 1 - glides + soft, bout))
}

/** A bird gives way so many times the room beside a face ahead of it: early enough that it does not dart aside. */
const EARLY = 1.8

/** Moves a bird to the side of its way where that leads through somebody's face, `point` being the way there. */
const giveWay = (out: BirdSpot, { x, y, z, room }: Face): void => {
  const [ox, oy, oz] = [out.x - x, out.y - y, out.z - z]
  const along = ox * point.dx + oy * point.dy + oz * point.dz
  const [px, py, pz] = [ox - along * point.dx, oy - along * point.dy, oz - along * point.dz]
  const beside = Math.hypot(px, py, pz)
  if (beside >= room) return
  const push = (room - beside) * Math.exp(-((along / (room * EARLY)) ** 2))
  // Straight at the face: over it.
  const isStraight = beside < 0.02
  out.x += isStraight ? 0 : (px / beside) * push
  out.y += isStraight ? push : (py / beside) * push
  out.z += isStraight ? 0 : (pz / beside) * push
}

/** Where a bird is at this time. False while it is not there yet, or no longer. */
export const birdAt = ({ bird, track, speed, began, ended }: Passage, { behind, aside, above, drifts, size, seed }: Member, time: number, face: Face | null, out: BirdSpot): boolean => {
  const { beats, glides, bout } = HABITS[bird]
  const passed = time - began
  const metres = passed * speed - behind
  if (!track.isRound && (metres < 0 || metres > track.length)) return false
  track.at(metres, point)
  const level = Math.max(1e-6, Math.hypot(point.dx, point.dz))
  const [ahead, right] = [point.dx / level, -point.dz / level]
  const phase = seed * TURN
  const across = aside + drifts * Math.sin(passed * DRIFTS[0] + phase)
  const part = (((passed / bout) * (0.85 + 0.3 * seed) + seed * 7.3) % 1 + 1) % 1
  const bounce = bout < BOUNCE.until && !track.isRound ? BOUNCE.height * Math.sin(part * TURN) : 0
  out.x = point.x + right * across
  out.y = point.y + above + drifts * 0.5 * Math.sin(passed * DRIFTS[1] + phase * 3) + bounce
  out.z = point.z + ahead * across
  out.yaw = Math.atan2(-point.dx, -point.dz)
  out.pitch = Math.asin(clamp(point.dy, -1, 1))
  out.roll = clamp(Math.atan((speed * speed * point.bend) / GRAVITY), -LEANS, LEANS)
  out.beat = passed * beats * TURN * (0.94 + 0.12 * seed) + phase
  out.flap = Math.max(flapAt(part, glides, bout), smoothstep(...CLIMBS, point.dy))
  const there = track.isRound ? smoothstep(0, APPEAR, passed) : smoothstep(0, FADE, metres) * smoothstep(0, FADE, track.length - metres)
  out.size = size * there * (ended === null ? 1 : 1 - smoothstep(0, APPEAR, time - ended))
  if (face) giveWay(out, face)
  return out.size > 0
}

/** Whether nobody of them is there any more. */
export const isOver = ({ track, members, speed, began, ended }: Passage, time: number): boolean => {
  if (ended !== null && time > ended + APPEAR) return true
  return !track.isRound && (time - began) * speed > track.length + Math.max(...members.map(({ behind }) => behind))
}
