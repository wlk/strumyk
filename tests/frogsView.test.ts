import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { createRandom } from '../src/core/random'
import { FrogsView, type Bank } from '../src/render/frogs/frogsView'
import { Creature, traitsOf } from '../src/sim/frogs/frog'

/** The ground is drawn a little higher here than the simulation has it, and loose leaves lie on it. */
const DRAWN = 0.03
const LEAVES = 0.006
const EYE = new THREE.Vector3(0, 1.6, 4)

const setUp = () => {
  let arrivals = 1
  let pressed = false
  const bank: Bank = {
    cell: 0.1,
    heightAt: () => DRAWN,
    addRing: () => undefined,
    get arrivals() { return arrivals },
    flatten: () => {
      const lies = !pressed
      pressed = true
      return lies ? LEAVES : 0
    },
  }
  const view = new FrogsView(bank)
  const frog = new Creature(1, 'moorFrog', 'moorFrog', true, traitsOf(createRandom(2), true))
  frog.begin('sits')
  const draw = (): number => {
    view.update([frog], 1, 1 / 60, EYE)
    return view.group.children.at(-1)!.position.y
  }
  return { draw, moreLeaves: () => { arrivals++ } }
}

describe('frogs in the picture', () => {
  it('sit on the ground as it is drawn from the first picture on', () => {
    expect(setUp().draw()).toBeCloseTo(DRAWN + LEAVES, 4)
  })

  it('stay on their leaves when more of them come into reach', () => {
    const { draw, moreLeaves } = setUp()
    draw()
    moreLeaves()
    for (let n = 0; n < 60; n++) draw()
    expect(draw()).toBeCloseTo(DRAWN + LEAVES, 4)
  })
})
