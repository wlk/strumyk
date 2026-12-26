import { describe, expect, it } from 'vitest'
import { Forest } from '../src/sim/forest'
import { createLayout } from '../src/world/layout'
import { SPECIES } from '../src/world/treeSkeleton'

const trees = createLayout(7).trees
const calm = { treeWetTarget: 0, treeSnowTarget: 0, rainRate: 0, snowRate: 0, settling: false }
const wet = { ...calm, treeWetTarget: 1, settling: true }
const snowy = { ...calm, treeSnowTarget: 1, settling: true }
const settled = (climate: typeof calm) => {
  const forest = new Forest(trees)
  for (let i = 0; i < 100; i++) forest.update(0.1, climate)
  return forest
}
const thin = trees.find((t) => SPECIES[t.species]!.name === 'sapling')!.id
const thick = trees.find((t) => SPECIES[t.species]!.name === 'oak')!.id

describe('Forest', () => {
  it('shaken trees sway and come to rest', () => {
    const forest = settled(calm)
    forest.shake(thin, 1, 1, 0)
    let widest = 0
    for (let i = 0; i < 60; i++) { forest.update(1 / 60, calm); widest = Math.max(widest, Math.abs(forest.motion(thin).swayX)) }
    expect(widest).toBeGreaterThan(0.05)
    for (let i = 0; i < 900; i++) forest.update(1 / 60, calm)
    expect(Math.abs(forest.motion(thin).swayX)).toBeLessThan(0.002)
    expect(forest.motion(thin).jitter).toBeLessThan(0.01)
  })

  it('thin trees move more than thick ones', () => {
    const widest = (id: number) => {
      const forest = settled(calm)
      forest.shake(id, 1, 1, 0)
      let w = 0
      for (let i = 0; i < 90; i++) { forest.update(1 / 60, calm); w = Math.max(w, Math.abs(forest.motion(id).swayX)) }
      return w
    }
    expect(widest(thin)).toBeGreaterThan(widest(thick) * 1.5)
  })

  it('releases water when wet, snow in winter and nothing when dry', () => {
    expect(settled(wet).shake(thick, 1, 1, 0)).toMatchObject({ snow: 0 })
    expect(settled(wet).shake(thick, 1, 1, 0).drops).toBeGreaterThan(0.4)
    expect(settled(snowy).shake(thick, 1, 1, 0).snow).toBeGreaterThan(0.4)
    expect(settled(calm).shake(thick, 1, 1, 0)).toEqual({ drops: 0, snow: 0 })
  })

  it('only the shaken tree loses its load', () => {
    const forest = settled(snowy)
    const other = forest.load(thin).snow
    forest.shake(thick, 1, 1, 0)
    expect(forest.load(thick).snow).toBeLessThan(0.6)
    expect(forest.load(thin).snow).toBe(other)
  })

  it('ignores unknown trees', () => {
    expect(settled(wet).shake(99999, 1, 1, 0)).toEqual({ drops: 0, snow: 0 })
  })
})
