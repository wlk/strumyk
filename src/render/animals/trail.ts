import * as THREE from 'three'
import type { Step } from './poses'

/**
 * Where a body was and how it was turned in the last picture. Feet stand on the ground of the picture, so what counts
 * for them is how far the body went in it, not in the simulation.
 */
export class Trail {
  private readonly at = new THREE.Vector3()
  private readonly faced = new THREE.Quaternion()
  private readonly back = new THREE.Quaternion()
  private readonly gone = new THREE.Vector3()
  private readonly ahead = new THREE.Vector3()
  private readonly step = { along: 0, aside: 0, rise: 0, turn: 0 }
  private isNew = true

  /**
   * How far the body went since the last time, as it sees it now: ahead, to its right, up, and radians turned to the left.
   * The first time it has not gone anywhere. The answer is the same object every time.
   */
  follow(position: THREE.Vector3, turned: THREE.Quaternion): Step {
    if (this.isNew) {
      this.at.copy(position)
      this.faced.copy(turned)
      this.isNew = false
    }
    const back = this.back.copy(turned).invert()
    const gone = this.gone.subVectors(position, this.at).applyQuaternion(back)
    // Where its nose pointed, seen from where it points now.
    const ahead = this.ahead.set(1, 0, 0).applyQuaternion(this.faced).applyQuaternion(back)
    this.at.copy(position)
    this.faced.copy(turned)
    this.step.along = gone.x
    this.step.aside = gone.z
    this.step.rise = gone.y
    this.step.turn = Math.atan2(ahead.z, ahead.x)
    return this.step
  }
}
