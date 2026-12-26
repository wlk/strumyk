import * as THREE from 'three'
import { ease } from '../../core/math'
import { disposeOwn } from './ownGeometry'
import type { Joint } from './shells'

/** Values of a joint: pitch lifts the front, turn looks to the left, roll tips to the right side; size. */
const VALUES = 4
/** How fast joints follow, per second. */
const FOLLOW = 24

/** A body on joints. A pose sets where they should be; they follow softly, so that no change is a jump. */
export class Puppet {
  readonly mesh: THREE.SkinnedMesh
  /** Metres that the whole body is lifted. */
  lift = 0
  /** Layers of fur in the picture; the shadow needs only the body. */
  layers = 1
  private readonly bones: readonly THREE.Bone[]
  private readonly numbers: ReadonlyMap<string, number>
  private readonly wanted: Float32Array
  private readonly now: Float32Array
  private readonly rootHeight: number
  /** Size of the parts that hang on each joint: no two animals have the same head or ears. */
  private readonly natural: readonly number[]
  private isNew = true

  constructor(private readonly geometry: THREE.InstancedBufferGeometry, material: THREE.Material, joints: readonly Joint[], sizes: Readonly<Record<string, number>> = {}) {
    this.natural = joints.map(({ name }) => sizes[name] ?? 1)
    this.numbers = new Map(joints.map(({ name }, n) => [name, n]))
    this.wanted = new Float32Array(joints.length * VALUES)
    this.now = new Float32Array(joints.length * VALUES)
    this.bones = joints.map(() => new THREE.Bone())
    joints.forEach(({ at, parent }, n) => {
      const from = parent === null ? [0, 0, 0] : joints[this.numbers.get(parent)!]!.at
      this.bones[n]!.position.set(at[0] - from[0]!, at[1] - from[1]!, (at[2] ?? 0) - (from[2] ?? 0))
      if (parent !== null) this.bones[this.numbers.get(parent)!]!.add(this.bones[n]!)
    })
    this.rootHeight = this.bones[0]!.position.y
    this.mesh = new THREE.SkinnedMesh(geometry, material)
    this.mesh.add(this.bones[0]!)
    this.mesh.updateMatrixWorld(true)
    this.mesh.bind(new THREE.Skeleton([...this.bones]))
    this.mesh.castShadow = this.mesh.receiveShadow = true
    // There are few of them, and the bounds of a moving body cost more than they save.
    this.mesh.frustumCulled = false
    this.mesh.onBeforeRender = () => { geometry.instanceCount = this.layers }
    this.mesh.onBeforeShadow = () => { geometry.instanceCount = 1 }
  }

  /** Back to the resting body: call it before a new pose is set. */
  rest(): void {
    this.lift = 0
    this.wanted.fill(0)
    this.natural.forEach((size, n) => { this.wanted[n * VALUES + VALUES - 1] = size })
  }

  /** Radians. */
  bend(joint: string, pitch: number, turn = 0, roll = 0): void {
    const at = this.numbers.get(joint)! * VALUES
    this.wanted[at] = pitch
    this.wanted[at + 1] = turn
    this.wanted[at + 2] = roll
  }

  /** 0 hides everything that hangs on the joint. */
  resize(joint: string, size: number): void {
    const n = this.numbers.get(joint)!
    this.wanted[n * VALUES + VALUES - 1] = Math.max(0.001, size * this.natural[n]!)
  }

  /** `isQuick` for joints that move faster than they could follow, such as beating wings. */
  settle(dt: number, isQuick: (joint: string) => boolean): void {
    const share = this.isNew ? 1 : ease(FOLLOW, dt)
    this.isNew = false
    for (const [name, n] of this.numbers) {
      const quick = isQuick(name)
      for (let v = 0; v < VALUES; v++) {
        const at = n * VALUES + v
        this.now[at]! += (this.wanted[at]! - this.now[at]!) * (quick && v < 3 ? 1 : share)
      }
      const [bone, at] = [this.bones[n]!, n * VALUES]
      bone.rotation.set(this.now[at + 2]!, this.now[at + 1]!, this.now[at]!)
      bone.scale.setScalar(this.now[at + 3]!)
    }
    const root = this.bones[0]!
    root.position.y += (this.rootHeight + this.lift - root.position.y) * share
  }

  /** The material belongs to others. */
  dispose(): void {
    this.mesh.skeleton.dispose()
    disposeOwn(this.geometry)
  }
}
