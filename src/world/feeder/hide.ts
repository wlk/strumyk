import { clamp, vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { FallenWood } from '../layout'
import { facing, rolled, type Solid } from '../ruins/blocks'
import type { Place } from '../site'
import { cutOf, pole, wood, type CutFace } from '../spots/timber'
import { HIDE } from './place'
import { crookedPole, pitched, type Built } from './poles'

/**
 * A place to sit and watch the feeder: a log as a bench, a wall of poles behind it, a screen of woven sticks before it, and a few poles as a roof.
 * It is open at both ends. All numbers are metres in its own axes, heights are above the ground in its middle.
 *
 * Whoever sits down lets the legs point to the side on which they stood. The wall is so close to the bench that nobody can stand or sit there
 * the wrong way round. So everybody who sits here looks at the feeder.
 */
const BENCH = { half: 0.92, up: 0.39, r: [0.155, 0.145] } as const
/** Two short logs stand upright below it. They stay within its shadow: from above nothing of them can be reached to sit on. */
const LEG = { a: 0.6, foot: -0.25, top: 0.27, r: 0.12 } as const
/**
 * The ground rises toward the feeder and is uneven. Whoever walked along the bench slid down against the log and got stuck there at the next
 * rise, because nobody climbs onto it below the roof. So people walk on an unseen board between bench and screen: its height above the
 * ground in the middle of the hide is `up`, and it rises by so much for every metre across and along. Nowhere the ground looks through, or lies more
 * than a few centimetres lower. The bench slopes along with it.
 */
const TRODDEN = { up: 0.0525, across: 0.205, along: -0.0125, half: 1.2, from: 0.08, to: 1, thick: 0.1 } as const
const WALL = { b: -0.36, half: 1.12, foot: -0.15, top: 1.32, r: 0.045, apart: 0.082, uneven: 0.07, stakes: [-1, -0.36, 0.36, 1], stake: 0.032 } as const
/** The screen is lower than the eyes of a sitter, and the view goes over it down to the ground at the tray. */
const SCREEN = { b: 1.03, half: 1.12, foot: 0.12, top: 1.1, stakes: 8, stake: [0.026, 0.02], above: [0.02, 0.09], rod: [0.009, 0.016], apart: 0.031, thick: 0.03 } as const
/** The roof falls toward the back. Somebody can stand below it, and the poles are thick enough and so close that nobody looks down through it. */
const ROOF = { back: { a: 1.08, b: -0.47, up: 1.68 }, front: { a: 1.17, b: 1.13, up: 2.22 }, foot: -0.4, post: [0.055, 0.046], beam: 0.045, pole: [0.045, 0.036], poles: 18, half: 1.22, beyond: 0.24 } as const
const ENDS = [-1, 1] as const

const bench = (at: Built): { readonly log: FallenWood; readonly legs: readonly FallenWood[] } => ({
  log: pole(at([-BENCH.half, 0], BENCH.up - BENCH.half * TRODDEN.along), at([BENCH.half, 0], BENCH.up + BENCH.half * TRODDEN.along), ...BENCH.r, { moss: 0.3, skin: 'flaked' }),
  legs: ENDS.map((a) => pole(at([a * LEG.a, 0], LEG.foot), at([a * LEG.a, 0], LEG.top), LEG.r, LEG.r * 0.96, { moss: 0.5 })),
})

const trodden = (at: Built): Solid => {
  const { up, across, along, half, from, to, thick } = TRODDEN
  const middle = (from + to) / 2
  return {
    center: at([0, middle], up + across * middle - thick / 2), half: vec3(half, thick / 2, ((to - from) / 2) * Math.hypot(1, across)),
    rotation: rolled(pitched(facing(HIDE), -Math.atan(across)), Math.atan(along)), part: 'floor', material: 'planks', only: 'player',
  }
}

/** Poles on top of each other, held by stakes. */
const wall = (at: Built, random: Random): readonly FallenWood[] => {
  const { b, half, foot, top, r, apart, uneven, stakes, stake } = WALL
  const poles = Array.from({ length: Math.round((top - foot) / apart) + 1 }, (_, n) => {
    const [up, turned] = [foot + n * apart, n % 2 ? 1 : -1]
    const end = (side: number): Place => [turned * side * (half + between(random, -uneven, uneven)), b]
    return crookedPole(at(end(-1), up), at(end(1), up), [r * 1.06, r * 0.96], 0.006, random, { moss: random() * 0.6, ...(n % 4 === 1 ? { skin: 'smooth' } : {}) })
  })
  const behind = b - r - stake
  return [...poles, ...stakes.map((a) => crookedPole(at([a, behind], foot - 0.35), at([a, behind], top + between(random, 0.04, 0.12)), [stake, stake * 0.8], 0.008, random, { skin: 'bare' }))]
}

/** Thin sticks, woven in and out between the stakes. They are only a picture: a board stops people and things in their place. */
const screen = (at: Built, random: Random): readonly FallenWood[] => {
  const { b, half, foot, top, stakes, stake, above, rod, apart } = SCREEN
  const step = (2 * half) / (stakes - 1)
  const upright = Array.from({ length: stakes }, (_, n) => {
    const a = -half + n * step
    return crookedPole(at([a, b], foot - 0.35), at([a, b], top + between(random, ...above)), stake, 0.006, random, { skin: 'bare' })
  })
  const woven = Array.from({ length: Math.floor((top - foot) / apart) }, (_, n) => {
    const [r, turned, sink] = [between(random, ...rod), n % 2 ? 1 : -1, between(random, -0.006, 0.006)]
    const [from, to] = [-half - between(random, 0.02, 0.12), half + between(random, 0.02, 0.12)]
    const count = 2 * (stakes - 1) + 2
    return wood(Array.from({ length: count + 1 }, (__, k) => {
      const a = from + ((to - from) * k) / count
      const wave = Math.cos(((clamp(a, -half, half) + half) / step) * Math.PI)
      const p = at([a, b + turned * wave * (stake[0] + r)], foot + n * apart + sink + between(random, -0.004, 0.004))
      return { ...p, r: r * (turned > 0 ? 1 - (0.5 * k) / count : 0.5 + (0.5 * k) / count) }
    }), { moss: 0, solid: false, ...(n % 3 === 0 ? { skin: 'smooth' } : {}) })
  })
  return [...upright, ...woven]
}

const roof = (at: Built, random: Random): readonly FallenWood[] => {
  const { back, front, foot, post, beam, pole: r, poles, half, beyond } = ROOF
  const slope = (front.up - back.up) / (front.b - back.b)
  const upAt = (b: number): number => back.up + (b - back.b) * slope + beam + r[0]
  const carries = [back, front].flatMap(({ a, b, up }) => [
    ...ENDS.map((end) => crookedPole(at([end * a, b], foot), at([end * a, b], up), post, 0.01, random, { skin: 'bare', moss: 0.35 })),
    crookedPole(at([-half, b], up), at([half, b], up), [beam, beam * 0.85], 0.008, random, { moss: 0.3 }),
  ])
  const laid = Array.from({ length: poles }, (_, n) => {
    const a = ((n + 0.5) / poles - 0.5) * 2 * half
    const [b0, b1] = [back.b - beyond + between(random, -0.08, 0.05), front.b + beyond + between(random, -0.05, 0.1)]
    const thick = n % 2 ? r : ([r[1], r[0]] as const)
    return crookedPole(at([a + between(random, -0.012, 0.012), b0], upAt(b0)), at([a + between(random, -0.012, 0.012), b1], upAt(b1)), thick, 0.007, random, { moss: random() * 0.7 })
  })
  return [...carries, ...laid]
}

const board = (at: Built): Solid => ({
  center: at([0, SCREEN.b], (SCREEN.foot - 0.1 + SCREEN.top) / 2), half: vec3(SCREEN.half, (SCREEN.top - SCREEN.foot + 0.1) / 2, SCREEN.thick), rotation: facing(HIDE), part: 'thing', material: 'planks',
})

export interface Den { readonly wood: readonly FallenWood[]; readonly solids: readonly Solid[]; readonly cuts: readonly CutFace[] }

export const buildHide = (at: Built, random: Random): Den => {
  const { log, legs } = bench(at)
  return {
    wood: [log, ...legs, ...wall(at, random), ...screen(at, random), ...roof(at, random)], solids: [trodden(at), board(at)],
    cuts: [cutOf(log, 'first', 0.7), cutOf(log, 'last', 0.85)],
  }
}
