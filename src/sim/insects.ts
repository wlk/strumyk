import type { InsectKind } from '../config/fauna'
import { clamp } from '../core/math'
import { between, createRandom, pick, type Random } from '../core/random'
import { limitToRange } from '../world/land/range'
import { distanceToWalls, TOWER } from '../world/site'
import { halfWidth, streamDistance, zAt } from '../world/stream'

/** Insects that are drawn one by one. Midges are only a cloud. */
export type Flier = Exclude<InsectKind, 'midge'>
export const FLIERS = ['brimstone', 'orangeTip', 'peacock', 'admiral', 'demoiselle', 'bumblebee'] as const satisfies readonly Flier[]

export interface InsectPose {
  readonly kind: Flier
  /** Different for each: the wings do not beat in step. */
  readonly seed: number
  x: number; y: number; z: number
  /** Radians, from +x to +z. */
  heading: number
  /** 0 not there, 1 fully there: they come and go without a jump. */
  size: number
  /** 1 while it sits, with a soft change in between. */
  sitting: number
  targetX: number; targetY: number; targetZ: number
  rest: number
}

interface Habit {
  /** Metres per second, and metres above the ground or the water. */
  readonly speed: number
  readonly height: readonly [number, number]
  /** How much it dances up and down, metres per second. */
  readonly dance: number
  /** Share of the ways that end with a rest, and how long that is, seconds. */
  readonly rests: number
  readonly seconds: readonly [number, number]
  /** Height of the leaf or flower it sits on. */
  readonly seat: readonly [number, number]
  /** Stays over the edge of the stream. */
  readonly overWater?: boolean
}
const BUTTERFLY: Habit = { speed: 1.5, height: [0.35, 1.7], dance: 0.75, rests: 0.4, seconds: [2.5, 9], seat: [0.1, 0.24] }
const HABITS: Readonly<Record<Flier, Habit>> = {
  brimstone: { ...BUTTERFLY, speed: 2, height: [0.5, 1.9], rests: 0.2 },
  orangeTip: { ...BUTTERFLY, speed: 1.6 },
  peacock: { ...BUTTERFLY, rests: 0.6, seconds: [4, 14] },
  admiral: { ...BUTTERFLY, speed: 2.1, rests: 0.5 },
  demoiselle: { speed: 1.2, height: [0.15, 0.7], dance: 0.3, rests: 0.6, seconds: [3, 12], seat: [0.18, 0.4], overWater: true },
  bumblebee: { speed: 1.9, height: [0.12, 0.6], dance: 0.12, rests: 0.7, seconds: [1.5, 5], seat: [0.08, 0.2] },
}

/** Metres around the player: where they appear, how far one way leads, and where they are given up. */
const APPEAR = [4, 11] as const
const HOP = [0.8, 4.5] as const
const REACH = 14
const ARRIVED = 0.12
/** How fast they turn, change speed and come or go, per second. */
const TURN = 5
const FADE = 1.2
/** The height of the ground is looked up only at every so many pictures. */
const LOOK_DOWN = 6
const LEAST_HEIGHT = 0.06
/** They turn around this close to the tower, metres. */
const WALL = 0.2
/** How far away the next target is then, in parts of the distance to its middle. */
const AWAY = 0.6

type Level = (x: number, z: number) => number

/** Butterflies, damselflies and bumblebees around the player. The poses are changed in place: this is a buffer. */
export class Insects {
  readonly poses: readonly InsectPose[]
  private time = 0
  private frame = 0

  /** `most` of every kind can be there at the same time; `levelAt` is the ground, or the water where there is some. */
  constructor(most: Readonly<Record<Flier, number>>, private readonly levelAt: Level, private readonly random: Random) {
    this.poses = FLIERS.flatMap((kind) => Array.from({ length: most[kind] }, (): InsectPose => ({
      kind, seed: random(), x: Infinity, y: 0, z: 0, heading: random() * 6.28, size: 0, sitting: 0, targetX: 0, targetY: 0, targetZ: 0, rest: 0,
    })))
  }

  update(dt: number, centre: { readonly x: number; readonly z: number }, wanted: Readonly<Record<Flier, number>>): void {
    this.time += dt
    this.frame++
    const left = { ...wanted }
    this.poses.forEach((pose, n) => {
      const isWanted = left[pose.kind]-- > 0
      const isLost = Math.hypot(pose.x - centre.x, pose.z - centre.z) > REACH
      if (isLost) {
        pose.size = 0
        if (isWanted) this.appear(pose, centre)
        return
      }
      pose.size = clamp(pose.size + (isWanted ? dt : -dt) * FADE, 0, 1)
      if (pose.size > 0) this.fly(pose, dt, (this.frame + n) % LOOK_DOWN === 0)
      else if (!isWanted) pose.x = Infinity
    })
  }

  private appear(pose: InsectPose, centre: { readonly x: number; readonly z: number }): void {
    if (HABITS[pose.kind].overWater && Math.abs(streamDistance(centre.x, centre.z)) > REACH) return
    const angle = this.random() * 6.28
    const away = between(this.random, ...APPEAR)
    this.aim(pose, centre.x + Math.cos(angle) * away, centre.z + Math.sin(angle) * away)
    // Not in the tower: the next picture tries again.
    if (distanceToWalls(pose.targetX, pose.targetZ) < WALL) return
    pose.x = pose.targetX
    pose.y = pose.targetY
    pose.z = pose.targetZ
    pose.rest = 0
  }

  /** The next flower, where the player can go as well, or the next place over the water. */
  private aim(pose: InsectPose, x: number, z: number): void {
    const { overWater, height } = HABITS[pose.kind]
    const inside = limitToRange(x, z)
    pose.targetX = inside.x
    pose.targetZ = overWater ? zAt(inside.x, (z > zAt(inside.x, 0) ? 1 : -1) * halfWidth(inside.x) * between(this.random, 0.2, 1.2)) : inside.z
    pose.targetY = this.levelAt(pose.targetX, pose.targetZ) + between(this.random, ...height)
  }

  private fly(pose: InsectPose, dt: number, looksDown: boolean): void {
    const { speed, dance, rests, seconds, seat } = HABITS[pose.kind]
    if (pose.rest > 0) {
      pose.rest -= dt
      pose.sitting = Math.min(1, pose.sitting + dt * 4)
      if (pose.rest <= 0) this.goOn(pose)
      return
    }
    pose.sitting = Math.max(0, pose.sitting - dt * 5)
    const [dx, dy, dz] = [pose.targetX - pose.x, pose.targetY - pose.y, pose.targetZ - pose.z]
    const distance = Math.hypot(dx, dy, dz)
    if (distance < ARRIVED) {
      if (pose.targetY - this.levelAt(pose.x, pose.z) <= seat[1] + 0.01) pose.rest = between(this.random, ...seconds)
      else if (this.random() < rests) pose.targetY = this.levelAt(pose.x, pose.z) + between(this.random, ...seat)
      else this.goOn(pose)
      return
    }
    // Never straight: it staggers through the air, less so shortly before it lands.
    const t = this.time * (0.8 + pose.seed * 0.5) + pose.seed * 60
    const stagger = Math.min(1, distance)
    const wanted = Math.atan2(dz, dx) + (Math.sin(t * 3.1) + Math.sin(t * 5.3)) * 0.55 * stagger
    pose.heading += Math.atan2(Math.sin(wanted - pose.heading), Math.cos(wanted - pose.heading)) * Math.min(1, TURN * dt)
    const pace = Math.min(speed, distance * 2.5 + 0.1)
    const flat = Math.min(1, Math.hypot(dx, dz) / distance + 0.15)
    const [x, z] = [pose.x + Math.cos(pose.heading) * pace * flat * dt, pose.z + Math.sin(pose.heading) * pace * flat * dt]
    if (distanceToWalls(x, z) < WALL) this.aim(pose, pose.x + (pose.x - TOWER.x) * AWAY, pose.z + (pose.z - TOWER.z) * AWAY)
    else [pose.x, pose.z] = [x, z]
    pose.y += ((dy / distance) * pace + (Math.sin(t * 7.7) + Math.sin(t * 11.9)) * 0.5 * dance * stagger) * dt
    if (looksDown) pose.y = Math.max(pose.y, this.levelAt(pose.x, pose.z) + LEAST_HEIGHT)
  }

  private goOn(pose: InsectPose): void {
    const [angle, away] = [this.random() * 6.28, between(this.random, ...HOP)]
    this.aim(pose, pose.x + Math.cos(angle) * away, pose.z + Math.sin(angle) * away)
  }
}

/** Clouds of midges dance at the same places every time, one in each stretch of this length, metres. */
const STRETCH = 13
export const SWARMS = 4
export interface Swarm { readonly x: number; readonly y: number; readonly z: number }

/** The clouds closest to a place along the stream. */
export const swarmsNear = (x: number, levelAt: Level): readonly Swarm[] => {
  const first = Math.round(x / STRETCH - SWARMS / 2)
  return Array.from({ length: SWARMS }, (_, n) => {
    const random = createRandom((first + n + 500) * 6151)
    const at = (first + n + between(random, 0.1, 0.9)) * STRETCH
    const z = zAt(at, pick(random, [-1, 1]) * (halfWidth(at) + between(random, -0.6, 3)))
    return { x: at, z, y: levelAt(at, z) + between(random, 1.5, 2.2) }
  })
}
