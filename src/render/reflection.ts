import * as THREE from 'three'

/** The layer of what only the water sees: the camera of the player passes it by, and it casts no shadow. */
export const MIRROR_LAYER = 1

/**
 * Surroundings of the water as a cube map, refreshed one face per call so the cost is spread
 * over many frames. The mirror image only has to be roughly right on moving water.
 */
export class Reflection {
  private readonly cube: THREE.CubeCamera
  private face = 0
  private readonly next = new THREE.Vector3()

  constructor(renderer: THREE.WebGLRenderer, private readonly target: THREE.WebGLCubeRenderTarget, private readonly center: THREE.Vector3) {
    this.cube = new THREE.CubeCamera(0.15, 160, target)
    this.cube.coordinateSystem = renderer.coordinateSystem
    this.cube.updateCoordinateSystem()
    this.cube.layers.enable(MIRROR_LAYER)
  }

  /** Go on with the next face, or, for the first picture of a place, make the whole mirror image at once. */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, wanted: THREE.Vector3, hidden: readonly THREE.Object3D[], whole = false): void {
    const visible = hidden.map((object) => object.visible)
    hidden.forEach((object) => { object.visible = false })
    const shadows = renderer.shadowMap.needsUpdate
    renderer.shadowMap.needsUpdate = false
    if (whole) this.face = 0
    do this.renderFace(renderer, scene, wanted)
    while (whole && this.face !== 0)
    renderer.shadowMap.needsUpdate = shadows
    hidden.forEach((object, i) => { object.visible = visible[i]! })
  }

  private renderFace(renderer: THREE.WebGLRenderer, scene: THREE.Scene, wanted: THREE.Vector3): void {
    if (this.face === 0) {
      this.next.copy(wanted)
      this.cube.position.copy(wanted)
      this.cube.updateMatrixWorld(true)
    }
    // Looking down is never mirrored by water.
    if (this.face === 3) this.face++
    this.target.texture.generateMipmaps = this.face === 5
    renderer.setRenderTarget(this.target, this.face)
    renderer.render(scene, this.cube.children[this.face] as THREE.PerspectiveCamera)
    renderer.setRenderTarget(null)
    this.face = (this.face + 1) % 6
    if (this.face === 0) this.center.copy(this.next)
  }
}
