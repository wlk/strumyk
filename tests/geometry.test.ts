import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { atRest, ballOf, changing, fixedInPlace, geometryOf, manyOf, square, squares } from '../src/render/geometry'

describe('a mesh out of its numbers', () => {
  it('uses a buffer as it is, and makes one out of a list', () => {
    const position = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
    const geometry = geometryOf({ position: [position, 3], aTone: [[0.5, 0.25, 1], 1] })
    expect(geometry.getAttribute('position').array).toBe(position)
    expect(geometry.getAttribute('aTone').array).toEqual(new Float32Array([0.5, 0.25, 1]))
    expect([geometry.getAttribute('position').count, geometry.getAttribute('aTone').count]).toEqual([3, 3])
    expect(geometry.getIndex()).toBeNull()
  })

  it('takes bytes for shares, and the numbers of joints for what they are', () => {
    const geometry = geometryOf({ aRock: [new Uint8Array([255, 0, 0, 51]), 4], skinIndex: [new Uint16Array([7, 0, 0, 0]), 4] })
    expect(geometry.getAttribute('aRock').getX(0)).toBe(1)
    expect(geometry.getAttribute('aRock').getW(0)).toBeCloseTo(0.2)
    expect(geometry.getAttribute('skinIndex').getX(0)).toBe(7)
  })

  it('has triangles of its own', () => {
    const index = new Uint32Array([0, 1, 2])
    const position = Array.from({ length: 9 }, () => 0)
    expect(geometryOf({ position: [position, 3] }, index).getIndex()!.array).toBe(index)
    expect([...geometryOf({ position: [position, 3] }, [2, 1, 0]).getIndex()!.array]).toEqual([2, 1, 0])
  })
})

describe('what is fixed in place', () => {
  it('stays where it was put, and is not worked out again for every picture', () => {
    const [scene, stone] = [new THREE.Scene(), new THREE.Mesh()]
    stone.position.set(1, 2, 3)
    scene.add(fixedInPlace(stone))
    const where = (): readonly number[] => { scene.updateMatrixWorld(); return new THREE.Vector3().setFromMatrixPosition(stone.matrixWorld).toArray() }
    expect(where()).toEqual([1, 2, 3])
    stone.position.set(9, 9, 9)
    expect(where()).toEqual([1, 2, 3])
  })
})

describe('squares', () => {
  it('are two triangles each, which turn the same way', () => {
    expect([...squares(2)]).toEqual([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
  })
})

describe('a ball', () => {
  it('has no corner twice, reaches as far as it is told, and turns its light outward', () => {
    const geometry = ballOf(2, (x) => (x > 0 ? 2 : 1))
    const [position, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')]
    const corners = Array.from({ length: position.count }, (_, n) => [position.getX(n), position.getY(n), position.getZ(n)] as const)
    expect(new Set(corners.map((corner) => corner.map((v) => v.toFixed(3)).join())).size).toBe(corners.length)
    for (const [n, [x, y, z]] of corners.entries()) {
      expect(Math.hypot(x, y, z)).toBeCloseTo(x > 0 ? 2 : 1, 5)
      expect(x * normal.getX(n) + y * normal.getY(n) + z * normal.getZ(n)).toBeGreaterThan(0)
    }
  })
})

describe('one shape, drawn many times', () => {
  it('shares the buffers of the shape, and has numbers of its own for each', () => {
    const [shape, aPlace] = [square(2), changing(5, 4)]
    const geometry = manyOf(shape, { aPlace }, 3)
    expect(geometry.getAttribute('position')).toBe(shape.getAttribute('position'))
    expect(geometry.getIndex()).toBe(shape.getIndex())
    expect(geometry.getAttribute('aPlace')).toBe(aPlace)
    expect(aPlace.count).toBe(5)
    expect(geometry.instanceCount).toBe(3)
  })

  it('is not to be seen before somebody says how many there are', () => {
    expect(manyOf(square(), {}).instanceCount).toBe(0)
  })
})

describe('whatever never moves', () => {
  it('does not shake, and has as much snow as the ground around it', () => {
    expect([...atRest(2)]).toEqual([0, 0, 0, -1, 0, 0, 0, -1])
  })
})
