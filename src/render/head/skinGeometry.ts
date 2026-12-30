import * as THREE from 'three'
import { clamp } from '../../core/math'
import { FACES, type Face } from '../../player/face'
import { BONES, EYE, type Bone } from '../../player/skeleton'
import { hairAt, HAIR_THICK } from './hairline'
import { loadHeads, type Heads } from './headData'
import { neckShare } from './headShape'
import { subdivision } from './subdivision'

/** The skin of everybody's head, ready to be drawn. */
export interface Skins {
  /** Made when it is asked for the first time, and never given back: there are few faces, and most rooms see only some of them. */
  readonly of: (face: Face) => THREE.BufferGeometry
}

/** From the point between the eyes to the place in the upright body. */
const placed = (corners: Float32Array): Float32Array => corners.map((v, i) => (i % 3 === 0 ? v : i % 3 === 1 ? v + EYE.y : v - EYE.ahead))

/** The mean of the faces around each corner; large ones count more. */
const normalsOf = (position: Float32Array, quads: Uint16Array): Float32Array => {
  const normal = new Float32Array(position.length)
  for (let i = 0; i < quads.length; i += 4) {
    const [a, b, c, d] = [quads[i]! * 3, quads[i + 1]! * 3, quads[i + 2]! * 3, quads[i + 3]! * 3]
    // The diagonals of a face span it.
    const ux = position[c]! - position[a]!, uy = position[c + 1]! - position[a + 1]!, uz = position[c + 2]! - position[a + 2]!
    const vx = position[d]! - position[b]!, vy = position[d + 1]! - position[b + 1]!, vz = position[d + 2]! - position[b + 2]!
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
    for (let n = 0; n < 4; n++) { const corner = quads[i + n]! * 3; normal[corner]! += x; normal[corner + 1]! += y; normal[corner + 2]! += z }
  }
  for (let i = 0; i < normal.length; i += 3) {
    const l = Math.hypot(normal[i]!, normal[i + 1]!, normal[i + 2]!) || 1
    normal[i]! /= l; normal[i + 1]! /= l; normal[i + 2]! /= l
  }
  return normal
}

const trianglesOf = (quads: Uint16Array): Uint16Array =>
  Uint16Array.from({ length: (quads.length / 4) * 6 }, (_, i) => quads[Math.floor(i / 6) * 4 + [0, 1, 2, 0, 2, 3][i % 6]!]!)

/** The bones that a corner follows, the same for all faces: lids turn around the eyes, everything else goes with head and neck. */
const bonesOf = (common: Float32Array, lid: Float32Array): readonly [bones: Uint16Array, shares: Float32Array] => {
  const numberOf = (bone: Bone): number => BONES.indexOf(bone)
  const [neck, head, left, right] = [numberOf('neck'), numberOf('head'), numberOf('left:lid'), numberOf('right:lid')]
  const count = common.length / 3
  const [bones, shares] = [new Uint16Array(count * 4), new Float32Array(count * 4)]
  for (let n = 0; n < count; n++) {
    const [x, y, z] = [common[n * 3]!, common[n * 3 + 1]!, common[n * 3 + 2]!]
    const closes = Math.min(1, lid[n]! / 255)
    const share = closes > 0 ? 1 - closes : neckShare(y, z)
    bones.set(closes > 0 ? [x > 0 ? right : left, head] : [neck, head], n * 4)
    shares.set([1 - share, share], n * 4)
  }
  return [bones, shares]
}

/** `rest`: the same place on the head that all have in common. Patterns are painted on that one, and fit every face. */
export const createSkins = ({ quads, marks, common, people }: Heads): Skins => {
  const finer = subdivision(quads, common.length / 3)
  const fine = (mark: Uint8Array): Float32Array => finer.apply(Float32Array.from(mark), 1)
  const rest = placed(finer.apply(common, 3))
  const [lid, edge, lip, light, ear] = [marks.lid, marks.edge, marks.lip, marks.light, marks.ear].map(fine) as [Float32Array, Float32Array, Float32Array, Float32Array, Float32Array]
  const hair = Float32Array.from(lid, (_, n) => hairAt(Math.abs(rest[n * 3]!), rest[n * 3 + 1]! - EYE.y, -rest[n * 3 + 2]!) * (1 - Math.min(1, ear[n]! / 128)))
  const [bones, shares] = bonesOf(rest, lid)
  const byte = (v: number): number => clamp(Math.round(v), 0, 255)
  const shared = {
    aRest: new THREE.BufferAttribute(rest, 3),
    aMarks: new THREE.BufferAttribute(Uint8Array.from({ length: edge.length * 4 }, (_, i) => byte([edge, lip, light, ear][i % 4]![i >> 2]!)), 4, true),
    aHair: new THREE.BufferAttribute(hair, 1),
    skinIndex: new THREE.BufferAttribute(bones, 4),
    skinWeight: new THREE.BufferAttribute(shares, 4),
  }
  const index = new THREE.BufferAttribute(trianglesOf(finer.quads), 1)

  const made = new Map<Face, THREE.BufferGeometry>()
  const make = (face: Face): THREE.BufferGeometry => {
    const position = placed(finer.apply(people[FACES.indexOf(face)] ?? common, 3))
    const normal = normalsOf(position, finer.quads)
    // Hair is a little thicker than the skin that it grows on.
    const raised = position.map((v, i) => v + normal[i]! * HAIR_THICK * hair[Math.floor(i / 3)]!)
    const geometry = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(shared)) geometry.setAttribute(name, attribute)
    geometry.setAttribute('position', new THREE.BufferAttribute(raised, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normalsOf(raised, finer.quads), 3))
    geometry.setIndex(index)
    made.set(face, geometry)
    return geometry
  }
  return { of: (face) => made.get(face) ?? make(face) }
}

let loading: Promise<Skins> | null = null
/** The heads are the same for every view of the game: they are loaded once. What failed is tried again the next time. */
export const loadSkins = (): Promise<Skins> => {
  loading ??= loadHeads().then(createSkins).catch((error: unknown) => { loading = null; throw error })
  return loading
}
