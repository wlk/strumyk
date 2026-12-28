import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { FACES } from '../src/player/face'
import { EYE } from '../src/player/skeleton'
import { readHeads, type Heads } from '../src/render/head/headData'
import { headsFile, testHeads } from './heads'

let heads: Heads
beforeAll(async () => { heads = await testHeads() })

type Place = readonly [x: number, up: number, ahead: number]
const placesOf = (corners: Float32Array): readonly Place[] => Array.from({ length: corners.length / 3 }, (_, n) => [corners[n * 3]!, corners[n * 3 + 1]!, -corners[n * 3 + 2]!])
const span = (values: readonly number[]): number => Math.max(...values) - Math.min(...values)

describe('the heads that come with the game', () => {
  it('are one for every face, all with the same mesh', () => {
    expect(heads.people).toHaveLength(FACES.length)
    const corners = heads.common.length / 3
    for (const person of heads.people) expect(person).toHaveLength(corners * 3)
    for (const mark of Object.values(heads.marks)) expect(mark).toHaveLength(corners)
    expect(Math.max(...heads.quads)).toBe(corners - 1)
    expect(new Set(heads.quads).size).toBe(corners)
  })

  it('are as large as the heads of people', () => {
    for (const person of heads.people) {
      const all = placesOf(person)
      // Head breadth above the ears, and length from the forehead to the back: 95 of 100 grown-ups are within these, metres.
      const skull = all.filter(([, up]) => up > 0.02)
      expect(span(skull.map(([x]) => x))).toBeGreaterThan(0.132)
      expect(span(skull.map(([x]) => x))).toBeLessThan(0.166)
      // From the eyes down to the chin. Masks that shall fit nearly everybody are tried on faces that are 98.5 to 138.5 mm long,
      // measured from the bridge of the nose (NIOSH panel), which is about 5 mm above the eyes.
      const chin = Math.min(...all.filter(([x, , ahead]) => Math.abs(x) < 0.01 && ahead > 0.015).map(([, up]) => up))
      expect(-chin).toBeGreaterThan(0.0935)
      expect(-chin).toBeLessThan(0.1335)
      const nose = Math.max(...all.map(([, , ahead]) => ahead))
      expect(nose).toBeGreaterThan(0.03)
      expect(nose).toBeLessThan(0.055)
    }
  })

  it('have an opening for each eye, around the bone of that eye', () => {
    for (const person of heads.people) for (const side of [-1, 1]) {
      const all = placesOf(person)
      // What is seen of an eye is 8 to 9 mm high and about 3 cm wide in studies of grown-ups.
      const edge = all.filter((_, n) => Math.abs(heads.marks.edge[n]! - 128) < 2 && all[n]![0] * side > 0)
      expect(edge.length).toBeGreaterThan(20)
      const middle = edge.filter(([x]) => Math.abs(x - side * EYE.x) < 0.006).map(([, up]) => up)
      expect(Math.max(...middle)).toBeGreaterThan(0.002)
      expect(Math.min(...middle)).toBeLessThan(-0.003)
      expect(span(middle)).toBeLessThan(0.0125)
      expect(span(edge.map(([x]) => x))).toBeGreaterThan(0.022)
      expect(span(edge.map(([x]) => x))).toBeLessThan(0.034)
      // Lids lie on the eyeball and are 2 to 3 mm thick. These corners are up to 2 mm outside of the smooth surface that is drawn.
      for (const [x, up, ahead] of edge.filter(([x]) => Math.abs(x - side * EYE.x) < 0.009)) {
        const thick = Math.hypot(x - side * EYE.x, up, ahead) - EYE.r
        expect(thick).toBeGreaterThan(0.0005)
        expect(thick).toBeLessThan(0.005)
      }
    }
  })

  it('are different people, but wear the same hat and the same scarf', () => {
    const common = placesOf(heads.common)
    const apart = (a: Float32Array, b: Float32Array, which: (place: Place) => boolean): number => {
      const [p, q] = [placesOf(a), placesOf(b)]
      const far = common.flatMap((place, n) => (which(place) ? [Math.hypot(p[n]![0] - q[n]![0], p[n]![1] - q[n]![1], p[n]![2] - q[n]![2])] : []))
      return far.reduce((sum, d) => sum + d, 0) / far.length
    }
    heads.people.forEach((a, n) => {
      // From two metres away an eye can just tell half a millimetre: here it is twice as much on average.
      for (const b of heads.people.slice(n + 1)) expect(apart(a, b, ([, up, ahead]) => up < 0.02 && up > -0.11 && ahead > -0.02)).toBeGreaterThan(0.001)
      expect(apart(a, heads.common, ([, up, ahead]) => up - 0.3 * ahead > 0.045)).toBeLessThan(0.0002)
      expect(apart(a, heads.common, ([, up]) => up < -0.175)).toBeLessThan(0.0002)
    })
  })

  it('are not the same on both sides: a face that is looks like a mask', () => {
    const common = placesOf(heads.common)
    const other = common.map(([x, up, ahead]) => common.findIndex(([x2, up2, ahead2]) => Math.hypot(x + x2, up - up2, ahead - ahead2) < 0.0003))
    const means = heads.people.map((person) => {
      const all = placesOf(person)
      const off = other.flatMap((n, i) => (n < 0 || common[i]![1] > 0.02 || common[i]![1] < -0.11 ? [] : [Math.hypot(all[i]![0] + all[n]![0], all[i]![1] - all[n]![1], all[i]![2] - all[n]![2])]))
      expect(off.length).toBeGreaterThan(1000)
      return off.reduce((sum, d) => sum + d, 0) / off.length
    })
    // Faces of healthy people are 0.5 to 0.6 mm away from their mirror image on average, and nearly all less than 1 mm (PMC3969526).
    expect(means.reduce((sum, mean) => sum + mean, 0) / means.length).toBeGreaterThan(0.0004)
    expect(means.reduce((sum, mean) => sum + mean, 0) / means.length).toBeLessThan(0.0008)
    for (const mean of means) { expect(mean).toBeGreaterThan(0.0002); expect(mean).toBeLessThan(0.0015) }
  })

  it('are painted on a head that is the same on both sides', () => {
    const common = placesOf(heads.common)
    const from = (a: Place, b: Place): number => Math.hypot(a[0] + b[0], a[1] - b[1], a[2] - b[2])
    const alone = common.filter((place) => Math.min(...common.map((other) => from(place, other))) > 0.0001)
    expect(alone.length).toBeLessThan(common.length * 0.01)
  })

  it('know where lips, ears and lids are', () => {
    const common = placesOf(heads.common)
    const middleOf = (mark: Uint8Array, least: number): Place => {
      const some = common.filter((_, n) => mark[n]! >= least)
      expect(some.length).toBeGreaterThan(30)
      return [0, 1, 2].map((axis) => some.reduce((sum, place) => sum + (axis === 0 ? Math.abs(place[0]) : place[axis]!), 0) / some.length) as unknown as Place
    }
    const lips = middleOf(heads.marks.lip, 135)
    expect(lips[1]).toBeGreaterThan(-0.08)
    expect(lips[1]).toBeLessThan(-0.06)
    const ears = middleOf(heads.marks.ear, 180)
    expect(ears[0]).toBeGreaterThan(0.07)
    expect(ears[1]).toBeLessThan(0.01)
    expect(ears[2]).toBeLessThan(-0.06)
    const lids = common.filter((_, n) => heads.marks.lid[n]! > 128)
    expect(lids.length).toBeGreaterThan(20)
    for (const [x, up, ahead] of lids) { expect(Math.abs(Math.abs(x) - EYE.x)).toBeLessThan(0.02); expect(up).toBeGreaterThan(-0.004); expect(ahead).toBeGreaterThan(0) }
  })

  it('are not believed if the file is broken', async () => {
    await expect(readHeads(new ArrayBuffer(100))).rejects.toThrow()
    await expect(readHeads(headsFile().slice(0, 50_000))).rejects.toThrow()
    /** The file with one of its first numbers changed: corners, faces, kinds of marks, people. */
    const changed = (which: number, by: number): ArrayBuffer => {
      const data = inflateRawSync(Buffer.from(headsFile()))
      data.writeUInt32LE(data.readUInt32LE(which * 4) + by, which * 4)
      return new Uint8Array(deflateRawSync(data)).buffer
    }
    await expect(readHeads(changed(0, 0))).resolves.toBeDefined()
    for (const which of [0, 1, 2, 3]) await expect(readHeads(changed(which, -1))).rejects.toThrow('damaged')
  })

  it('have no face with a corner that is not there', async () => {
    const data = inflateRawSync(Buffer.from(headsFile()))
    // The upper half of the first number of the first face.
    data.writeUInt8(100, 16 + heads.quads.length)
    await expect(readHeads(new Uint8Array(deflateRawSync(data)).buffer)).rejects.toThrow('corner')
  })
})
