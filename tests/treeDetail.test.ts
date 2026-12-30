import { describe, expect, it } from 'vitest'
import { GLSL_TREE_DETAIL, lastSeen, mostLeaves, phaseOf, REASSIGN_DISTANCE, VERSIONS, versionsAt, WOOD, type Version } from '../src/render/treeDetail'
import { shaderFunctions } from './shaderFunctions'

const NEAR = 20
/** Metres that somebody walks between two looks. */
const STEP = 0.1
const TALL = 24
interface Place { readonly x: number; readonly y: number }
interface Detail {
  readonly woodAt: (away: Place, height: number, phase: number, leafing: number) => number
  readonly cardSize: (away: Place, height: number, turn: number, season: number) => number
}
const all = Object.keys(VERSIONS) as Version[]
const forEyes = all.filter((version) => version !== 'mirrored')
const detail = Object.fromEntries(all.map((version) => [version, shaderFunctions<Detail>(GLSL_TREE_DETAIL, ['woodAt', 'cardSize'], { uNearTrees: NEAR, uVersion: VERSIONS[version] })])) as Record<Version, Detail>
/** From far away to the trunk. The second number is the way to its shadow. */
const walk = (from: number, to = 1): readonly Place[] => Array.from({ length: Math.round((from - to) / STEP) }, (_, n) => ({ x: from - n * STEP, y: from - n * STEP }))
const wood = (version: Version, away: Place, matters: number = WOOD.always, leafing = 0): number => detail[version].woodAt(away, TALL, phaseOf(1.3, matters), leafing)
const TURNS = Array.from({ length: 400 }, (_, n) => (n + 0.5) / 400)
/** How much of the sky all cards of a tree hide, compared with those of a tree close by. */
const hidden = (versions: readonly Version[], away: Place): number =>
  versions.reduce((sum, version) => sum + TURNS.reduce((area, turn) => area + detail[version].cardSize(away, TALL, turn, 1) ** 2, 0), 0) / TURNS.length

describe('a tree that one walks up to', () => {
  it('has its whole trunk at every distance: the next version is there before the last one goes', () => {
    for (const away of walk(lastSeen(TALL) - 13)) expect(Math.max(...forEyes.map((version) => wood(version, away))), `${away.x} m away`).toBeCloseTo(1, 6)
  })

  it('never changes at once', () => {
    const steps = walk(lastSeen(TALL) + 1)
    for (const matters of Object.values(WOOD)) for (const version of all) {
      const amounts = steps.map((away) => wood(version, away, matters))
      const jump = Math.max(...amounts.slice(1).map((amount, n) => Math.abs(amount - amounts[n]!)))
      expect(jump, `${version}, ${matters}`).toBeLessThan(0.3)
    }
    const shades = steps.map((away) => hidden(forEyes, away))
    expect(Math.max(...shades.slice(1).map((shade, n) => Math.abs(shade - shades[n]!)))).toBeLessThan(0.06)
  })

  it('looks as dense from afar as close by, with a small part of the leaves', () => {
    const shown = (away: number): number => TURNS.filter((turn) => forEyes.some((version) => detail[version].cardSize({ x: away, y: away }, TALL, turn, 1) > 0)).length / TURNS.length
    for (const away of [15, 30, 60, 100]) {
      expect(hidden(forEyes, { x: away, y: away }), `${away} m away`).toBeGreaterThan(0.75)
      expect(hidden(forEyes, { x: away, y: away }), `${away} m away`).toBeLessThan(1.25)
    }
    expect(shown(5)).toBe(1)
    expect(shown(60)).toBeLessThan(0.3)
  })

  it('has its twigs in bare seasons, some of them further away; behind leaves nobody sees those', () => {
    const at = (x: number): Place => ({ x, y: x })
    expect(wood('near', at(8), WOOD.others)).toBe(1)
    expect(wood('far', at(28), WOOD.twig)).toBeGreaterThan(1)
    expect(wood('far', at(28), WOOD.others)).toBe(0)
    expect(wood('far', at(28), WOOD.twig, 1)).toBe(0)
    expect(wood('near', at(8), WOOD.twig, 1)).toBe(1)
  })
})

describe('the lists of trees', () => {
  /** Distances of the foot and of the nearest part of the shadow. */
  const places = Array.from({ length: 130 }, (_, x) => [0, 0.4, 0.8, 1].map((part) => ({ x, y: x * part }))).flat()
  const shows = (version: Version, away: Place): boolean => wood(version, away) > 0 || detail[version].cardSize(away, TALL, 0, 1) > 0

  it('hold whatever may be seen until they are made anew', () => {
    for (const { x, y } of places) {
      const listed = versionsAt({ foot: x, nearest: y }, NEAR)
      for (const by of [-REASSIGN_DISTANCE, 0, REASSIGN_DISTANCE]) for (const version of all) {
        const away = { x: Math.max(0, x + by), y: Math.max(0, y + by) }
        if (shows(version, away)) expect(listed, `${version}, ${x} m away, shadow ${y}`).toContain(version)
      }
    }
  })

  it('hold a tree twice only where one version takes over from another', () => {
    const twice = places.filter(({ x, y }) => versionsAt({ foot: x, nearest: y }, NEAR).filter((version) => version !== 'mirrored').length > 1)
    expect(twice.length).toBeLessThan(places.length * 0.15)
  })

  it('have bushes in the water only close by', () => {
    expect(versionsAt({ foot: 10, nearest: 10 }, NEAR, true)).toContain('mirrored')
    expect(versionsAt({ foot: 30, nearest: 30 }, NEAR, true)).not.toContain('mirrored')
    expect(versionsAt({ foot: 30, nearest: 30 }, NEAR)).toContain('mirrored')
  })

  it('ask for all the leaves that a version may show', () => {
    for (const season of [1, 0.5, 0.1]) for (const version of all) for (const away of walk(lastSeen(TALL))) {
      const turn = mostLeaves(version, NEAR, season)
      if (turn < 1) expect(detail[version].cardSize(away, TALL, turn, Math.sqrt(season)), `${version}, ${away.x} m away`).toBe(0)
    }
  })
})
