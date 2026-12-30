import * as THREE from 'three'
import { LAYERS } from './layers'

/** So much more than the picture is in its mirror image, in both directions: waves turn the view a little. */
const WIDER = 1.17
/** What reaches down into the water is drawn so far below the level of the mirror, metres: further away the stream lies lower. */
const BELOW = 0.8
/** Pixels of the mirror image for every pixel along a side of the cube that shows the water to somebody who walks: its whole width covers more than one side of the cube. */
const PIXELS = { wide: 5, samples: 4 } as const
/** Where the level is looked at: from here on in front of the eyes, every so many metres, so many times. */
const LOOKS = { from: 4, every: 4.5, times: 9 } as const
/** The mirror follows the level of the stream within about so many seconds. */
const LAG = 0.8
const NEAR = 0.2

const [PLANE, NORMAL, CORNER, MIDDLE] = [new THREE.Plane(), new THREE.Vector3(), new THREE.Vector4(), new THREE.Vector3()]
const [RIGHT, UP, BACK] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]

/** Turns `camera` into the one below the water that sees what the water at this level shows to `eyes`. */
export const mirrorInto = (camera: THREE.PerspectiveCamera, eyes: THREE.PerspectiveCamera, level: number): void => {
  eyes.matrixWorld.extractBasis(RIGHT, UP, BACK)
  camera.position.copy(eyes.position).setY(2 * level - eyes.position.y)
  // Upside down, or it would be a view that no camera has: a mirror swaps left and right.
  camera.up.set(UP.x, -UP.y, UP.z)
  camera.lookAt(MIDDLE.set(camera.position.x - BACK.x, camera.position.y + BACK.y, camera.position.z - BACK.z))
  camera.updateMatrixWorld()
  camera.near = NEAR
  camera.far = eyes.far
  camera.aspect = eyes.aspect
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(eyes.fov / 2)) * WIDER))
  camera.updateProjectionMatrix()
  beginAt(camera, level - BELOW)
}

/** Nothing below this height is in the picture any more: the front of what the camera sees becomes a level plane (Lengyel, 2005). */
const beginAt = (camera: THREE.PerspectiveCamera, height: number): void => {
  PLANE.setComponents(0, 1, 0, -height).applyMatrix4(camera.matrixWorldInverse)
  const { elements: e } = camera.projectionMatrix
  const { x, y, z } = NORMAL.copy(PLANE.normal)
  CORNER.set((Math.sign(x) + e[8]!) / e[0]!, (Math.sign(y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!)
  const stretch = 2 / (x * CORNER.x + y * CORNER.y + z * CORNER.z + PLANE.constant * CORNER.w)
  e[2] = x * stretch
  e[6] = y * stretch
  e[10] = z * stretch + 1
  e[14] = PLANE.constant * stretch
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}

/** The water as far as its level matters. */
export interface Levels {
  /** Null where it is dry. */
  surfaceAt(x: number): number | null
  widthAt(x: number): number
}

/** The height of the water in front of the eyes, metres. Wide water counts more, and so does what is near: there one sees what it mirrors. `along`: how much the view goes down the stream, -1..1. */
export const levelAhead = ({ surfaceAt, widthAt }: Levels, eye: { readonly x: number }, along: number): number | null => {
  let [sum, weights] = [0, 0]
  for (let n = 0; n < LOOKS.times; n++) {
    const away = LOOKS.from + n * LOOKS.every
    const x = eye.x + along * away
    const surface = surfaceAt(x)
    if (surface === null) continue
    const weight = widthAt(x) ** 2 / away
    sum += surface * weight
    weights += weight
  }
  return weights > 0 ? sum / weights : null
}

/**
 * The mirror image in the water for a camera that flies above it: the forest once more, seen from as far below the water as the
 * camera is above it. For somebody who walks a cube of pictures from a place near them will do, one side after the other. For a
 * camera that covers six metres in a second that place is behind it before the cube is complete: the water changed its colour at once
 * whenever a new one was ready.
 */
export class StillMirror {
  readonly target: THREE.WebGLRenderTarget
  /** From the forest into the mirror image, -1..1. */
  readonly view = new THREE.Matrix4()
  private readonly camera = new THREE.PerspectiveCamera()
  private level: number | null = null

  constructor(private readonly size: number) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: PIXELS.samples,
    })
    this.camera.layers.enable(LAYERS.simple)
  }

  /** `level`: that of the water ahead, or null where there is none. After a jump the mirror is there at once. */
  settle(level: number | null, dt: number, hasJumped: boolean): void {
    if (level === null) return
    this.level = this.level === null || hasJumped ? level : level + (this.level - level) * Math.exp(-dt / LAG)
  }

  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eyes: THREE.PerspectiveCamera): void {
    if (this.level === null) return
    const wide = Math.round(this.size * PIXELS.wide * Math.min(1, Math.sqrt(eyes.aspect)))
    this.target.setSize(wide, Math.max(1, Math.round(wide / eyes.aspect)))
    mirrorInto(this.camera, eyes, this.level)
    this.view.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
    renderer.setRenderTarget(this.target)
    renderer.render(scene, this.camera)
    renderer.setRenderTarget(null)
  }

  /** Nobody flies any more. The image is given back until somebody does: some fifty megabytes, which a phone needs for other things. */
  rest(): void {
    if (this.level === null) return
    this.level = null
    this.target.dispose()
  }

  dispose(): void { this.target.dispose() }
}
