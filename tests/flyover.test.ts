import { describe, expect, it } from 'vitest'
import { distance, length, sub, vec3, type Vec3 } from '../src/core/math'
import { planFlight, type FlightPose } from '../src/game/flyover/flight'
import { BOULDER_SIZE } from '../src/world/aside'
import { isBetweenWalls, sideOf } from '../src/world/canyon'
import { createLayout } from '../src/world/layout'
import { distanceToWalls, TOWER } from '../src/world/site'
import { bankHeight, bedHeight, SOURCE_X, WORLD } from '../src/world/stream'
import { JETTY } from '../src/world/structures'
import { terrainHeight } from '../src/world/terrain'
import { MOUNTAIN } from '../src/world/land/mountain'
import { sightPlace, TOUR, type TourSight, type TourStop } from '../src/world/tour'
import { trunkPieces } from '../src/world/treeShapes'
import { TreeIndex } from '../src/world/woods'
import { mountainSlope, thicket, wallsFacing } from './sightLines'

const layout = createLayout()
/** One round: up the stream, down again, and round both ends. */
const flight = planFlight(layout)
const trees = new TreeIndex(layout.trees)
/** Trees and logs are looked up by stretches of this length, metres. */
const STRETCH = 8
const SIGHTS = TOUR.filter((stop): stop is TourStop & { readonly sight: TourSight } => stop.sight !== null)
/** What is seen on the way up the stream, or down. */
const sightsOn = (way: 'up' | 'down'): typeof SIGHTS => SIGHTS.filter(({ sight: { only } }) => only === undefined || only === way)

const moments = (every: number): readonly number[] => Array.from({ length: Math.floor(flight.seconds / every) + 1 }, (_, n) => n * every)
const placeOf = ({ x, y, z }: FlightPose): Vec3 => vec3(x, y, z)
/** The moments in which it turns back: at the spring, and over the lake. */
const [atSpring, atLake] = [1, -1].map((way) => moments(0.1).reduce((best, t) => (way * flight.poseAt(t).x < way * flight.poseAt(best).x ? t : best))) as [number, number]
/** Both ways, without the ends where it turns. */
const WAYS = { up: { from: 10, to: atSpring - 10 }, down: { from: atSpring + 10, to: atLake - 10 } } as const
/** Angles of a whole circle are the same. */
const around = (angle: number): number => Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)))
const lookOf = ({ yaw, pitch }: FlightPose): Vec3 => vec3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))

/** Metres from a point to the straight piece between two others. */
const toPiece = (p: Vec3, a: Vec3, b: Vec3): number => {
  const [way, from] = [sub(b, a), sub(p, a)]
  const t = Math.min(1, Math.max(0, (from.x * way.x + from.y * way.y + from.z * way.z) / Math.max(1e-9, way.x ** 2 + way.y ** 2 + way.z ** 2)))
  return length(vec3(from.x - way.x * t, from.y - way.y * t, from.z - way.z * t))
}

/** Metres from a point between the walls of the canyon to the rock at the same height, on the nearer side. */
const toRock = ({ x, y, z }: Vec3): number => {
  const side = sideOf(x, z)
  let room = 0
  while (room < 12 && terrainHeight(x, z + side * room) < y) room += 0.05
  return room
}

describe('the flight over the forest', () => {
  it('leads from the lake up to the spring, and back down to the lake', () => {
    expect(Math.abs(flight.poseAt(0).x - JETTY.x)).toBeLessThan(20)
    expect(flight.poseAt(atSpring).x - SOURCE_X).toBeGreaterThan(3)
    expect(flight.poseAt(atSpring).x - SOURCE_X).toBeLessThan(9)
    expect(Math.abs(flight.poseAt(atLake).x - JETTY.x)).toBeLessThan(23)
    const places = moments(0.5).map((t) => [t, flight.poseAt(t).x] as const)
    places.slice(1).forEach(([t, x], n) => {
      const isUp = t < atSpring || places[n]![0] > atLake
      if (Math.min(Math.abs(t - atSpring), Math.abs(t - atLake)) > 1) expect(isUp ? places[n]![1] - x : x - places[n]![1], `after ${t} s`).toBeGreaterThan(0)
      expect(x > WORLD.playMinX && x < WORLD.playMaxX).toBe(true)
    })
  })

  it('takes about four minutes each way', () => {
    for (const way of [atSpring, atLake - atSpring]) {
      expect(way).toBeGreaterThan(205)
      expect(way).toBeLessThan(255)
    }
  })

  it('begins anew without end, and nobody sees where', () => {
    for (const t of [0, 3.3, 77.7, atSpring, flight.seconds - 0.05]) {
      const [first, tenth] = [flight.poseAt(t), flight.poseAt(t + 9 * flight.seconds)]
      for (const key of ['x', 'y', 'z', 'yaw', 'pitch'] as const) expect(tenth[key], `${key} after ${t} s`).toBeCloseTo(first[key], 6)
      expect(flight.sightAt(t + 9 * flight.seconds)).toBe(flight.sightAt(t))
      expect(flight.yearAt(t + 9 * flight.seconds)).toBeCloseTo(flight.yearAt(t), 6)
    }
    // A sixtieth of a second before the end of a round and after it.
    const [before, after] = [flight.poseAt(flight.seconds - 1 / 60), flight.poseAt(flight.seconds + 1 / 60)]
    expect(distance(placeOf(before), placeOf(after))).toBeLessThan(0.2)
    expect(Math.abs(before.yaw - after.yaw)).toBeLessThan(0.02)
  })

  it('turns round at both ends, slowly, and looks where it goes afterwards', () => {
    for (const [name, end, goes] of [['at the spring', atSpring, 1], ['over the lake', atLake, -1]] as const) {
      const [before, after] = [flight.poseAt(end - 8), flight.poseAt(end + 8)]
      expect(around(after.yaw - before.yaw), name).toBeGreaterThan(2.4)
      expect(lookOf(before).x * goes, name).toBeLessThan(-0.7)
      expect(lookOf(after).x * goes, name).toBeGreaterThan(0.7)
      const yaws = Array.from({ length: 200 }, (_, n) => flight.poseAt(end - 10 + n * 0.1).yaw)
      const [way, least] = [yaws.at(-1)! - yaws[0]!, Math.PI / 2]
      expect(Math.abs(way), name).toBeGreaterThan(least)
      // In one go: what comes back again is the look at the spring and at the jetty, a little beside the way.
      const back = yaws.slice(1).reduce((sum, yaw, n) => sum + Math.max(0, (yaws[n]! - yaw) * Math.sign(way)), 0)
      expect(back, name).toBeLessThan(0.5)
      // It hovers meanwhile.
      const [far] = [distance(placeOf(flight.poseAt(end - 2)), placeOf(flight.poseAt(end + 2)))]
      expect(far, name).toBeLessThan(1.5)
    }
  })

  it('goes through a year on each way: it is spring at both ends', () => {
    for (const { from, to } of Object.values(WAYS)) {
      expect(flight.yearAt(from)).toBeLessThan(0.1)
      expect(flight.yearAt((from + to) / 2)).toBeCloseTo(0.5, 1)
      expect(flight.yearAt(to)).toBeGreaterThan(0.9)
      for (let t = from; t < to; t++) expect(flight.yearAt(t + 1)).toBeGreaterThan(flight.yearAt(t))
    }
  })

  it('never comes close to the ground, a trunk, a log, a boulder or the walls', () => {
    const wood = Map.groupBy(
      layout.wood.flatMap(({ nodes }) => nodes.slice(1).map((b, n) => ({ a: nodes[n]!, b, r: (nodes[n]!.r + b.r) / 2 }))),
      ({ a }) => Math.floor(a.x / STRETCH),
    )
    /** The least room that the camera ever has to each kind of thing, and where that is. */
    const least = { ground: [Infinity, ''], walls: [Infinity, ''], canyon: [Infinity, ''], trunk: [Infinity, ''], wood: [Infinity, ''], boulder: [Infinity, ''] } as Record<string, [number, string]>
    const note = (kind: string, room: number, where: string): void => { if (room < least[kind]![0]) least[kind] = [room, where] }
    for (const t of moments(0.1)) {
      const pose = flight.poseAt(t)
      const at = placeOf(pose)
      const where = `after ${t.toFixed(1)} s at x ${pose.x.toFixed(1)}`
      note('ground', pose.y - terrainHeight(pose.x, pose.z), where)
      note('walls', distanceToWalls(pose.x, pose.z), where)
      if (isBetweenWalls(pose.x, pose.z)) note('canyon', toRock(at), where)
      for (const tree of trees.between(pose.x - STRETCH, pose.x + STRETCH)) {
        for (const { a, b, radius } of trunkPieces(tree)) note('trunk', toPiece(at, a, b) - radius, `${where}, tree ${tree.id}`)
      }
      for (const cell of [-1, 0, 1]) for (const { a, b, r } of wood.get(Math.floor(pose.x / STRETCH) + cell) ?? []) note('wood', toPiece(at, a, b) - r, where)
      for (const { x, y, z, scale } of layout.boulders) {
        if (Math.abs(x - pose.x) < 4) note('boulder', distance(at, vec3(x, y, z)) - scale * BOULDER_SIZE, where)
      }
    }
    expect(least.ground![0], `ground ${least.ground![1]}`).toBeGreaterThan(1.2)
    expect(least.walls![0], `walls ${least.walls![1]}`).toBeGreaterThan(4)
    // It does fly between them. The rock stands out a little further than the ground that this measures.
    expect(least.canyon![0], `canyon ${least.canyon![1]}`).toBeGreaterThan(1.5)
    expect(least.canyon![0]).toBeLessThan(20)
    expect(least.trunk![0], `trunk ${least.trunk![1]}`).toBeGreaterThan(0.5)
    expect(least.wood![0], `wood ${least.wood![1]}`).toBeGreaterThan(0.5)
    expect(least.boulder![0], `boulder ${least.boulder![1]}`).toBeGreaterThan(0.5)
  })

  it('glides: an even pace, no jolt, no sudden turn, no nod', () => {
    const STEP = 0.1
    const poses = moments(STEP).map((t) => flight.poseAt(t))
    const ratesOf = (values: readonly number[]): readonly number[] => values.slice(1).map((v, n) => (v - values[n]!) / STEP)
    const speeds = poses.slice(1).map((pose, n) => distance(placeOf(pose), placeOf(poses[n]!)) / STEP)
    expect(Math.max(...speeds)).toBeLessThan(6.6)
    // On its ways it goes at one pace, near enough: nobody should notice when it changes, m/s².
    for (const { from, to } of Object.values(WAYS)) {
      const [out, rest] = [from, to].map((t) => Math.round(t / STEP)) as [number, number]
      expect(Math.min(...speeds.slice(out, rest))).toBeGreaterThan(2.7)
      ratesOf(speeds).slice(out, rest).forEach((change, n) => expect(Math.abs(change), `pace after ${from + n * STEP} s`).toBeLessThan(0.6))
    }
    // Pace and bends together never push the camera harder than a lift does its passengers, m/s².
    const pushes = poses.slice(2, -3).map((pose, n) => distance(sub(placeOf(pose), placeOf(poses[n + 1]!)), sub(placeOf(poses[n + 1]!), placeOf(poses[n]!))) / STEP ** 2)
    expect(Math.max(...pushes)).toBeLessThan(1.4)
    // Turning and nodding begin and end softly, rad/s and rad/s².
    const [turning, nodding] = [ratesOf(poses.map(({ yaw }) => yaw)), ratesOf(poses.map(({ pitch }) => pitch))]
    const onItsWay = (_: number, n: number): boolean => Object.values(WAYS).some(({ from, to }) => n * STEP > from && n * STEP < to)
    expect(Math.max(...turning.filter(onItsWay).map(Math.abs))).toBeLessThan(0.3)
    // At the ends it turns all the way round.
    expect(Math.max(...turning.map(Math.abs))).toBeLessThan(0.5)
    expect(Math.max(...ratesOf(turning).map(Math.abs))).toBeLessThan(0.2)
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

  it('names every place of the tour in its turn on both ways, long enough to read it', () => {
    // Finer than the names are short: with quarters of a second 3.1 s counted as 3 or 3.25, as the way began.
    const every = 0.05
    const namesOn = (way: 'up' | 'down'): readonly string[] => sightsOn(way).map(({ sight }) => sight.name)
    // At each end the place there is seen once: before the turn at the spring, after it over the lake.
    for (const [from, to, expected] of [[0, atSpring, namesOn('up')], [atSpring, atLake, namesOn('down').toReversed().slice(1)]] as const) {
      const named = moments(every).filter((t) => t >= from && t < to).map((t) => flight.sightAt(t))
      const inTurn = named.filter((name, n) => name !== null && name !== named[n - 1])
      expect(inTurn[0] === 'The spring' ? inTurn.slice(1) : inTurn).toEqual(expected)
      for (const name of expected) expect(named.filter((other) => other === name).length * every, name).toBeGreaterThan(3)
    }
  })

  it('looks at every place while it is named', () => {
    // In the middle of the picture, radians. On the way back some places follow each other closely, and the camera does not hurry for them.
    for (const { way, from, to, middle } of [{ way: 'up', from: 0, to: atSpring, middle: 0.15 }, { way: 'down', from: atSpring, to: atLake, middle: 0.35 }] as const) for (const stop of sightsOn(way)) {
      const place = sightPlace(stop)
      const seen = moments(0.25).filter((t) => t >= from && t < to && flight.sightAt(t) === stop.sight.name).map((t) => {
        const pose = flight.poseAt(t)
        const way = sub(place, placeOf(pose))
        const look = lookOf(pose)
        return { away: length(way), off: Math.acos((way.x * look.x + way.y * look.y + way.z * look.z) / length(way)) }
      })
      if (from > 0 && stop.sight.name === 'The spring') continue
      // And near enough for its size.
      expect(seen.some(({ away, off }) => off < middle && away < (stop.sight.turning ? 45 : 30)), `${stop.sight.name} after ${from} s`).toBe(true)
    }
  })

  describe('shows from the right height', () => {
    /** The camera above the bank of the stream, metres. */
    const above = ({ x, y }: FlightPose): number => y - bedHeight(x) - bankHeight(x)
    /** How high it is when it comes to a place, twelve metres before it. */
    const heightAt = (name: string): number => {
      const { x, sight: { only } } = SIGHTS.find(({ sight }) => sight.name === name)!
      return above(flight.poseAt(moments(0.2).find((t) => (only === 'down' ? t > atSpring && flight.poseAt(t).x > x - 12 : flight.poseAt(t).x < x + 12))!))
    }

    it('rises and sinks all the way, and gently', () => {
      const STRETCH_OF_WAY = 45
      for (const { from, to } of Object.values(WAYS)) for (let t = from; t + STRETCH_OF_WAY < to; t += 5) {
        const heights = moments(1).filter((now) => now >= t && now <= t + STRETCH_OF_WAY).map((now) => above(flight.poseAt(now)))
        expect(Math.max(...heights) - Math.min(...heights), `between ${t} s and ${t + STRETCH_OF_WAY} s`).toBeGreaterThan(1.4)
      }
      const climbs = moments(0.5).slice(1).map((t) => (flight.poseAt(t).y - flight.poseAt(t - 0.5).y) / 0.5)
      expect(Math.max(...climbs.map(Math.abs))).toBeLessThan(1.6)
    })

    it('what lies flat from above, and what stands or falls from close to the ground', () => {
      for (const name of ['The lake', 'The islands', 'The meadow', 'Beaver dam', 'The fen']) expect(heightAt(name), name).toBeGreaterThan(3.9)
      for (const name of ['Beech hollow', 'Boulders and rapids', 'Shelter of sticks', 'Bare roots', 'Side brook']) expect(heightAt(name), name).toBeLessThan(3.8)
    })
  })

  describe('shows what is large', () => {
    /** Half of what the picture shows across and up, radians. Things at its very edge do not count. */
    const PICTURE = { across: 0.62, up: 0.42 } as const
    const atRuins = thicket(layout.trees.filter(({ x, z }) => x > 50 && x < 135 && z > -14 && z < 24))
    /** On the way up the leaves have just fallen there, on the way back they hang on the trees. */
    const atMountain = [true, false].map((isBare) => thicket(layout.trees.filter(({ x, z }) => x > -12 && x < 92 && z > -14 && z < 66), isBare)) as [ReturnType<typeof thicket>, ReturnType<typeof thicket>]
    /** The share of these places that is in the picture and that no trunk, no leaves and no slope hide. */
    const shown = (pose: FlightPose, places: readonly Vec3[], isSeen: (eye: Vec3, place: Vec3) => boolean): number => places.filter((place) => {
      const way = sub(place, placeOf(pose))
      const [turn, rise] = [around(Math.atan2(-way.x, -way.z) - pose.yaw), Math.atan2(way.y, Math.hypot(way.x, way.z)) - pose.pitch]
      return turn < PICTURE.across && Math.abs(rise) < PICTURE.up && isSeen(placeOf(pose), place)
    }).length / places.length
    /** For how many seconds of a way that is more than `share`. */
    const lasts = ({ from, to }: { readonly from: number; readonly to: number }, share: number, shareAt: (pose: FlightPose) => number): number =>
      moments(0.5).filter((t) => t > from && t < to && shareAt(flight.poseAt(t)) >= share).length * 0.5

    it('the mountain, from its slopes up to its top', () => {
      const slope = mountainSlope()
      const at = (canSee: ReturnType<typeof thicket>) => (pose: FlightPose): number => (Math.abs(pose.x - MOUNTAIN.x) < 50 ? shown(pose, slope, canSee) : 0)
      expect(lasts(WAYS.up, 0.4, at(atMountain[0])), 'on the way up').toBeGreaterThan(5)
      expect(lasts(WAYS.down, 0.25, at(atMountain[1])), 'on the way down').toBeGreaterThan(3)
    })

    it('the ruins, from near enough to see their windows', () => {
      const at = (pose: FlightPose): number => (Math.hypot(pose.x - TOWER.x, pose.z - TOWER.z) < 24 ? shown(pose, wallsFacing(placeOf(pose)), atRuins) : 0)
      for (const [name, way] of Object.entries(WAYS)) expect(lasts(way, 0.6, at), `on the way ${name}`).toBeGreaterThan(3)
    })
  })

  it('is the same every time', () => {
    expect(planFlight(layout).poseAt(77.7)).toEqual(flight.poseAt(77.7))
  })
})
