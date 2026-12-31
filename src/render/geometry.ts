import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type Numbers = readonly number[] | Float32Array<ArrayBufferLike> | Uint8Array<ArrayBufferLike> | Uint16Array<ArrayBufferLike>
/** What the corners of a mesh have, by the name that the shader knows it by: the numbers of all corners one after the other, and how many belong to each. */
export type Corners = Readonly<Record<string, readonly [numbers: Numbers, each: number]>>

/** Buffers are used as they are, and bytes in them are shares: 255 is 1 in the shader. Lists become buffers. */
const attributeOf = (numbers: Numbers, each: number): THREE.BufferAttribute =>
  (ArrayBuffer.isView(numbers) ? new THREE.BufferAttribute(numbers, each, numbers instanceof Uint8Array) : new THREE.Float32BufferAttribute(numbers, each))

/** A mesh out of its numbers. `triangles` has three corners for each. Without it the corners themselves come in threes. */
export const geometryOf = (corners: Corners, triangles?: readonly number[] | Uint16Array<ArrayBufferLike> | Uint32Array<ArrayBufferLike>): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry()
  for (const [name, [numbers, each]] of Object.entries(corners)) geometry.setAttribute(name, attributeOf(numbers, each))
  if (triangles) geometry.setIndex(ArrayBuffer.isView(triangles) ? new THREE.BufferAttribute(triangles, 1) : triangles as number[])
  return geometry
}

/** The two triangles of each of so many squares whose four corners come one after the other, around the square. */
export const squares = (count: number): Uint32Array<ArrayBuffer> => {
  const index = new Uint32Array(count * 6)
  for (let n = 0; n < count; n++) index.set([n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3], n * 6)
  return index
}

/** A square around the origin that looks along +z, for shaders that find its light by themselves. */
export const square = (size = 1): THREE.BufferGeometry => new THREE.PlaneGeometry(size, size).deleteAttribute('normal')

/** A ball of triangles that share their corners: light runs smoothly over all of it, and there are far fewer of them. `reach`: how far the surface is from the middle in a direction. */
export const ballOf = (detail: number, reach: (x: number, y: number, z: number) => number): THREE.BufferGeometry => {
  const geometry = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv'), 1e-5)
  const position = geometry.getAttribute('position')
  for (let n = 0; n < position.count; n++) {
    const [x, y, z] = [position.getX(n), position.getY(n), position.getZ(n)]
    const far = reach(x, y, z)
    position.setXYZ(n, x * far, y * far, z * far)
  }
  geometry.computeVertexNormals()
  return geometry
}

/**
 * One corner that nobody ever sees, for a material that is needed later: the graphics card builds its program with all the others while the
 * game is loading. Otherwise the picture would stop when the first real mesh comes. It has a normal like that one, or the program is another.
 */
export const standIn = (material: THREE.Material): THREE.Mesh => {
  const mesh = new THREE.Mesh(geometryOf({ position: [[0, 0, 0], 3], normal: [[0, 1, 0], 3] }), material)
  mesh.visible = false
  return mesh
}

/** Room for `each` numbers of so many things that are drawn in one go, for numbers that change from picture to picture. */
export const changing = (count: number, each: number): THREE.InstancedBufferAttribute =>
  new THREE.InstancedBufferAttribute(new Float32Array(count * each), each).setUsage(THREE.DynamicDrawUsage)

/** One shape, drawn many times in one go. `own`: what each of them has for itself. The buffers of the shape are shared and not copied. */
export const manyOf = (shape: THREE.BufferGeometry, own: Readonly<Record<string, THREE.BufferAttribute | THREE.InterleavedBufferAttribute>>, count = 0): THREE.InstancedBufferGeometry => {
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setIndex(shape.getIndex())
  for (const [name, attribute] of Object.entries({ ...shape.attributes, ...own })) geometry.setAttribute(name, attribute)
  geometry.instanceCount = count
  return geometry
}

/** `aShake` for so many corners or things that never move. Their load of snow is below zero: as much as lies on the ground around them. */
export const atRest = (count: number): Float32Array<ArrayBuffer> => {
  const shake = new Float32Array(count * 4)
  for (let n = 3; n < shake.length; n += 4) shake[n] = -1
  return shake
}

/** How far its corners reach from its own origin, metres. */
export const reachOf = (geometry: THREE.BufferGeometry): number => {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere()
  return geometry.boundingSphere!.center.length() + geometry.boundingSphere!.radius
}

/** For what never moves: where it is gets worked out once, and not for every picture again. Of 1300 things in the forest 1000 are such. */
export const fixedInPlace = <T extends THREE.Object3D>(object: T): T => {
  object.updateMatrix()
  object.matrixAutoUpdate = false
  return object
}

/**
 * For copies that lie on a long piece of ground and never move: whether a picture shows any of them is found out with a box around them. three.js
 * takes a ball, which is mostly air around something long: strips of plants behind the eyes were still drawn.
 */
export const judgedByBox = <T extends THREE.InstancedMesh>(mesh: T): T => {
  mesh.computeBoundingBox()
  const box = mesh.boundingBox!
  mesh.intersectsFrustum = (frustum) => frustum.intersectsBox(box)
  return fixedInPlace(mesh)
}
