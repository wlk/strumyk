import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { between, type Random } from '../core/random'
import { bladesGeometry, TONE, type Blade } from './plantShapes'

type Place = readonly [x: number, y: number, z: number]

/** The next leaf around a stem comes after this turn, radians. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5))
const HALF = Math.PI / 2

/** Leaves that begin at a place on a stem. */
const leavesAt = ([x, y, z]: Place, leaves: readonly Blade[], segments = 2): THREE.BufferGeometry => bladesGeometry(leaves, segments).translate(x, y, z)
/** A part of a kind with a random fraction, see `TONE`. */
const some = (random: Random, kind: 'leaf' | 'bell' | 'berryLeaf' | 'ivy'): number => TONE[kind] + 0.06 + random() * 0.8

interface Stem { readonly angle: number; readonly lean: number; readonly height: number; readonly from?: Place }
/** A place on a straight stem, 0 at the root and 1 at the top. */
const on = ({ angle, lean, height, from: [x, y, z] = [0, 0, 0] }: Stem, t: number): Place => [x + Math.cos(angle) * lean * t, y + height * t, z + Math.sin(angle) * lean * t]
/** Two strips across each other, so that a stem never disappears when it turns its edge to the eye. */
const stemGeometry = ({ angle, lean, height, from: [x, y, z] = [0, 0, 0] }: Stem, width: number, tone: number): THREE.BufferGeometry => {
  const strip = bladesGeometry([{ angle, length: lean, width, rise: height, droop: 0, tone }], 1)
  const across = bladesGeometry([{ angle: angle + HALF, length: 0, width, rise: height, droop: 0, tone }], 1)
  // The second one follows the same line: its end is moved to that of the first.
  const position = across.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const t = position.getY(i) / height
    position.setXYZ(i, position.getX(i) + Math.cos(angle) * lean * t, position.getY(i), position.getZ(i) + Math.sin(angle) * lean * t)
  }
  return mergeGeometries([strip, across]).translate(x, y, z)
}

/** Thin sedge of the banks: a tuft of narrow yellow-green leaves that hang over to all sides, as in the photos of the small brook. */
export const sedge = (random: Random): THREE.BufferGeometry => bladesGeometry(
  Array.from({ length: 30 }, () => {
    const rise = between(random, 0.34, 0.68)
    return { angle: random() * 6.28, length: between(random, 0.06, 0.27), width: 0.0032, rise, droop: rise * between(random, 0.62, 0.9), tone: TONE.pale + 0.05 + random() * 0.85, from: random() * 0.03 }
  }), 4)

/** Ivy that creeps over the ground: runners to all sides, and leaves on stalks that hold their faces to the light. */
export const creepingIvy = (random: Random): THREE.BufferGeometry => {
  const runners = Array.from({ length: 6 }, (_, n) => ({ angle: n * 1.05 + between(random, -0.3, 0.3), long: between(random, 0.17, 0.33), turn: between(random, -1, 1) }))
  return mergeGeometries(runners.flatMap(({ angle, long, turn }) => {
    const at = (t: number): Place => [Math.cos(angle + turn * t) * long * t, 0.012, Math.sin(angle + turn * t) * long * t]
    const pieces = [0.1, 0.4, 0.7].map((t) => {
      const [[x, y, z], [x2, , z2]] = [at(t), at(t + 0.3)]
      return bladesGeometry([{ angle: Math.atan2(z2 - z, x2 - x), length: Math.hypot(x2 - x, z2 - z), width: 0.0022, rise: 0, droop: 0, tone: TONE.wood }], 1).translate(x, y, z)
    })
    const count = Math.round(long / 0.036)
    const leaves = Array.from({ length: count }, (_, i) => {
      const [t, side] = [(i + 0.7) / count, i % 2 ? 1 : -1]
      const [[x, , z], way] = [at(t), angle + turn * t * 2 + side * between(random, 0.5, 1.3)]
      const [stalk, size] = [between(random, 0.004, 0.028), between(random, 0.045, 0.07)]
      // Higher in the middle, where they lie on each other.
      return leavesAt([x + Math.cos(way) * stalk, between(random, 0.055, 0.09) * (1.2 - t * 0.5), z + Math.sin(way) * stalk],
        [{ angle: way, length: size, width: size * 0.52, rise: between(random, -0.002, 0.016), droop: between(random, 0.006, 0.018), tone: some(random, 'ivy'), isSheet: true }])
    })
    return [...pieces, ...leaves]
  }))
}

/** A beech that is a few years old: a thin stem, and level twigs left and right of it with a leaf at every turn. */
export const seedling = (random: Random): THREE.BufferGeometry => {
  const stem: Stem = { angle: random() * 6.28, lean: between(random, 0.03, 0.06), height: 0.32 }
  const leaf = (angle: number, size: number): Blade =>
    ({ angle, length: size, width: size * 0.32, rise: between(random, -0.004, 0.012), droop: between(random, 0.004, 0.02), tone: some(random, 'leaf'), isSheet: true })
  const twigs = Array.from({ length: 6 }, (_, n): Stem => ({
    angle: stem.angle + (n % 2 ? 1 : -1) * between(random, 0.9, 1.7) + (n > 3 ? 0.4 : 0), lean: between(random, 0.13, 0.17) * (1.05 - n * 0.12), height: between(random, 0.012, 0.045), from: on(stem, 0.36 + n * 0.11),
  }))
  return mergeGeometries([
    stemGeometry(stem, 0.0028, TONE.wood),
    ...twigs.flatMap((twig) => [
      bladesGeometry([{ angle: twig.angle, length: twig.lean, width: 0.0015, rise: twig.height, droop: 0, tone: TONE.wood }], 1).translate(...twig.from!),
      ...[0.4, 0.62, 0.82, 1].map((t, i) => leavesAt(on(twig, t), [leaf(twig.angle + (i === 3 ? 0 : (i % 2 ? 1 : -1) * between(random, 0.75, 1.05)), between(random, 0.05, 0.068))])),
    ]),
    ...[0.93, 1].map((t, i) => leavesAt(on(stem, t), [leaf(stem.angle + (i ? 0 : 1.2), 0.06)])),
  ])
}

/** Bilberry: a low broom of green twigs, which stay green all winter, with small leaves that do not. */
export const bilberry = (random: Random): THREE.BufferGeometry => {
  const stems = Array.from({ length: 11 }, (_, n): Stem => ({ angle: n * GOLDEN + random(), lean: between(random, 0.02, 0.1), height: between(random, 0.1, 0.17), from: [between(random, -0.06, 0.06), 0, between(random, -0.06, 0.06)] }))
  const twigs = stems.flatMap((stem) => [-0.8, -0.1, 0.5, 1].map((turn, n): Stem => ({ angle: stem.angle + turn + between(random, -0.3, 0.3), lean: between(random, 0.025, 0.065), height: between(random, 0.045, 0.1), from: on(stem, 0.5 + n * 0.166) })))
  const thin = (stem: Stem, width: number): THREE.BufferGeometry =>
    bladesGeometry([{ angle: stem.angle, length: stem.lean, width, rise: stem.height, droop: 0, tone: 0.2 + random() * 0.4 }], 1).translate(...stem.from!)
  return mergeGeometries([
    ...stems.map((stem) => thin(stem, 0.006)),
    ...twigs.flatMap((twig, n) => [
      thin(twig, 0.0048),
      ...[0.55, 1].map((t, i) => leavesAt(on(twig, t), [{
        angle: twig.angle + (i === 1 ? 0 : n % 2 ? 1 : -1) + between(random, -0.4, 0.4), length: between(random, 0.024, 0.034), width: between(random, 0.01, 0.014), rise: between(random, 0.002, 0.014), droop: 0.006, tone: some(random, 'berryLeaf'),
      }], 1)),
    ]),
  ])
}

/** Wood sorrel: three folded leaflets on every stalk, low above the leaves of last year, with a white flower here and there. */
export const sorrel = (random: Random): THREE.BufferGeometry => {
  const leaves = Array.from({ length: 13 }, (_, n) => {
    const away = 0.12 * Math.sqrt((n + random()) / 13)
    const [turn, tone, height] = [random() * 6.28, 0.45 + random() * 0.55, between(random, 0.028, 0.062)]
    const at: Place = [Math.cos(n * GOLDEN) * away, 0, Math.sin(n * GOLDEN) * away]
    return mergeGeometries([
      leavesAt([at[0], height, at[2]], [0, 2.094, 4.189].map((angle) => ({ angle: angle + turn, length: 0.021, width: 0.0105, rise: 0.002, droop: 0.008, tone })), 2),
      leavesAt(at, [{ angle: turn, length: 0, width: 0.0009, rise: height, droop: 0, tone: 0.8 }], 1),
    ])
  })
  const flowers = [0.3, 2.7].map((angle) => leavesAt([Math.cos(angle) * 0.05, 0.082, Math.sin(angle) * 0.05],
    Array.from({ length: 5 }, (_, i) => ({ angle: i * 1.257, length: 0.0095, width: 0.0036, rise: 0.005, droop: 0, tone: some(random, 'bell') })), 1))
  return mergeGeometries([...leaves, ...flowers])
}

/** Nettles: upright stems with pairs of drooping leaves, each pair across the one below. */
export const nettle = (random: Random): THREE.BufferGeometry => mergeGeometries(Array.from({ length: 4 }, (_, n) => {
  const stem: Stem = { angle: n * GOLDEN + random(), lean: between(random, 0.02, 0.12), height: between(random, 0.5, 0.78), from: [Math.cos(n * 1.9) * 0.09, 0, Math.sin(n * 1.9) * 0.09] }
  const turn = random() * 6.28
  const pairs = Array.from({ length: 7 }, (__, i) => {
    const t = 0.3 + i * 0.115
    const long = 0.105 * (1.25 - t * 0.75)
    return leavesAt(on(stem, t), [0, Math.PI].map((side) => ({
      angle: turn + side + i * HALF + between(random, -0.2, 0.2), length: long * between(random, 0.85, 1.15), width: long * 0.27, rise: 0.012, droop: long * between(random, 0.35, 0.65), tone: random() * 0.14,
    })), 2)
  })
  return mergeGeometries([stemGeometry(stem, 0.0032, 0.2), ...pairs])
}))

/** Horsetail: like small pale spruces, with a wheel of thin branches at every joint. */
export const horsetail = (random: Random): THREE.BufferGeometry => mergeGeometries(Array.from({ length: 3 }, (_, n) => {
  const stem: Stem = { angle: random() * 6.28, lean: between(random, 0.01, 0.05), height: between(random, 0.28, 0.42), from: [Math.cos(n * 2.1) * 0.08, 0, Math.sin(n * 2.1) * 0.08] }
  const wheels = Array.from({ length: 6 }, (__, i) => {
    const t = 0.28 + i * 0.13
    const long = 0.125 * (1.18 - t)
    // With one piece a strip is widest at its foot, where it has a third of its width.
    return leavesAt(on(stem, t), Array.from({ length: 7 }, (___, k) => ({ angle: k * 0.898 + i * 0.4, length: long, width: 0.0065, rise: long * 0.7, droop: long * 0.6, tone: 0.55 + random() * 0.4 })), 1)
  })
  return mergeGeometries([stemGeometry(stem, 0.006, 0.5), ...wheels])
}))

/** Lily of the valley: two broad leaves in every plant, and in May a stalk of white bells beside them. */
export const lily = (random: Random): THREE.BufferGeometry => mergeGeometries(Array.from({ length: 3 }, (_, n) => {
  const [at, turn]: readonly [Place, number] = [[Math.cos(n * 2.1 + 0.5) * 0.075, 0, Math.sin(n * 2.1 + 0.5) * 0.075], random() * 6.28]
  const leaves = [0, 2.5].map((side): Blade => ({ angle: turn + side + between(random, -0.3, 0.3), length: between(random, 0.06, 0.1), width: between(random, 0.021, 0.028), rise: between(random, 0.24, 0.3), droop: between(random, 0.07, 0.13), tone: -0.1 - random() * 0.6 }))
  const scape: Stem = { angle: turn + 1.25, lean: 0.05, height: 0.15, from: at }
  const bells = Array.from({ length: 5 }, (__, i) => {
    const [x, y, z] = on(scape, 0.45 + i * 0.13)
    const tone = some(random, 'bell')
    // Each hangs from the stalk like a small cap.
    return leavesAt([x + Math.cos(scape.angle) * 0.008, y, z + Math.sin(scape.angle) * 0.008], [0, 2.094, 4.189].map((angle) => ({ angle, length: 0.0055, width: 0.0045, rise: -0.002, droop: 0.007, tone })), 1)
  })
  const stalk = bladesGeometry([{ angle: scape.angle, length: scape.lean, width: 0.0012, rise: scape.height, droop: 0, tone: TONE.bell + 0.1 }], 1).translate(...at)
  return mergeGeometries([bladesGeometry(leaves, 4).translate(...at), stalk, ...bells])
}))
