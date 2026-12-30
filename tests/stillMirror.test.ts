import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { mirrorInto, StillMirror, surfaceAhead, type Floor } from '../src/render/stillMirror'

const LEVEL = 2.4
/** Nothing of the bed, on level water. */
const FLOOR: Floor = { height: LEVEL - 0.1, slope: 0 }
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
      mirrorInto(camera, eyes, LEVEL, FLOOR)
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
    mirrorInto(camera, eyes!, LEVEL, FLOOR)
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
    mirrorInto(camera, eyes!, LEVEL, FLOOR)
    const depthOf = (height: number, floor = FLOOR): number => {
      mirrorInto(camera, eyes!, LEVEL, floor)
      return thingBefore(eyes!, 15, 1, height).project(camera).z
    }
    // A stone just below the surface would stand between the water and the trees that it mirrors.
    expect(depthOf(-0.3)).toBeLessThan(-1)
    expect(depthOf(0.1)).toBeGreaterThan(-1)
    // These eyes look against the axis, where the stream comes from: there it lies higher.
    expect(depthOf(0.5, { ...FLOOR, slope: -0.1 })).toBeLessThan(-1)
    expect(depthOf(2, { ...FLOOR, slope: -0.1 })).toBeGreaterThan(-1)
  })

  it('hides what is far away behind what is near, also for eyes just above water that comes down to them over steps', () => {
    const camera = new THREE.PerspectiveCamera()
    for (const above of [0.1, 0.25, 0.46, 0.9, 1.64, 6]) for (const below of [0.1, 0.4, 0.8]) for (const pitch of [-0.15, -0.3, -0.7]) {
      const eyes = eyesAt(0, LEVEL + above, 0, 0, pitch)
      const floor = { height: LEVEL - below, slope: 0 }
      mirrorInto(camera, eyes, LEVEL, floor)
      // Up from below the water, where the eyes look down.
      const places = [1, 2, 4, 8, 15, 40, 90, 180].map((away) => new THREE.Vector3(0, Math.sin(-pitch), -Math.cos(pitch)).multiplyScalar(away).add(camera.position))
      const depths = places.map((place) => place.clone().project(camera).z)
      expect(depths, `${above} m above water that is ${below} m deep`).toEqual(depths.toSorted((a, b) => a - b))
      places.forEach(({ y }, n) => expect(depths[n]! > -1, `${y - floor.height} m above the floor`).toBe(y > floor.height))
      expect(depths.at(-1)).toBeLessThan(1)
    }
  })

  it('is drawn only as far up as there can be water: up to the horizon', () => {
    const camera = new THREE.PerspectiveCamera()
    const shareFor = (pitch: number, roll = 0): number => {
      const eyes = eyesAt(0, 8, 0, 1, pitch)
      eyes.rotation.z = roll
      eyes.updateMatrixWorld()
      return mirrorInto(camera, eyes, LEVEL, FLOOR)
    }
    const level = shareFor(0)
    expect(level).toBeGreaterThan(0.5)
    expect(level).toBeLessThan(0.6)
    expect(shareFor(-0.25)).toBeGreaterThan(level + 0.1)
    expect(shareFor(-1.2)).toBe(1)
    expect(shareFor(0, 0.2)).toBeGreaterThan(level + 0.05)
    // Eyes that look at the sky see no water at all.
    expect(shareFor(0.9)).toBe(0)
    // Water at the lower edge of the picture lies at the lower edge of the mirror image, whatever is left out above.
    for (const pitch of [0, -0.4]) {
      const eyes = eyesAt(0, 8, 0, 1, pitch)
      mirrorInto(camera, eyes, LEVEL, FLOOR)
      const toward = new THREE.Vector3(0, -1, 0.5).unproject(eyes).sub(eyes.position)
      const { y } = eyes.position.clone().addScaledVector(toward, (LEVEL - eyes.position.y) / toward.y).project(camera)
      expect(y).toBeLessThan(-0.7)
      expect(y).toBeGreaterThan(-1)
    }
  })
})

describe('where things in the mirror image are', () => {
  /** Draws nothing, but knows how large the picture is. */
  const renderer = (width = 1920, height = 1080): THREE.WebGLRenderer => ({
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(width, height), setRenderTarget: () => undefined, render: () => undefined,
  }) as unknown as THREE.WebGLRenderer
  const stillOf = (eyes: THREE.PerspectiveCamera, level = LEVEL): StillMirror => {
    const still = new StillMirror({ share: 0.5, most: 1920 })
    still.settle({ level, floor: { ...FLOOR, height: level - 0.1 } }, 0, true)
    still.update(renderer(), new THREE.Scene(), eyes)
    return still
  }

  it('can be told from its picture: which way, and with the depth how far', () => {
    for (const eyes of EYES) {
      const { view, back, eye } = stillOf(eyes)
      for (const [away, aside, height] of [[24, 1, 2], [35, 8, 9], [28, -9, 0.4]] as const) {
        const thing = thingBefore(eyes, away, aside, height)
        const seen = thing.clone().sub(eye).applyMatrix4(view)
        for (const share of [seen.x, seen.y, seen.z]) {
          expect(share).toBeGreaterThan(0)
          expect(share).toBeLessThan(1)
        }
        const found = seen.clone().applyMatrix4(back).add(eye)
        expect(found.distanceTo(thing)).toBeLessThan(0.02)
      }
    }
  })

  it('is as fine as its share of the picture, but not beyond what the graphics card can bear', () => {
    const still = stillOf(EYES[1]!)
    const widthFor = (width: number, height: number): number => {
      still.update(renderer(width, height), new THREE.Scene(), EYES[1]!)
      return still.target.width
    }
    expect(widthFor(1920, 1080)).toBeGreaterThan(960)
    expect(widthFor(1920, 1080)).toBeLessThan(1200)
    expect(widthFor(7680, 4320)).toBe(1920)
  })

  it('takes no more memory on a phone that is held upright than on one held sideways', () => {
    const still = new StillMirror({ share: 0.5, most: 800 })
    still.settle({ level: LEVEL, floor: FLOOR }, 0, true)
    const pixelsFor = (width: number, height: number): number => {
      still.update(renderer(width, height), new THREE.Scene(), EYES[1]!)
      return still.target.width * still.target.height
    }
    expect(pixelsFor(829, 1688)).toBeLessThan(pixelsFor(1688, 829) * 1.01)
  })

  it('is out of date for eyes that have turned or moved on', () => {
    const still = stillOf(eyesAt(0, 8, 0, 1, -0.2))
    expect(still.ageFor(eyesAt(0, 8, 0, 1, -0.2))).toBeCloseTo(0, 3)
    expect(still.ageFor(eyesAt(0.1, 8, 0, 1.01, -0.2))).toBeLessThan(0.5)
    expect(still.ageFor(eyesAt(0, 8, 0, 1.2, -0.2))).toBeGreaterThan(1)
    expect(still.ageFor(eyesAt(3, 8, 0, 1, -0.2))).toBeGreaterThan(1)
    expect(new StillMirror({ share: 0.5, most: 1920 }).ageFor(EYES[0]!)).toBeGreaterThan(1)
  })
})

describe('the water that is mirrored in', () => {
  const EYE = { x: 0, y: 6 }
  const lake = { surfaceAt: () => 1.5, widthAt: () => 9 }
  const under = ({ height, slope }: Floor, x: number): number => height + slope * x

  it('has the level of the water ahead', () => { expect(surfaceAhead(lake, EYE, 1).level).toBeCloseTo(1.5) })

  it('is wide water rather than the brook behind it', () => {
    const pond = { surfaceAt: (x: number) => (x > -20 ? 3 : 5), widthAt: (x: number) => (x > -20 ? 8 : 0.8) }
    expect(surfaceAhead(pond, EYE, -1).level).toBeLessThan(3.2)
  })

  it('is what the eyes see: not what lies behind the next step, higher than they are', () => {
    const steps = { surfaceAt: (x: number) => (x > -10 ? 0 : 2), widthAt: () => 2 }
    expect(surfaceAhead(steps, { x: 0, y: 1.6 }, -1).level).toBeCloseTo(0)
    // Whoever looks down on both sees more of the lower one than of the upper one.
    expect(surfaceAhead(steps, { x: 0, y: 5 }, -1).level).toBeGreaterThan(0.3)
    expect(surfaceAhead(steps, { x: 0, y: 5 }, -1).level).toBeLessThan(1)
  })

  it('may be a puddle at the feet where there is no stream', () => {
    const { level, floor } = surfaceAhead({ ...lake, surfaceAt: () => null }, EYE, 1)
    expect(level).toBeGreaterThan(4)
    expect(level).toBeLessThan(5)
    expect(under(floor, 0)).toBeLessThan(level)
  })

  it('shows nothing from just below its surface, so that sunken stones are not in it', () => {
    const { floor } = surfaceAhead(lake, EYE, 1)
    expect(under(floor, 0)).toBeGreaterThan(1.3)
    expect(under(floor, 40)).toBeLessThan(1.5)
  })

  it('falls with the stream, or the banks further down would be cut off', () => {
    const brook = { surfaceAt: (x: number) => 3 - x * 0.03 - (x > 20 ? 0.2 : 0), widthAt: () => 1 }
    for (const along of [1, -1]) {
      const { floor } = surfaceAhead(brook, EYE, along)
      for (let x = 4; x <= 40; x += 4) expect(under(floor, along * x), `${along * x} m away`).toBeLessThan(brook.surfaceAt(along * x) + 0.05)
    }
  })

  it('is never shown from far below the level: a waterfall ahead must not bring the bed into the mirror', () => {
    const fall = { surfaceAt: (x: number) => (x > 12 ? -4 : 2), widthAt: () => 2 }
    const { level, floor } = surfaceAhead(fall, EYE, 1)
    expect(under(floor, 0)).toBeGreaterThanOrEqual(level - 0.8)
  })
})
