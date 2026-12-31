import { smoothstep, turnBetween } from '../../core/math'
import { fbm2, noise2 } from '../../core/noise'
import { distanceToLine, type Spot } from '../site'

/**
 * The mountain on the right bank, between the ravine and the floodplain. Its foot reaches the slope behind the stream,
 * so what somebody kicks off its top rolls down into the water.
 */
export const MOUNTAIN = {
  x: 38, z: 58,
  /** Above the land around it, metres, and how far its foot reaches from the middle. */
  height: 17.5, foot: 51,
  /** The top is nearly level so far from the middle. */
  top: 6.4,
} as const

/** How far a place is from the middle of the top, metres. */
export const fromTop = (x: number, z: number): number => Math.hypot(x - MOUNTAIN.x, z - MOUNTAIN.z)

/** Ridges and hollows run down the slopes: so much further out or in lies the same height there, as a share. */
const RIDGES = { size: 1.9, share: 0.13 } as const
/** A step halfway up where one can catch one's breath: on this side, at this share of the way down, so high, metres. */
const SHOULDER = { turn: -2.75, wide: 0.7, at: 0.5, long: 0.13, height: 2.1 } as const

/**
 * Height above the foot as a share, for a share of the way from the edge of the top down to the foot: one even slope, which bends into the
 * top over the first and into the land over the last stretch. With a bell-shaped mountain the middle was too steep to climb.
 */
const BENDS = { top: 0.12, foot: 0.3 } as const
const flank = (t: number): number => {
  const slope = 1 / (1 - (BENDS.top + BENDS.foot) / 2)
  if (t <= 0) return 1
  if (t >= 1) return 0
  if (t < BENDS.top) return 1 - (slope * t * t) / (2 * BENDS.top)
  if (t > 1 - BENDS.foot) return (slope * (1 - t) ** 2) / (2 * BENDS.foot)
  return 1 - slope * (t - BENDS.top / 2)
}

/** The way that everything takes which rolls off the top toward the stream: a gully without trees. */
export const CHUTE: readonly Spot[] = [[37.4, 52.4], [38.2, 44], [40.4, 34], [40, 24], [41.4, 14], [41.6, 8]]
/** It begins below the brow, or nobody would get over both of them: `from` and `full` are metres from the edge of the top. */
const CUT = { deep: 0.95, half: 3.4, from: 1.8, full: 6 } as const

/**
 * Toward the stream the top ends in a steep brow: what comes over it goes on by itself. `deep`: so much lower is the slope below it,
 * which fades out further down; distances from the middle of the top in metres; `turn` and `wide`: its direction and how far to both sides, radians.
 */
export const BROW = { deep: 1.15, from: 6, to: 8.2, fades: [13, 34], turn: -Math.PI / 2 + 0.12, wide: [1, 1.3] } as const
const browAt = (away: number, turn: number): number =>
  BROW.deep * smoothstep(BROW.from, BROW.to, away) * (1 - smoothstep(...BROW.fades, away)) * (1 - smoothstep(...BROW.wide, Math.abs(turnBetween(turn, BROW.turn))))

/**
 * From the stream nobody would see the mountain for all the trees at its foot. So the forest stands back there: a glade, its middle and how far it
 * reaches along the valley and across, metres. `winding`: by so much of that its edge goes in and out, over `long` metres.
 */
const GLADE = { x: 55.5, z: 15.5, reach: [14.5, 10], winding: 0.26, long: 7 } as const
/** Whether a tree of this size would stand in the glade. Bushes may: they hide nothing. */
export const isInGlade = (x: number, z: number, size: number): boolean =>
  Math.hypot((x - GLADE.x) / (GLADE.reach[0] + size), (z - GLADE.z) / (GLADE.reach[1] + size)) < 1 + GLADE.winding * noise2(x / GLADE.long, z / GLADE.long)

/** How far a place is from the middle of the gully, metres. */
export const fromChute = (x: number, z: number): number => (Math.abs(x - 40) > 20 ? Infinity : distanceToLine(CHUTE, x, z))

/** 1 on the mountain and close around it, 0 further away: it stands alone, without other hills beside it. */
export const nearMountain = (x: number, z: number): number => 1 - smoothstep(MOUNTAIN.foot * 0.9, MOUNTAIN.foot * 1.5, fromTop(x, z))

/** How much the mountain lifts the land, metres. */
export const mountainHeight = (x: number, z: number): number => {
  const away = fromTop(x, z)
  if (away > MOUNTAIN.foot * (1 + RIDGES.share)) return 0
  const turn = Math.atan2(z - MOUNTAIN.z, x - MOUNTAIN.x)
  const ridge = 1 + RIDGES.share * fbm2(Math.cos(turn) * RIDGES.size + 7, Math.sin(turn) * RIDGES.size - 3, 2) * smoothstep(MOUNTAIN.top, MOUNTAIN.foot * 0.5, away) * 1.6
  const t = (away / ridge - MOUNTAIN.top) / (MOUNTAIN.foot - MOUNTAIN.top)
  const side = 1 - smoothstep(SHOULDER.wide * 0.5, SHOULDER.wide, Math.abs(turnBetween(turn, SHOULDER.turn)))
  const shoulder = side * SHOULDER.height * Math.exp(-(((t - SHOULDER.at) / SHOULDER.long) ** 2))
  const chute = fromChute(x, z)
  const cut = chute < CUT.half ? CUT.deep * (1 - (chute / CUT.half) ** 2) ** 1.5 * smoothstep(MOUNTAIN.top + CUT.from, MOUNTAIN.top + CUT.full, away) : 0
  return MOUNTAIN.height * flank(t) + shoulder - cut - browAt(away, turn)
}

/**
 * On the slope of a valley the top would lean toward the stream, and whatever lies on it would roll away by itself. So it is level: a low
 * dome in the middle, and around it a flat ring that rises a little toward the edge. A log does not get over more than that. Heights and
 * distances in metres.
 */
const LEVEL = { dome: 0.3, ring: 3.8, lip: 0.03, lipAt: 6.1, lipWide: 0.9, bumps: 0.012, from: 5.9, to: 8.4 } as const
/** How much of the ground at a place belongs to the level top: 1 in the middle, 0 on the slopes. */
export const topShare = (x: number, z: number): number => 1 - smoothstep(LEVEL.from, LEVEL.to, fromTop(x, z))
/** The shape of the top above the height of its ring. */
export const topShape = (x: number, z: number): number => {
  const away = fromTop(x, z)
  return LEVEL.dome * (1 - smoothstep(0, LEVEL.ring, away)) + LEVEL.lip * Math.exp(-(((away - LEVEL.lipAt) / LEVEL.lipWide) ** 2)) + noise2(x * 0.7, z * 0.7) * LEVEL.bumps
}
