import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { itemGeometry } from '../src/render/objects'
import { poseFor, type Portrait } from '../src/render/portraitPose'
import { ITEM_SHAPES } from '../src/world/itemShapes'
import { VARIANTS, type ItemKind } from '../src/world/kinds'

const KINDS = Object.keys(VARIANTS) as readonly ItemKind[]
/** Every shape there is, and the smallest and biggest scale that things come in. */
const ALL = KINDS.flatMap((kind) => ITEM_SHAPES[kind].flatMap((shape, variant) => [0.5, 2].map((scale) => ({ kind, variant, scale, shape }))))

/** Where the corners of a thing are in its picture: -1..1 from the left and from the bottom, and from the front to the back. */
const cornersIn = ({ turn, middle, projection }: Portrait, geometry: THREE.BufferGeometry, scale: number): readonly THREE.Vector3[] => {
  const position = geometry.getAttribute('position')
  return Array.from({ length: position.count }, (_, n) =>
    new THREE.Vector3().fromBufferAttribute(position, n).multiplyScalar(scale).applyQuaternion(turn).add(middle).applyMatrix4(projection))
}
const extent = (values: readonly number[]): readonly [number, number] => [Math.min(...values), Math.max(...values)]

describe('the picture of a thing in the backpack', () => {
  it('shows all of it, as big as it fits and in the middle, whatever its shape and size', () => {
    for (const { kind, variant, scale, shape } of ALL) {
      const geometry = itemGeometry({ kind, variant }, shape)
      const corners = cornersIn(poseFor(kind, geometry, scale), geometry, scale)
      const [[left, right], [bottom, top], [front, back]] = (['x', 'y', 'z'] as const).map((axis) => extent(corners.map((corner) => corner[axis])))
      const name = `${kind} ${variant} × ${scale}`
      expect(Math.max(right! - left!, top! - bottom!), name).toBeGreaterThan(1.8)
      expect(Math.max(-left!, right!, -bottom!, top!), name).toBeLessThan(1)
      expect(Math.abs(left! + right!), name).toBeLessThan(0.01)
      expect(Math.abs(bottom! + top!), name).toBeLessThan(0.01)
      // Neither the lens nor the end of the view cuts a piece off.
      expect(front!, name).toBeGreaterThan(-1)
      expect(back!, name).toBeLessThan(1)
    }
  })

  it('shows long things from the lower left to the upper right, with the near end in front', () => {
    for (const kind of ['stick', 'branch', 'log', 'shovel'] as const) {
      const shape = ITEM_SHAPES[kind][0]!
      const { turn } = poseFor(kind, itemGeometry({ kind, variant: 0 }, shape), 1)
      const along = new THREE.Vector3(1, 0, 0).applyQuaternion(turn)
      // The blade of the shovel points down, as it hangs in a shed.
      const up = kind === 'shovel' ? along.negate() : along
      expect(up.x, kind).toBeGreaterThan(0.2)
      expect(up.y, kind).toBeGreaterThan(0.2)
    }
  })
})
