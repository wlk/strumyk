import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { mapOf, tileOf } from '../src/render/dataTextures'

describe('a map that shaders read', () => {
  it('has one number for each texel, or four, and knows how many rows that makes', () => {
    const one = mapOf(new Uint8Array(7 * 5), 7, 'mixed')
    expect([one.image.width, one.image.height, one.format, one.type]).toEqual([7, 5, THREE.RedFormat, THREE.UnsignedByteType])
    const four = mapOf(new Float32Array(7 * 5 * 4), 7, 'nearest', 4)
    expect([four.image.width, four.image.height, four.format, four.type]).toEqual([7, 5, THREE.RGBAFormat, THREE.FloatType])
  })

  it('gives what lies between two texels, or the nearest of them', () => {
    expect(mapOf(new Uint8Array(4), 2, 'mixed').magFilter).toBe(THREE.LinearFilter)
    expect(mapOf(new Uint8Array(4), 2, 'nearest').minFilter).toBe(THREE.NearestFilter)
  })

  it('is not slanted when its rows have an odd number of bytes', () => {
    expect(mapOf(new Uint8Array(7 * 5), 7, 'mixed').unpackAlignment).toBe(1)
  })
})

describe('a tile that repeats', () => {
  it('holds the same numbers in half the space', () => {
    const values = Float32Array.from([0, 0.25, 1, -2.5])
    const { image, type, wrapS, wrapT } = tileOf(values, 2, false)
    expect(type).toBe(THREE.HalfFloatType)
    expect(Array.from(image.data as Uint16Array, THREE.DataUtils.fromHalfFloat)).toEqual([...values])
    expect([wrapS, wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping])
  })

  it('gets smaller pictures for what is far away only if asked', () => {
    expect(tileOf(new Float32Array(4), 2, false).generateMipmaps).toBe(false)
    const { generateMipmaps, minFilter } = tileOf(new Float32Array(16), 2, true)
    expect([generateMipmaps, minFilter]).toEqual([true, THREE.LinearMipmapLinearFilter])
  })
})
