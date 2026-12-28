import { describe, expect, it } from 'vitest'
import { barkOf, BARKS } from '../src/render/barks'
import { layerIndex, LAYERS } from '../src/render/surfaces'
import { SPECIES, speciesIndex } from '../src/world/treeSkeleton'

const speciesOf = (name: string) => SPECIES[speciesIndex(name)]!
const barksOf = (name: string): ReadonlySet<number> => new Set(Array.from({ length: 40 }, (_, id) => barkOf(speciesOf(name), id)))

describe('barks', () => {
  it('are known for every species, and for none that does not exist', () => {
    expect(Object.keys(BARKS).toSorted()).toEqual(SPECIES.map(({ name }) => name).toSorted())
  })

  it('differ from tree to tree', () => {
    for (const name of ['oak', 'alder', 'lime', 'hornbeam', 'pole']) expect(barksOf(name).size).toBeGreaterThan(1)
  })

  it('are smooth on every beech', () => {
    for (const { name } of SPECIES.filter((species) => /beech/i.test(species.name))) expect(barksOf(name)).toEqual(new Set([layerIndex('bark_smooth')]))
  })

  it('are all in the forest, except that of wood that lies', () => {
    const used = new Set(Object.values(BARKS).flat())
    expect(LAYERS.filter((layer) => layer.startsWith('bark_') && !used.has(layer))).toEqual(['bark_flaked'])
  })
})
