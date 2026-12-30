import * as THREE from 'three'

/**
 * Numbers that shaders read as a texture, `across` texels in a row, with one number for each texel or four. Whoever writes new ones into
 * them sets `needsUpdate`. `between`: what is read between two texels, a mixture of both or the nearest one as it is.
 */
export const mapOf = (texels: Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer>, across: number, between: 'mixed' | 'nearest', numbers: 1 | 4 = 1): THREE.DataTexture => {
  const [format, type] = [numbers === 4 ? THREE.RGBAFormat : THREE.RedFormat, texels instanceof Uint8Array ? THREE.UnsignedByteType : THREE.FloatType]
  const texture = new THREE.DataTexture(texels, across, texels.length / numbers / across, format, type)
  texture.minFilter = texture.magFilter = between === 'mixed' ? THREE.LinearFilter : THREE.NearestFilter
  // WebGL expects every row to begin at a multiple of four bytes, unless it is told that there are no gaps.
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  return texture
}

/** Written out, because `Uint16Array.from` takes five times as long for a million numbers. */
const halfFloats = (values: Float32Array): Uint16Array<ArrayBuffer> => {
  const half = new Uint16Array(values.length)
  for (let i = 0; i < values.length; i++) half[i] = THREE.DataUtils.toHalfFloat(values[i]!)
  return half
}

/**
 * A square of `size` × `size` texels that repeats without a seam, with as many numbers for each as there are values. In half the precision:
 * phones cannot mix texels of full floats. `hasLevels`: seen from far away, or at a slant, it is read from smaller pictures of itself.
 */
export const tileOf = (values: Float32Array, size: number, hasLevels: boolean): THREE.DataTexture => {
  const format = values.length === size * size * 4 ? THREE.RGBAFormat : THREE.RedFormat
  const texture = new THREE.DataTexture(halfFloats(values), size, size, format, THREE.HalfFloatType)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = hasLevels ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  texture.generateMipmaps = hasLevels
  texture.needsUpdate = true
  return texture
}
