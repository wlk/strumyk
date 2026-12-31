import * as THREE from 'three'

/** Something upright is a stack of cylinders: heights above its foot and radius, metres. */
export type Storey = readonly [from: number, to: number, radius: number]
/** How far somebody may move (metres) and turn (radians) until lists are made anew: until then everything counts as inside that could come in. */
export interface Room { readonly moved: number; readonly turned: number }
/** `lean`: radians. `more`: metres by which it is larger than its storeys say. */
export interface Stance { readonly scale?: number; readonly lean?: number; readonly more?: number }

/** Left, right, below, above, and right in front of the eyes. */
const SIDES = 5
const ALL_SIDES = (1 << SIDES) - 1
const AT = new THREE.Vector3()

/** How far up the picture reaches one metre ahead of the eyes, metres. `fov`: degrees from its lower to its upper edge. */
const upOf = (fov: number): number => Math.tan(THREE.MathUtils.degToRad(fov / 2))

/**
 * What is inside of the edges of the picture. three.js asks that for every mesh, but all trees of a kind are one mesh, and so are all rocks of a
 * shape: without this, those behind the player cost as much as those in front.
 */
export class Edges {
  /** For every side the direction that looks into the picture. All of them pass through the eyes. */
  private readonly inward = Array.from({ length: SIDES }, () => new THREE.Vector3())
  private readonly eye = new THREE.Vector3(Infinity, 0, 0)
  private readonly turn = new THREE.Quaternion()
  private readonly wide = new THREE.Vector2()
  private readonly cos: number
  private readonly sin: number

  constructor(private readonly room: Room) {
    this.cos = Math.cos(room.turned)
    this.sin = Math.sin(room.turned)
  }

  /** Returns whether the camera has left the room that was left for it: then all lists have to be made anew. */
  follow(camera: THREE.PerspectiveCamera): boolean {
    if (this.holds(camera)) return false
    this.look(camera)
    return true
  }

  /** Whether the camera is still in the room that was left for it. */
  holds({ position, quaternion, fov, aspect }: THREE.PerspectiveCamera): boolean {
    const { eye, turn, room, wide } = this
    const up = upOf(fov)
    return eye.distanceTo(position) < room.moved && turn.angleTo(quaternion) < room.turned && wide.x === up * aspect && wide.y === up
  }

  /** From now on it is about the picture of this camera. */
  look({ position, quaternion, fov, aspect }: THREE.PerspectiveCamera): void {
    const { eye, turn, wide, inward } = this
    const up = upOf(fov)
    const side = up * aspect
    eye.copy(position)
    turn.copy(quaternion)
    wide.set(side, up)
    inward[0]!.set(1, 0, -side)
    inward[1]!.set(-1, 0, -side)
    inward[2]!.set(0, 1, -up)
    inward[3]!.set(0, -1, -up)
    inward[4]!.set(0, 0, -1)
    for (const direction of inward) direction.normalize().applyQuaternion(quaternion)
  }

  /**
   * Whether any part of something with its foot at this place may be in the picture: it is outside if each of its storeys lies beyond one of the
   * edges. Of all storeys at once that would be asked too much: of a tree behind the eyes the foot is below the upper edge, and the crown ahead of them.
   */
  mayShow(x: number, y: number, z: number, storeys: readonly Storey[], { scale = 1, lean = 0, more = 0 }: Stance = {}): boolean {
    const { eye, room } = this
    const [tilt, spare] = [Math.sin(lean), more + room.moved]
    for (const [from, to, radius] of storeys) {
      const reach = (radius + to * tilt) * scale
      const low = this.sidesOf(x - eye.x, y + from * scale - eye.y, z - eye.z, reach, tilt, spare)
      if (low === ALL_SIDES || (low | this.sidesOf(x - eye.x, y + to * scale - eye.y, z - eye.z, reach, tilt, spare)) === ALL_SIDES) return true
    }
    return false
  }

  /** Whether any part of a ball may be in the picture. */
  mayShowBall(x: number, y: number, z: number, radius: number): boolean {
    const { room, inward, eye } = this
    AT.set(x, y, z).sub(eye)
    const spare = radius + room.moved + room.turned * (AT.length() + radius)
    for (const side of inward) if (side.dot(AT) + spare <= 0) return false
    return true
  }

  /** Whether any part of a box may be in the picture. `turned`: from the box into the world; `middle` and `half` of its sides, metres. */
  mayShowBox(turned: THREE.Matrix4, middle: THREE.Vector3, half: THREE.Vector3): boolean {
    const { elements: e } = turned
    const { room, inward, eye } = this
    AT.copy(middle).applyMatrix4(turned).sub(eye)
    const spare = room.moved + room.turned * (AT.length() + half.length())
    for (const { x, y, z } of inward) {
      const reach = Math.abs(x * e[0]! + y * e[1]! + z * e[2]!) * half.x + Math.abs(x * e[4]! + y * e[5]! + z * e[6]!) * half.y + Math.abs(x * e[8]! + y * e[9]! + z * e[10]!) * half.z
      if (x * AT.x + y * AT.y + z * AT.z + reach + spare <= 0) return false
    }
    return true
  }

  /** On the inner side of which edges a part of this level disc is, or may be after the eyes have turned: one bit for each. */
  private sidesOf(x: number, y: number, z: number, radius: number, tilt: number, spare: number): number {
    const { cos, sin, room, inward } = this
    const away = x * x + y * y + z * z
    let sides = 0
    for (let n = 0; n < SIDES; n++) {
      const side = inward[n]!
      const into = side.x * x + side.y * y + side.z * z
      const along = Math.sqrt(Math.max(0, away - into * into))
      // Seen from above a disc is wide, and from the side flat.
      const width = Math.min(1, Math.hypot(side.x, side.z) + room.turned + tilt)
      if (into * cos + along * sin + radius * width + spare > 0) sides |= 1 << n
    }
    return sides
  }
}
