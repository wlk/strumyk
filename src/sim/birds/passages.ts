import { HABITS, paceOf, type Manner, type SkyBird } from '../../config/skyBirds'
import { lerp, total, vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import { WORLD, zAt } from '../../world/stream'
import { aside, type Place } from '../fauna/walking'
import type { Airspace } from './airspace'
import { circle } from './circling'
import { threadThrough } from './threading'
import { Track, type Way } from './track'

/** Whoever looks at the sky, and how they move. */
export interface SkyWatcher extends Place {
  /** Height of the eyes. */
  readonly y: number
  /** 0 looks toward -z, as everywhere. */
  readonly yaw: number
  /** Metres per second. */
  readonly speedX: number
  readonly speedZ: number
  /** How far one can see through the haze, metres. */
  readonly range: number
  /** A camera on its flight and not a walker: more goes on around it, and it does not look up. */
  readonly isCamera: boolean
}
export interface Scene { readonly air: Airspace; readonly random: Random; readonly watcher: SkyWatcher }

type Span = readonly [least: number, most: number]

/** Beyond this nobody sees a bird come or go, metres: over the crowns, and between the trunks, which hide it. */
const UNSEEN = { above: 150, below: 100 } as const
/** The land ends further out, and with it all that hides somebody who turns up, metres. */
const EDGE = { x: 14, z: 132 } as const
/** How far from the middle of the view they pass, radians, and across it rather than along it. */
const VIEW = { beside: 0.42, across: [0.95, 2.2] } as const
/** Distance and height above the crowns where they pass, metres. Whoever flies further up is also further away. */
interface Heights { readonly distance: Span; readonly above: Span; readonly corner: number }
const OVER: Heights = { distance: [36, 62], above: [2.5, 8], corner: 21 }
const JOURNEY: Heights = { distance: [66, 100], above: [14, 26], corner: 30 }
/** A walker looks up no higher than this, and a camera less: as tangents. */
const LOOKS_UP = { walker: 0.6, camera: 0.44 } as const
/** Between the trunks, below the thick of the crowns: how far away, and how high above the ground, metres. */
const THROUGH = { distance: [17, 34], lift: [6.5, 11], corner: 4, wave: 1.2 } as const
/** Along the stream: metres to its side, above the ground, and from corner to corner. */
const ALONG = { sides: [-2.5, 2.5], lift: { walker: [7, 10.5], camera: [6, 9.5] }, corner: 4 } as const
/** From further away nobody can tell whether a bird passes in front of a trunk or through it, metres. */
const NOTICED = 50
/** The stream winds, birds do not: they follow its mean over so many metres to both sides. */
const EVENED = 13
/** Birds that catch up with the camera set out so far behind it, metres, and how often they come toward it instead. */
const CAMERA = { behind: 24, oncoming: 0.2 } as const

const isInside = ({ x, z }: Place): boolean => x > WORLD.farMinX + EDGE.x && x < WORLD.farMaxX - EDGE.x && Math.abs(z) < EDGE.z
/** The direction of a look, as an angle from +x to +z. */
const sightOf = ({ yaw }: SkyWatcher): number => Math.atan2(-Math.cos(yaw), -Math.sin(yaw))
/** Where somebody is who goes on like this. A walker soon does something else, a camera does not. */
const later = ({ x, z, speedX, speedZ, isCamera }: SkyWatcher, seconds: number): Place => {
  const time = isCamera ? seconds : Math.min(3, seconds)
  const at = x + speedX * time
  return { x: at, z: isCamera ? zAt(at, 0) : z + speedZ * time }
}

/** No lower than any of these heights within `reach` places, and without steps between them. */
const above = (heights: readonly number[], clearance: number, reach = 2): readonly number[] => {
  const most = heights.map((_, n) => Math.max(...heights.slice(Math.max(0, n - reach), n + reach + 1)) + clearance)
  return most.map((height, n) => {
    const around = most.slice(Math.max(0, n - reach + 1), n + reach)
    return (height + total(around)) / (around.length + 1)
  })
}

/** Where a flock that is so fast crosses the view: the way it comes from, and the place in the picture. */
const crossing = ({ random, watcher }: Scene, speed: number, reach: number): { readonly there: Place; readonly angle: number; readonly way: number } => {
  const there = later(watcher, reach / speed)
  const [angle, side] = [sightOf(watcher) + between(random, -VIEW.beside, VIEW.beside), random() < 0.5 ? 1 : -1]
  return { there, angle, way: angle + side * between(random, ...VIEW.across) }
}

/** A line through one place, a little bent, as far as the land reaches. */
const lineThrough = (random: Random, focus: Place, way: number, reach: number, corner: number, wave: number): readonly Place[] => {
  const [bow, phase] = [between(random, -0.16, 0.16), random() * 6.28]
  const count = Math.ceil((2 * reach) / corner)
  return Array.from({ length: count + 1 }, (_, n): Place => {
    const along = (n / count - 0.5) * 2 * reach
    return aside(aside(focus, way, along), way + Math.PI / 2, bow * ((along * along) / reach) + wave * Math.sin((along / 21) * 1.1 + phase))
  }).filter(isInside)
}

/** Above the crowns nothing is in the way. */
const free = (track: Track | null): Way | null => track && { track, beside: Infinity }

/** Over the crowns, across the view. */
const passOver = (scene: Scene, speed: number, { distance: [near, far], above: [low, high], corner }: Heights): Way | null => {
  const { air, random, watcher } = scene
  const { there, angle, way } = crossing(scene, speed, UNSEEN.above)
  const steep = watcher.isCamera ? LOOKS_UP.camera : LOOKS_UP.walker
  /** The crowns around a place on their way: what they have to be above there. */
  const crowns = (middle: Place): number => Math.max(...[-2, -1, 0, 1, 2].map((n) => {
    const { x, z } = aside(middle, way, n * corner)
    return air.roofAt(x, z)
  }))
  let distance = between(random, near, far)
  // Tall trees lift them out of the view: then they pass further away.
  for (let n = 0; n < 4 && crowns(aside(there, angle, distance)) + low - watcher.y > distance * steep; n++) distance *= 1.2
  const places = lineThrough(random, aside(there, angle, distance), way, UNSEEN.above, corner, 2.5)
  if (places.length < 5) return null
  const heights = above(places.map(({ x, z }) => air.roofAt(x, z)), between(random, low, high))
  return free(new Track(places.map(({ x, z }, n) => vec3(x, heights[n]!, z))))
}

/** Through the forest, across the view: under the thick of the crowns, and around the trunks. */
const passThrough = (scene: Scene, bird: SkyBird): Way | null => {
  const { air, random } = scene
  const { there, angle, way } = crossing(scene, paceOf(bird, 'through'), UNSEEN.below)
  const places = lineThrough(random, aside(there, angle, between(random, ...THROUGH.distance)), way, UNSEEN.below, THROUGH.corner, THROUGH.wave)
  if (places.length < 10) return null
  const heights = above(places.map(({ x, z }) => air.levelAt(x, z)), between(random, ...THROUGH.lift), 4)
  return threadThrough(air, places.map(({ x, z }, n) => vec3(x, heights[n]!, z)), way + Math.PI / 2, HABITS[bird].span / 2, { ...there, until: NOTICED })
}

const meanZ = (x: number): number => {
  let sum = 0
  for (let n = -3; n <= 3; n++) sum += zAt(x + (n / 3) * EVENED, 0)
  return sum / 7
}

/** Along the stream, under the open sky between the crowns. */
const passAlong = ({ air, random, watcher }: Scene, bird: SkyBird): Way | null => {
  const { speedX, isCamera } = watcher
  const isOvertaking = isCamera && random() >= CAMERA.oncoming
  const heads = isCamera ? (Math.sign(speedX) || 1) * (isOvertaking ? 1 : -1) : random() < 0.5 ? 1 : -1
  const there = later(watcher, UNSEEN.above / paceOf(bird, 'along'))
  const [from, to] = [watcher.x - heads * (isOvertaking ? CAMERA.behind : UNSEEN.above), there.x + heads * UNSEEN.above]
  const count = Math.ceil(Math.abs(to - from) / ALONG.corner)
  const xs = Array.from({ length: count + 1 }, (_, n) => lerp(from, to, n / count)).filter((x) => isInside({ x, z: 0 }))
  if (xs.length < 6) return null
  const [low, high] = ALONG.lift[isCamera ? 'camera' : 'walker']
  const [levels, side, phase] = [above(xs.map((x) => air.levelAt(x, meanZ(x))), between(random, low, high)), between(random, ...ALONG.sides), random() * 6.28]
  return threadThrough(air, xs.map((x, n) => vec3(x, levels[n]!, meanZ(x) + side + 0.5 * Math.sin(n * 0.5 + phase))), Math.PI / 2, HABITS[bird].span / 2, { ...there, until: NOTICED })
}

const WAYS: Readonly<Record<Manner, (scene: Scene, bird: SkyBird) => Way | null>> = {
  over: (scene, bird) => passOver(scene, paceOf(bird, 'over'), OVER), journey: (scene, bird) => passOver(scene, paceOf(bird, 'journey'), JOURNEY), through: passThrough, along: passAlong,
  circles: ({ air, random, watcher }, bird) => free(circle(air, random, watcher, bird)),
}

/** A way that somebody at this place will see, from out of sight to out of sight. Null where there is none. */
export const planWay = (scene: Scene, bird: SkyBird, manner: Manner): Way | null => WAYS[manner](scene, bird)

/** How much of its usual width a flock has: between trunks they fly one behind the other. */
const WIDTHS: Readonly<Record<Manner, number>> = { over: 1, through: 0.12, along: 0.2, circles: 1, journey: 1 }
export const widthOf = (manner: Manner): number => WIDTHS[manner]
