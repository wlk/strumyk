import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { levelAhead, mirrorInto, StillMirror } from '../src/render/stillMirror'

const LEVEL = 2.4
const eyesAt = (x: number, y: number, z: number, yaw: number, pitch: number): THREE.PerspectiveCamera => {
  const eyes = new THREE.PerspectiveCamera(58, 16 / 9, 0.08, 190)
  eyes.rotation.set(pitch, yaw, 0, 'YXZ')
  eyes.position.set(x, y, z)
  eyes.updateMatrixWorld()
  return eyes
}
const EYES = [eyesAt(0, 8, 0, Math.PI / 2, -0.2), eyesAt(610, 5.5, 3, -1.4, -0.31), eyesAt(-200, 12, -4, 0.7, 0.05)]
/** Where the mirror image of something meets the water, for these eyes. */
const onWater = ({ position: eye }: THREE.Camera, thing: THREE.Vector3): THREE.Vector3 => {
  const below = eye.clone().setY(2 * LEVEL - eye.y)
  return below.lerp(thing, (LEVEL - below.y) / (thing.y - below.y))
}
/** Something in front of these eyes, above the water. */
const thingBefore = (eyes: THREE.Camera, away: number, aside: number, height: number): THREE.Vector3 => {
  const { yaw } = { yaw: eyes.rotation.y }
  return new THREE.Vector3(eyes.position.x - Math.sin(yaw) * away + Math.cos(yaw) * aside, LEVEL + height, eyes.position.z - Math.cos(yaw) * away - Math.sin(yaw) * aside)
}

describe('what the water shows to a camera above it', () => {
  it('is seen where the mirror image of a thing meets the water', () => {
    for (const eyes of EYES) for (const [away, aside, height] of [[20, 0, 3], [35, 8, 11], [28, -9, 0.4]] as const) {
      const camera = new THREE.PerspectiveCamera()
      mirrorInto(camera, eyes, LEVEL)
      const thing = thingBefore(eyes, away, aside, height)
      const [image, water] = [thing.clone().project(camera), onWater(eyes, thing).project(camera)]
      expect(image.x).toBeCloseTo(water.x, 4)
      expect(image.y).toBeCloseTo(water.y, 4)
      expect(Math.abs(image.z)).toBeLessThan(1)
    }
  })

  it('covers a little more than the picture, so that waves do not look past its edge', () => {
    const [eyes] = EYES
    const camera = new THREE.PerspectiveCamera()
    mirrorInto(camera, eyes!, LEVEL)
    // Water in the corners of the picture.
    for (const x of [-1, 1]) {
      const corner = new THREE.Vector3(x, -1, 0.5).unproject(eyes!)
      const toward = corner.sub(eyes!.position)
      const water = eyes!.position.clone().addScaledVector(toward, (LEVEL - eyes!.position.y) / toward.y).project(camera)
      expect(Math.abs(water.x)).toBeLessThan(0.95)
      expect(Math.abs(water.x)).toBeGreaterThan(0.75)
      expect(Math.abs(water.y)).toBeLessThan(0.95)
    }
  })

  it('leaves out what lies on the bed', () => {
    const [eyes] = EYES
    const camera = new THREE.PerspectiveCamera()
    mirrorInto(camera, eyes!, LEVEL)
    const depthOf = (height: number): number => thingBefore(eyes!, 15, 1, height).project(camera).z
    expect(depthOf(-2.5)).toBeLessThan(-1)
    expect(depthOf(1)).toBeGreaterThan(-1)
  })
})

describe('the level of that mirror', () => {
  const lake = { surfaceAt: () => 1.5, widthAt: () => 9 }

  it('is that of the water ahead', () => { expect(levelAhead(lake, { x: 0 }, 1)).toBeCloseTo(1.5) })

  it('belongs to wide water rather than to the brook behind it', () => {
    const pond = { surfaceAt: (x: number) => (x > -20 ? 3 : 5), widthAt: (x: number) => (x > -20 ? 8 : 0.8) }
    expect(levelAhead(pond, { x: 0 }, -1)).toBeLessThan(3.2)
  })

  it('is unknown where there is no water', () => { expect(levelAhead({ ...lake, surfaceAt: () => null }, { x: 0 }, 1)).toBeNull() })
})

describe('the mirror image after a flight', () => {
  it('is given back, because on a phone it takes as much room as half of the forest', () => {
    const [still, freed] = [new StillMirror(256), vi.fn()]
    still.target.addEventListener('dispose', freed)
    // Nobody has flown yet.
    still.rest()
    expect(freed).not.toHaveBeenCalled()
    still.settle(2, 0.1, true)
    still.rest()
    still.rest()
    expect(freed).toHaveBeenCalledOnce()
  })
})
