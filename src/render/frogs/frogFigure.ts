import * as THREE from 'three'
import type { Point } from '../animals/shells'
import { ARM, JOINTS, LEG, TRUNK } from './frogBody'
import { PIECES, STANCES, type Stance } from './frogPoses'

/** Number of a bone in `JOINTS`. */
const BONE = { hips: 0, chest: 1, head: 2, throat: 3, sacRight: 4, sacLeft: 5, limbs: 6 } as const
const SIDE = LEG.pieces.length + ARM.pieces.length
const ACROSS = new THREE.Vector3(0, 0, 1)
const UPWARD = new THREE.Vector3(0, 1, 0)

const vectorOf = ([x, y, z = 0]: Point): THREE.Vector3 => new THREE.Vector3(x, y, z)
const between = (from: Point, to: Point): THREE.Vector3 => vectorOf(to).sub(vectorOf(from))
const mirror = ([x, y, z = 0]: Point): Point => [x, y, -z]

/** Where the parts hang on those that carry them, in the stretched body. */
const HANGS = {
  chest: between(TRUNK.hips, TRUNK.chest), head: between(TRUNK.chest, TRUNK.head), throat: between(TRUNK.head, TRUNK.throat),
  sacs: [between(TRUNK.head, TRUNK.sac), between(TRUNK.head, mirror(TRUNK.sac))],
  legs: [between(TRUNK.hips, LEG.root), between(TRUNK.hips, mirror(LEG.root))], arms: [between(TRUNK.chest, ARM.root), between(TRUNK.chest, mirror(ARM.root))],
} as const

/** One frog on its bones. A stance says where they should be, and they follow softly. */
export class FrogFigure {
  readonly mesh: THREE.SkinnedMesh
  /** Radians that the head is turned to the left. */
  headTurn = 0
  /** How far the throat and the sacs beside the mouth are blown up, as parts of their full size. */
  throat = 1
  sacs = 0
  private readonly bones: readonly THREE.Bone[] = JOINTS.map(() => new THREE.Bone())
  private readonly trunk: number[] = [...STANCES.sit.trunk]
  private readonly limbs: readonly THREE.Quaternion[] = STANCES.sit.limbs.map((turn) => turn.clone())
  private readonly wanted = new THREE.Quaternion()
  private readonly bend = new THREE.Quaternion()

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material) {
    this.mesh = new THREE.SkinnedMesh(geometry, material)
    this.bones.forEach((bone, n) => bone.position.copy(vectorOf(JOINTS[n]!.at)))
    this.mesh.add(...this.bones)
    this.mesh.updateMatrixWorld(true)
    this.mesh.bind(new THREE.Skeleton([...this.bones]))
    this.mesh.receiveShadow = true
    // There are few of them, and the bounds of a moving body cost more than they save.
    this.mesh.frustumCulled = false
  }

  /** Moves so far, 0..1, toward the stance that lies `share` of the way from one to another. */
  toward(from: Stance, to: Stance, share: number, much: number): void {
    for (let n = 0; n < this.trunk.length; n++) {
      const goal = from.trunk[n]! + (to.trunk[n]! - from.trunk[n]!) * share
      this.trunk[n]! += (goal - this.trunk[n]!) * much
    }
    for (let n = 0; n < PIECES; n++) this.limbs[n]!.slerp(this.wanted.slerpQuaternions(from.limbs[n]!, to.limbs[n]!, share), much)
  }

  /** Puts all bones where the stance wants them, from the hips outward. */
  settle(): void {
    const { bones } = this
    const [lift, hipsUp, chestUp, headUp] = this.trunk as [number, number, number, number]
    const [hips, chest, head] = [bones[BONE.hips]!, bones[BONE.chest]!, bones[BONE.head]!]
    hips.position.set(TRUNK.hips[0], lift, 0)
    hips.quaternion.setFromAxisAngle(ACROSS, hipsUp)
    this.hang(chest, hips, HANGS.chest)
    chest.quaternion.setFromAxisAngle(ACROSS, hipsUp + chestUp)
    this.hang(head, chest, HANGS.head)
    head.quaternion.setFromAxisAngle(UPWARD, this.headTurn).multiply(this.bend.setFromAxisAngle(ACROSS, hipsUp + chestUp + headUp))
    this.blowUp(bones[BONE.throat]!, head, HANGS.throat, this.throat)
    for (const n of [0, 1] as const) {
      this.blowUp(bones[BONE.sacRight + n]!, head, HANGS.sacs[n], this.sacs)
      const first = n * SIDE
      this.reach(first, hips, HANGS.legs[n], LEG.pieces)
      this.reach(first + LEG.pieces.length, chest, HANGS.arms[n], ARM.pieces)
    }
  }

  private hang(bone: THREE.Bone, on: THREE.Bone, at: THREE.Vector3): void {
    bone.position.copy(at).applyQuaternion(on.quaternion).add(on.position)
  }

  private blowUp(bone: THREE.Bone, head: THREE.Bone, at: THREE.Vector3, size: number): void {
    this.hang(bone, head, at)
    bone.quaternion.copy(head.quaternion)
    bone.scale.setScalar(Math.max(0.001, size))
  }

  /** The pieces of a limb one after the other: each begins where the last one ends. */
  private reach(first: number, on: THREE.Bone, at: THREE.Vector3, pieces: readonly (readonly [name: string, long: number])[]): void {
    for (let n = 0; n < pieces.length; n++) {
      const bone = this.bones[BONE.limbs + first + n]!
      if (n === 0) this.hang(bone, on, at)
      else {
        const before = this.bones[BONE.limbs + first + n - 1]!
        bone.position.set(-pieces[n - 1]![1], 0, 0).applyQuaternion(before.quaternion).add(before.position)
      }
      bone.quaternion.copy(this.limbs[first + n]!)
    }
  }

  /** The material belongs to others, and so do the points of the body. */
  dispose(): void { this.mesh.skeleton.dispose() }
}
