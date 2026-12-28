import { describe, expect, it } from 'vitest'
import { length, sub, vec3, type Vec3 } from '../src/core/math'
import { planFlight, type FlightPose } from '../src/game/flyover/flight'
import { BOULDER_SIZE } from '../src/world/aside'
import { createLayout } from '../src/world/layout'
import { distanceToWalls } from '../src/world/site'
import { SOURCE_X, WORLD } from '../src/world/stream'
import { JETTY } from '../src/world/structures'
import { terrainHeight } from '../src/world/terrain'
import { sightPlace, TOUR, type TourSight, type TourStop } from '../src/world/tour'
import { trunkPieces } from '../src/world/treeShapes'
import { TreeIndex } from '../src/world/woods'

const layout = createLayout()
const flight = planFlight(layout)
const trees = new TreeIndex(layout.trees)
/** Trees and logs are looked up by stretches of this length, metres. */
const STRETCH = 8
const SIGHTS = TOUR.filter((stop): stop is TourStop & { readonly sight: TourSight } => stop.sight !== null)

const moments = (every: number): readonly number[] => Array.from({ length: Math.floor(flight.seconds / every) + 1 }, (_, n) => n * every)
const placeOf = ({ x, y, z }: FlightPose): Vec3 => vec3(x, y, z)
const lookOf = ({ yaw, pitch }: FlightPose): Vec3 => vec3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))

/** Metres from a point to the straight piece between two others. */
const toPiece = (p: Vec3, a: Vec3, b: Vec3): number => {
  const [way, from] = [sub(b, a), sub(p, a)]
  const t = Math.min(1, Math.max(0, (from.x * way.x + from.y * way.y + from.z * way.z) / Math.max(1e-9, way.x ** 2 + way.y ** 2 + way.z ** 2)))
  return length(vec3(from.x - way.x * t, from.y - way.y * t, from.z - way.z * t))
}

describe('the flight over the forest', () => {
  it('leads from the lake up to the spring, always against the water', () => {
    const [first, last] = [flight.poseAt(0), flight.poseAt(flight.seconds)]
    expect(Math.abs(first.x - JETTY.x)).toBeLessThan(20)
    expect(last.x - SOURCE_X).toBeGreaterThan(3)
    expect(last.x - SOURCE_X).toBeLessThan(9)
    const places = moments(0.5).map((t) => flight.poseAt(t).x)
    places.slice(1).forEach((x, n) => expect(x, `after ${n * 0.5} s`).toBeLessThan(places[n]!))
    for (const x of places) expect(x > WORLD.playMinX && x < WORLD.playMaxX).toBe(true)
  })

  it('takes about three minutes', () => {
    expect(flight.seconds).toBeGreaterThan(170)
    expect(flight.seconds).toBeLessThan(210)
  })

  it('never comes close to the ground, a trunk, a log, a boulder or the walls', () => {
    const wood = Map.groupBy(
      layout.wood.flatMap(({ nodes }) => nodes.slice(1).map((b, n) => ({ a: nodes[n]!, b, r: (nodes[n]!.r + b.r) / 2 }))),
      ({ a }) => Math.floor(a.x / STRETCH),
    )
    /** The least room that the camera ever has to each kind of thing, and where that is. */
    const least = { ground: [Infinity, ''], walls: [Infinity, ''], trunk: [Infinity, ''], wood: [Infinity, ''], boulder: [Infinity, ''] } as Record<string, [number, string]>
    const note = (kind: string, room: number, where: string): void => { if (room < least[kind]![0]) least[kind] = [room, where] }
    for (const t of moments(0.1)) {
      const pose = flight.poseAt(t)
      const at = placeOf(pose)
      const where = `after ${t.toFixed(1)} s at x ${pose.x.toFixed(1)}`
      note('ground', pose.y - terrainHeight(pose.x, pose.z), where)
      note('walls', distanceToWalls(pose.x, pose.z), where)
      for (const tree of trees.between(pose.x - STRETCH, pose.x + STRETCH)) {
        for (const { a, b, radius } of trunkPieces(tree)) note('trunk', toPiece(at, a, b) - radius, `${where}, tree ${tree.id}`)
      }
      for (const cell of [-1, 0, 1]) for (const { a, b, r } of wood.get(Math.floor(pose.x / STRETCH) + cell) ?? []) note('wood', toPiece(at, a, b) - r, where)
      for (const { x, y, z, scale } of layout.boulders) {
        if (Math.abs(x - pose.x) < 4) note('boulder', length(sub(at, vec3(x, y, z))) - scale * BOULDER_SIZE, where)
      }
    }
    expect(least.ground![0], `ground ${least.ground![1]}`).toBeGreaterThan(1.2)
    expect(least.walls![0], `walls ${least.walls![1]}`).toBeGreaterThan(4)
    expect(least.trunk![0], `trunk ${least.trunk![1]}`).toBeGreaterThan(0.5)
    expect(least.wood![0], `wood ${least.wood![1]}`).toBeGreaterThan(0.5)
    expect(least.boulder![0], `boulder ${least.boulder![1]}`).toBeGreaterThan(0.5)
  })

  it('glides: an even pace, no jolt, no sudden turn, no nod', () => {
    const STEP = 0.1
    const poses = moments(STEP).map((t) => flight.poseAt(t))
    const ratesOf = (values: readonly number[]): readonly number[] => values.slice(1).map((v, n) => (v - values[n]!) / STEP)
    const speeds = poses.slice(1).map((pose, n) => length(sub(placeOf(pose), placeOf(poses[n]!))) / STEP)
    expect(Math.max(...speeds)).toBeLessThan(7.5)
    // It sets out slowly and comes to rest at the spring, but it never stands still.
    expect(Math.min(...speeds.slice(0, -1))).toBeGreaterThan(0.6)
    // On its way it goes at one pace, near enough: nobody should notice when it changes, m/s².
    const [out, rest] = [100, -120]
    expect(Math.min(...speeds.slice(out, rest))).toBeGreaterThan(3.3)
    ratesOf(speeds).slice(out, rest).forEach((change, n) => expect(Math.abs(change), `pace after ${10 + n * STEP} s`).toBeLessThan(0.7))
    // Pace and bends together never push the camera harder than a lift does its passengers, m/s².
    const pushes = poses.slice(2, -3).map((pose, n) => length(sub(sub(placeOf(pose), placeOf(poses[n + 1]!)), sub(placeOf(poses[n + 1]!), placeOf(poses[n]!)))) / STEP ** 2)
    expect(Math.max(...pushes)).toBeLessThan(1.4)
    // Turning and nodding begin and end softly, rad/s and rad/s².
    const [turning, nodding] = [ratesOf(poses.map(({ yaw }) => yaw)), ratesOf(poses.map(({ pitch }) => pitch))]
    expect(Math.max(...turning.map(Math.abs))).toBeLessThan(0.3)
    expect(Math.max(...ratesOf(turning).map(Math.abs))).toBeLessThan(0.15)
    expect(Math.max(...nodding.map(Math.abs))).toBeLessThan(0.1)
    for (const { pitch } of poses) expect(Math.abs(pitch)).toBeLessThan(0.6)
  })

  it('does not swing from side to side: it turns the other way less than once in five seconds, and goes up and down even less often', () => {
    const poses = moments(0.1).map((t) => flight.poseAt(t))
    const reversals = (valueOf: (pose: FlightPose) => number): number => {
      const changes = poses.slice(1).map((pose, n) => valueOf(pose) - valueOf(poses[n]!))
      return changes.filter((change, n) => n > 0 && change * changes[n - 1]! < 0).length
    }
    expect(reversals(({ yaw }) => yaw)).toBeLessThan(flight.seconds / 5)
    expect(reversals(({ y }) => y)).toBeLessThan(flight.seconds / 8)
  })

  it('names every place of the tour in its turn, long enough to read it', () => {
    // Finer than the names are short: with quarters of a second 3.1 s counted as 3 or 3.25, as the way began.
    const every = 0.05
    const named = moments(every).map((t) => flight.sightAt(t))
    const inTurn = named.filter((name, n) => name !== null && name !== named[n - 1])
    expect(inTurn).toEqual(SIGHTS.map(({ sight }) => sight.name))
    for (const { sight } of SIGHTS) expect(named.filter((name) => name === sight.name).length * every, sight.name).toBeGreaterThan(3)
  })

  it('looks at every place while it is named', () => {
    for (const stop of SIGHTS) {
      const place = sightPlace(stop)
      const seen = moments(0.25).filter((t) => flight.sightAt(t) === stop.sight.name).map((t) => {
        const pose = flight.poseAt(t)
        const way = sub(place, placeOf(pose))
        const look = lookOf(pose)
        return { away: length(way), off: Math.acos((way.x * look.x + way.y * look.y + way.z * look.z) / length(way)) }
      })
      // In the middle of the picture, and near enough to be seen through the mist of the usual day.
      expect(seen.some(({ away, off }) => off < 0.15 && away < 30), stop.sight.name).toBe(true)
    }
  })

  it('is the same every time, and stays where it ends', () => {
    expect(planFlight(layout).poseAt(77.7)).toEqual(flight.poseAt(77.7))
    expect(flight.poseAt(flight.seconds + 9)).toEqual(flight.poseAt(flight.seconds))
    expect(flight.poseAt(-3)).toEqual(flight.poseAt(0))
    expect(flight.sightAt(flight.seconds + 9)).toBe('The spring')
  })
})
