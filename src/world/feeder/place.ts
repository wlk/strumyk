import type { Frame, Spot } from '../site'

/**
 * Where a feeder for deer stands on the land above the left bank, between the dry gully and the hollow way, and the hide from which people watch
 * it: plain x and z, metres. Both were looked for in the finished forest: level ground on which nothing stands or lies, a free view from one
 * to the other between the bushes, and room for deer all around the tray. Trees and stones do not make room for them, or every saved walk would end.
 */
const [FEEDER_AT, HIDE_AT]: readonly [Spot, Spot] = [[-14, -36], [1.1, -28.9]]

/** The frame of something at `here` whose b axis points `there`. */
const lookingAt = ([x, z]: Spot, [tx, tz]: Spot): Frame => ({ x, z, yaw: Math.atan2(x - tx, tz - z) })

/** Whoever sits in it looks along b. Seen that way a runs to the left. */
export const HIDE: Frame = lookingAt(HIDE_AT, FEEDER_AT)
/** The feeder does not turn its long side straight to the hide: one also sees the gable, and animals at the tray more from the side. Radians. */
const TURNED = 0.75
/** a runs along the ridge of the roof, b across. */
export const FEEDER: Frame = { x: FEEDER_AT[0], z: FEEDER_AT[1], yaw: HIDE.yaw + TURNED }

/**
 * The tray: half of its length and width, how high its floor lies, and the upper edge of its rim, metres above the ground in the middle. Low enough
 * for fawns, and the rim is higher than a step, or people would walk onto the hay.
 */
export const TRAY = { halfA: 0.8, halfB: 0.37, floor: 0.36, rim: 0.5 } as const
