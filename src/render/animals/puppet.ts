import * as THREE from 'three'
import { ease, lerp } from '../../core/math'
import { disposeOwn } from './ownGeometry'
import type { Joint } from './shells'

/** Values of a joint: pitch lifts the front, turn looks to the left, roll tips to the right side; size; metres that it is moved ahead. */
const VALUES = 5
const [SIZE, AHEAD] = [3, 4]
/** How fast joints follow, per second. */
const FOLLOW = 24
/** However it stretches, no part of a body is further from its first joint than this, compared with the furthest one at rest. */
const STRETCHED = 1.3

/** Whether the picture shows an animal is judged by this ball: with all of its fur it is as dear as a tree, also behind the eyes. */
const ballAround = (geometry: THREE.BufferGeometry, middle: THREE.Vector3): THREE.Sphere => {
  const position = geometry.getAttribute('position')
  let reach = 0
  for (let n = 0; n < position.count; n++) reach = Math.max(reach, Math.hypot(position.getX(n) - middle.x, position.getY(n) - middle.y, position.getZ(n) - middle.z))
  return new THREE.Sphere(middle.clone(), reach * STRETCHED)
}

/** A body on joints. A pose sets where they should be; they follow softly, so that no change is a jump. */
export class Puppet {
  readonly mesh: THREE.SkinnedMesh
  /** Metres that the whole body is lifted. */
  lift = 0
  /** Layers of fur in the picture; the shadow needs only the body. */
  layers = 1
  /** 0..1: how much of `lift` is taken over at once, as `keepUp` does it for a joint. */
  snap = 0
  private readonly bones: readonly THREE.Bone[]
  private readonly numbers: ReadonlyMap<string, number>
  private readonly wanted: Float32Array
  private readonly now: Float32Array
  /** For every joint, 0..1: how much of what it is told it takes over at once. */
  private readonly taken: Float32Array
  private readonly rootHeight: number
  /** How far every joint is ahead of the one that carries it, at rest. */
  private readonly ahead: readonly number[]
  /** Size of the parts that hang on each joint: no two animals have the same head or ears. */
  private readonly natural: readonly number[]
  private isNew = true

  constructor(private readonly geometry: THREE.InstancedBufferGeometry, material: THREE.Material, joints: readonly Joint[], sizes: Readonly<Record<string, number>> = {}) {
    this.natural = joints.map(({ name }) => sizes[name] ?? 1)
    this.numbers = new Map(joints.map(({ name }, n) => [name, n]))
    this.wanted = new Float32Array(joints.length * VALUES)
    this.now = new Float32Array(joints.length * VALUES)
    this.taken = new Float32Array(joints.length)
    this.bones = joints.map(() => new THREE.Bone())
    joints.forEach(({ at, parent }, n) => {
      const from = parent === null ? [0, 0, 0] : joints[this.numbers.get(parent)!]!.at
      this.bones[n]!.position.set(at[0] - from[0]!, at[1] - from[1]!, (at[2] ?? 0) - (from[2] ?? 0))
      if (parent !== null) this.bones[this.numbers.get(parent)!]!.add(this.bones[n]!)
    })
    this.rootHeight = this.bones[0]!.position.y
    this.ahead = this.bones.map(({ position }) => position.x)
    this.mesh = new THREE.SkinnedMesh(geometry, material)
    this.mesh.add(this.bones[0]!)
    this.mesh.updateMatrixWorld(true)
    this.mesh.bind(new THREE.Skeleton([...this.bones]))
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.boundingSphere = ballAround(geometry, this.bones[0]!.position)
    this.mesh.onBeforeRender = () => { geometry.instanceCount = this.layers }
    this.mesh.onBeforeShadow = () => { geometry.instanceCount = 1 }
  }

  /** Back to the resting body: call it before a new pose is set. */
  rest(): void {
    this.lift = 0
    this.snap = 0
    this.taken.fill(0)
    this.wanted.fill(0)
    this.natural.forEach((size, n) => { this.wanted[n * VALUES + SIZE] = size })
  }

  /** Radians. */
  bend(joint: string, pitch: number, turn = 0, roll = 0): void {
    const at = this.numbers.get(joint)! * VALUES
    this.wanted[at] = pitch
    this.wanted[at + 1] = turn
    this.wanted[at + 2] = roll
  }

  /** The same, but only for a `share` of the way from what the joint was told before, 0..1. */
  mix(joint: string, share: number, pitch: number, turn = 0, roll = 0): void {
    const at = this.numbers.get(joint)! * VALUES
    this.wanted[at]! += (pitch - this.wanted[at]!) * share
    this.wanted[at + 1]! += (turn - this.wanted[at + 1]!) * share
    this.wanted[at + 2]! += (roll - this.wanted[at + 2]!) * share
  }

  /** Bends a joint further than it was told, radians. */
  add(joint: string, pitch: number, roll: number, turn = 0): void {
    const at = this.numbers.get(joint)! * VALUES
    this.wanted[at]! += pitch
    this.wanted[at + 1]! += turn
    this.wanted[at + 2]! += roll
  }

  /** What a joint was told: writes it into `into`, as bones turn. */
  told(joint: string, into: THREE.Euler): THREE.Euler {
    const at = this.numbers.get(joint)! * VALUES
    return into.set(this.wanted[at + 2]!, this.wanted[at + 1]!, this.wanted[at]!)
  }

  /** 0 hides everything that hangs on the joint. */
  resize(joint: string, size: number): void {
    const n = this.numbers.get(joint)!
    this.wanted[n * VALUES + SIZE] = Math.max(0.001, size * this.natural[n]!)
  }

  /** Moves a joint ahead of where it is at rest, as a shoulder blade glides over the ribs. Metres of the body. */
  slide(joint: string, ahead: number): void {
    this.wanted[this.numbers.get(joint)! * VALUES + AHEAD] = ahead
  }

  /**
   * A joint whose pose moves smoothly by itself, such as a leg that is bent to reach its foot, would only lag behind
   * by following softly as well: it takes over this share of what it is told at once, 0..1. Its size always follows softly.
   */
  keepUp(joint: string, share: number): void {
    this.taken[this.numbers.get(joint)!] = share
  }

  /** `isQuick` for joints that move faster than they could follow, such as beating wings. */
  settle(dt: number, isQuick: (joint: string) => boolean): void {
    const soft = this.isNew ? 1 : ease(FOLLOW, dt)
    this.isNew = false
    for (const [name, n] of this.numbers) {
      const share = isQuick(name) ? 1 : lerp(soft, 1, this.taken[n]!)
      for (let v = 0; v < VALUES; v++) {
        const at = n * VALUES + v
        this.now[at]! += (this.wanted[at]! - this.now[at]!) * (v === SIZE ? soft : share)
      }
      const [bone, at] = [this.bones[n]!, n * VALUES]
      bone.rotation.set(this.now[at + 2]!, this.now[at + 1]!, this.now[at]!)
      bone.scale.setScalar(this.now[at + SIZE]!)
      bone.position.x = this.ahead[n]! + this.now[at + AHEAD]!
    }
    const root = this.bones[0]!
    root.position.y += (this.rootHeight + this.lift - root.position.y) * lerp(soft, 1, this.snap)
  }

  /** The material belongs to others. */
  dispose(): void {
    this.mesh.skeleton.dispose()
    disposeOwn(this.geometry)
  }
}
