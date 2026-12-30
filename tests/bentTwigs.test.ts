import { describe, expect, it } from 'vitest'
import { levelDistance } from '../src/core/math'
import { BENDS, bentAside, BentTwigs, MOST_BENDS, yields, type Bend, type Mover } from '../src/sim/bentTwigs'
import { SPECIES } from '../src/world/treeSkeleton'
import { TREE_SHAPES } from '../src/world/treeShapes'

/** Twigs that give way to whoever walks through them, and swing back. */

const STEP = 1 / 60
const WALKS = 1.6
const TRUNK = { x: 0, z: 3 }
const [LOW, HIGH] = [0, 1.7]
const at = (x: number, z = 0, id = 0): Mover => ({ id, x, z, low: LOW, high: HIGH })
/** Where a place at the end of a twig is shown. */
const shown = (x: number, z: number, bends: readonly Bend[], y = 1.4) => {
  const moved = bentAside({ x, y, z }, TRUNK, bends)
  return { x: x + moved.x, z: z + moved.z, moved: Math.hypot(moved.x, moved.z) }
}
/** Somebody walks along x from `from` to `to`, and `look` sees every step. */
const walk = (twigs: BentTwigs, from: number, to: number, look: (x: number, bends: readonly Bend[]) => void = () => undefined, pace = WALKS): void => {
  const steps = Math.round(Math.abs(to - from) / (pace * STEP))
  for (let n = 0; n <= steps; n++) {
    const x = from + ((to - from) * n) / steps
    twigs.step(STEP, [at(x)])
    look(x, twigs.bendsAt(1))
  }
}

describe('twigs that give way', () => {
  it('are taken along by whoever walks into them, and never touch the face as long as they are ahead', () => {
    const twigs = new BentTwigs()
    walk(twigs, -4, -1)
    walk(twigs, -1, 3, (x, bends) => {
      for (const side of [-0.3, -0.1, 0, 0.1, 0.3]) for (const ahead of [0.05, 0.2, 0.4]) {
        const twig = shown(x + ahead, side, bends)
        expect(twig.x - x, `${ahead} m ahead, ${side} m aside`).toBeGreaterThan(ahead + 0.12)
        expect(Math.hypot(twig.x - x, twig.z)).toBeGreaterThan(0.27)
      }
    })
  })

  it('go past the face on one side, and so does nearly every rod that stands right in the way', () => {
    const rods = Array.from({ length: 80 }, (_, n) => ({ x: n * 0.37, z: (n - 39.5) * 0.01 }))
    const nearest = rods.map((rod) => {
      let least = Infinity
      walk(new BentTwigs(), rod.x - 3, rod.x + 1, (x, bends) => {
        const moved = bentAside({ ...rod, y: 1.5 }, rod, bends)
        least = Math.min(least, Math.hypot(rod.x + moved.x - x, rod.z + moved.z))
      })
      return least
    })
    // One in ten at most still comes close, because it stands exactly between the sides.
    expect(nearest.filter((least) => least < 0.15).length).toBeLessThan(rods.length / 10)
  })

  it('part to both sides, more so toward their trunk', () => {
    const twigs = new BentTwigs()
    walk(twigs, -3, 0)
    const bends = twigs.bendsAt(1)
    const [toTrunk, away] = [shown(0.1, 0.35, bends), shown(0.1, -0.6, bends)]
    expect(toTrunk.z).toBeGreaterThan(0.5)
    expect(away.z).toBeLessThan(-0.7)
    expect(shown(0.1, -0.05, bends).z).toBeGreaterThan(0)
  })

  it('stay as they are out of reach: further away, above the head and at the ankles', () => {
    const twigs = new BentTwigs()
    walk(twigs, -3, 0)
    const bends = twigs.bendsAt(1)
    expect(shown(BENDS.reach + 0.3, 0, bends).moved).toBe(0)
    expect(shown(0.3, BENDS.reach + 0.05, bends).moved).toBe(0)
    expect(shown(0.2, 0, bends, HIGH + 0.6).moved).toBe(0)
    expect(shown(0.2, 0, bends, 0.02).moved).toBeLessThan(0.05)
  })

  it('swing back over their rest place when somebody is past, and come to rest', () => {
    const twigs = new BentTwigs()
    walk(twigs, -3, 1.4)
    let [least, last] = [Infinity, 0]
    for (let n = 0; n < 3 / STEP; n++) {
      const x = 1.4 + n * STEP * WALKS
      twigs.step(STEP, [at(x)])
      const moved = shown(0.4, 0.1, twigs.bendsAt(1)).x - 0.4
      least = Math.min(least, moved)
      last = moved
    }
    expect(least).toBeLessThan(-0.03)
    expect(least).toBeGreaterThan(-0.25)
    expect(last).toBe(0)
  })

  it('hang together: neighbours move alike, and none passes another', () => {
    const twigs = new BentTwigs()
    walk(twigs, -3, 2, (x, bends) => {
      for (let n = 0; n < 40; n++) {
        const [px, pz] = [x - 1.2 + n * 0.06, ((n * 7) % 11) * 0.18 - 0.9]
        const here = shown(px, pz, bends)
        for (const [dx, dz] of [[0.02, 0], [0, 0.02]] as const) {
          const there = shown(px + dx, pz + dz, bends)
          const [mx, mz] = [there.x - here.x, there.z - here.z]
          expect(Math.hypot(mx - dx, mz - dz)).toBeLessThan(0.024)
          expect(mx * dx + mz * dz).toBeGreaterThan(0)
        }
      }
    })
  })

  it('stay bent around somebody who stands there, without trembling', () => {
    const twigs = new BentTwigs()
    walk(twigs, -3, 0)
    for (let n = 0; n < 3 / STEP; n++) twigs.step(STEP, [at(0)])
    const before = shown(0.3, 0.1, twigs.bendsAt(1))
    // Somebody who stands still creeps by a hair.
    for (let n = 0; n < 1 / STEP; n++) twigs.step(STEP, [at(0.0002 * Math.sin(n))])
    const after = shown(0.3, 0.1, twigs.bendsAt(1))
    expect(before.moved).toBeGreaterThan(0.2)
    expect(levelDistance(after, before)).toBeLessThan(0.002)
  })

  it('never jump, neither when somebody turns up among them nor when they turn round', () => {
    const twigs = new BentTwigs()
    let before = 0
    const check = (_: number, bends: readonly Bend[]): void => {
      const now = shown(0.2, 0.1, bends).x
      expect(Math.abs(now - before)).toBeLessThan(0.05)
      before = now
    }
    before = 0.2
    for (let n = 0; n < 30; n++) { twigs.step(STEP, [at(0)]); check(0, twigs.bendsAt(1)) }
    walk(twigs, 0, 1, check)
    walk(twigs, 1, -1, check)
  })

  it('let nobody drag them across the forest who is put somewhere else', () => {
    const twigs = new BentTwigs()
    walk(twigs, -3, 0)
    twigs.step(STEP, [at(40)])
    expect(shown(20, 0, twigs.bendsAt(0.5)).moved).toBe(0)
    expect(twigs.bendsAt(0.5).every(({ x }) => x < 0.1 || x > 39.9)).toBe(true)
  })

  it('bend around everybody in a room, and never at more places than the shader knows', () => {
    const twigs = new BentTwigs()
    for (let n = 0; n < 6 / STEP; n++) {
      twigs.step(STEP, [0, 1, 2, 3].map((id) => at(n * STEP * 4, id * 5, id)))
      expect(twigs.bendsAt(1).length).toBeLessThanOrEqual(MOST_BENDS)
      if (n > 0) expect(twigs.bendsAt(1).filter(({ parts }) => parts > 0).length).toBe(4)
    }
    // Three of them leave the room.
    for (let n = 0; n < 2; n++) twigs.step(STEP, [at(100)])
    expect(twigs.bendsAt(1).filter(({ parts }) => parts > 0).length).toBe(1)
  })

  it('yield more the finer they are, and thick wood not at all', () => {
    expect(yields(0)).toBe(0)
    expect(yields(1)).toBe(1)
    expect(yields(0.4)).toBeGreaterThan(yields(0.2))
  })
})

describe('how freely wood moves', () => {
  it.each(SPECIES.map(({ name }, n) => [name, n] as const))('goes on without a break where a branch of a %s leaves its parent', (_, species) => {
    for (const { branches, twigs } of TREE_SHAPES[species]!) {
      const pieces = branches.flatMap(({ nodes, level }) => nodes.slice(1).map((b, n) => ({ level, a: nodes[n]!, b, from: nodes[n]!.gives ?? 0, to: b.gives ?? 0 })))
      /** How far the wood of a lower level gives way at a place on it. */
      const freedomAt = (p: { readonly x: number; readonly y: number; readonly z: number }, level: number): number | null => {
        let best = { away: 0.004, gives: null as number | null }
        for (const { a, b, from, to, level: own } of pieces) {
          if (own >= level) continue
          const way = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }
          const t = Math.min(1, Math.max(0, ((p.x - a.x) * way.x + (p.y - a.y) * way.y + (p.z - a.z) * way.z) / Math.max(1e-9, way.x ** 2 + way.y ** 2 + way.z ** 2)))
          const away = Math.hypot(p.x - a.x - way.x * t, p.y - a.y - way.y * t, p.z - a.z - way.z * t)
          if (away < best.away) best = { away, gives: from + (to - from) * t }
        }
        return best.gives
      }
      // Stubs of dead limbs are above everybody's head.
      const known = branches.filter(({ level, nodes }) => level > 0 && nodes[0]!.gives !== undefined).slice(0, 80).flatMap(({ nodes: [first], level }) => {
        const parent = freedomAt(first!, level)
        return parent === null ? [] : [Math.abs(parent - first!.gives!)]
      })
      expect(known.length).toBeGreaterThan(3)
      // Two limbs may touch by chance: one in twenty belongs to somebody else.
      expect(known.toSorted((a, b) => a - b)[Math.floor(known.length * 0.95)]!).toBeLessThan(0.06)
      for (const { from } of twigs.slice(0, 50)) expect(from.gives).toBeGreaterThan(0.3)
    }
  })

  it('makes rods bend aside for a walker, as thin stems let them through, and trunks stand', () => {
    const chest = (name: string): number => {
      const { stems: [stem] } = TREE_SHAPES[SPECIES.findIndex((species) => species.name === name)]![0]!
      return yields(stem!.find(({ y }) => y > 1.1)!.gives!)
    }
    for (const rod of ['hazel', 'sapling', 'dogwood', 'elder', 'hawthorn']) expect(chest(rod), rod).toBeGreaterThan(0.9)
    for (const trunk of ['oak', 'beech', 'hornbeam', 'crooked']) expect(chest(trunk), trunk).toBe(0)
    // Nothing leaves the ground.
    for (const [shape] of TREE_SHAPES) for (const [foot] of shape!.stems) expect(foot!.gives).toBe(0)
  })
})
