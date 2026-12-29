import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { between, type Random } from '../core/random'

/**
 * What a part of a plant is, for the shader in plants.ts. 0..1 is green from dark to light, and below 0 green that turns to straw when the
 * herbs die back. Where a whole number follows, the fraction makes parts differ, and tells which of them come and go first.
 */
export const TONE = {
  white: 2, yellow: 3, purple: 4,
  /** Leaves in the colours of the season. Young beeches and oaks keep most of the dead ones until spring. */
  leaf: 5,
  /** Thin leaves of sedge: yellow-green, also in winter. */
  pale: 6,
  wood: 7,
  /** White, and there only while the woods are in flower. */
  bell: 8,
  /** Small leaves that turn red and fall in autumn. */
  berryLeaf: 9,
  /** Evergreen leaves with lobes. */
  ivy: 10,
} as const

export interface Blade {
  readonly angle: number
  readonly length: number
  /** To each side of its middle, metres. */
  readonly width: number
  readonly rise: number
  readonly droop: number
  readonly tone: number
  readonly from?: number
  /** As wide at both ends as in the middle, for the picture of a leaf. */
  readonly isSheet?: boolean
}

/** Leaves of a small plant as bent strips that start at the root. `uv` runs across them from -1 to 1, and along them from the foot to the tip. */
export const bladesGeometry = (blades: readonly Blade[], segments = 3): THREE.BufferGeometry => {
  const position: number[] = []
  const [tone, uv]: readonly [number[], number[]] = [[], []]
  const index: number[] = []
  for (const b of blades) {
    const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)]
    const start = position.length / 3
    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const out = (b.from ?? 0) + b.length * t
      const y = b.rise * t - b.droop * t * t
      const w = b.width * (b.isSheet ? 1 : Math.sin(Math.PI * Math.min(0.97, 0.12 + t * 0.86)))
      for (const side of [-1, 1]) {
        position.push(c * out - s * w * side, y, s * out + c * w * side)
        tone.push(b.tone)
        uv.push(side, t)
      }
      if (i > 0) {
        const a = start + (i - 1) * 2
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('aTone', new THREE.Float32BufferAttribute(tone, 1))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

export const herb = (random: Random): THREE.BufferGeometry => bladesGeometry(
  Array.from({ length: 7 }, (_, i) => ({
    angle: i * 2.4 + random(), length: between(random, 0.06, 0.12), width: between(random, 0.016, 0.028), rise: between(random, 0.05, 0.13), droop: between(random, 0.02, 0.07), tone: random() * 0.8,
  })))

export const grass = (random: Random): THREE.BufferGeometry => bladesGeometry(
  Array.from({ length: 13 }, () => ({
    angle: random() * 6.28, length: between(random, 0.04, 0.16), width: 0.0035, rise: between(random, 0.12, 0.28), droop: between(random, 0.02, 0.12), tone: random() * 0.9,
  })), 4)

/** Wood anemone: white star over three leaves. */
export const anemone = (random: Random): THREE.BufferGeometry => {
  const leaves: Blade[] = Array.from({ length: 5 }, (_, i) => ({ angle: i * 1.26, length: 0.055, width: 0.013, rise: 0.07, droop: 0.03, tone: 0.4 }))
  const petals: Blade[] = Array.from({ length: 6 }, (_, i) => ({ angle: i * 1.047 + random() * 0.2, length: 0.017, width: 0.006, rise: 0.004, droop: 0.002, tone: 2 }))
  const geometry = bladesGeometry([...leaves, ...petals], 3)
  const position = geometry.getAttribute('position')
  const tone = geometry.getAttribute('aTone')
  for (let i = 0; i < position.count; i++) if (tone.getX(i) > 1.5) position.setY(i, position.getY(i) + 0.12)
  return geometry
}

/** Fern: arching fronds of paired leaflets, like the one on the bank at location 1. */
export const fern = (random: Random): THREE.BufferGeometry => {
  const position: number[] = []
  const tone: number[] = []
  for (let f = 0; f < 9; f++) {
    const angle = f * 0.7 + random() * 0.4
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const length = between(random, 0.28, 0.46)
    const shade = random() * 0.5
    for (let i = 1; i < 15; i++) {
      const t = i / 15
      const at = [c * length * t, 0.3 * Math.sin(t * 2.2) * (length / 0.4), s * length * t] as const
      const reach = 0.075 * Math.sin(Math.PI * (0.12 + t * 0.85))
      for (const side of [-1, 1]) {
        const tip = [at[0] + c * 0.022 - s * reach * side, at[1] - 0.012, at[2] + s * 0.022 + c * reach * side] as const
        position.push(...at, at[0] + c * 0.017, at[1], at[2] + s * 0.017, ...tip)
        tone.push(shade, shade, shade)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('aTone', new THREE.Float32BufferAttribute(tone, 1))
  // Leaflets are too small for a rib: the shader sees their middle everywhere.
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(tone.flatMap(() => [0.5, 0.5]), 2))
  geometry.computeVertexNormals()
  return geometry
}

/** Rushes at the pond: straw-coloured in the cold months. */
export const rushes = (random: Random): THREE.BufferGeometry => bladesGeometry(
  Array.from({ length: 15 }, () => ({
    angle: random() * 6.28, length: between(random, 0.05, 0.42), width: 0.006, rise: between(random, 0.7, 1.35), droop: between(random, 0, 0.25), tone: -0.1 - random() * 0.9, from: random() * 0.05,
  })), 5)

/** A tuft of tall meadow grass, straw-coloured after the summer. */
export const meadowGrass = (random: Random): THREE.BufferGeometry => bladesGeometry(
  Array.from({ length: 24 }, () => ({
    angle: random() * 6.28, length: between(random, 0.06, 0.34), width: 0.0042, rise: between(random, 0.35, 0.85), droop: between(random, 0.02, 0.3), tone: -0.1 - random() * 0.9, from: random() * 0.12,
  })), 4)

/** Flowers of the meadow on thin stalks above a few leaves: 3 = buttercup, 4 = clover and bellflower. */
export const meadowFlower = (tone: 3 | 4) => (random: Random): THREE.BufferGeometry => {
  const stalks = Array.from({ length: 5 }, () => ({ angle: random() * 6.28, length: between(random, 0.04, 0.16), width: 0.0028, rise: between(random, 0.3, 0.58), droop: 0.02, tone: 0.3 }))
  const leaves: Blade[] = Array.from({ length: 6 }, () => ({ angle: random() * 6.28, length: between(random, 0.06, 0.12), width: 0.012, rise: between(random, 0.08, 0.2), droop: 0.05, tone: 0.5 }))
  const parts = stalks.map((stalk): THREE.BufferGeometry => {
    const petals = bladesGeometry(Array.from({ length: 5 }, (_, i) => ({ angle: i * 1.257, length: 0.021, width: 0.009, rise: 0.012, droop: 0.002, tone })), 2)
    return petals.translate(Math.cos(stalk.angle) * stalk.length, stalk.rise - stalk.droop, Math.sin(stalk.angle) * stalk.length)
  })
  return mergeGeometries([bladesGeometry([...stalks, ...leaves], 3), ...parts])
}

/** Reeds at the lake, taller than the player, with a plume on top. */
export const reeds = (random: Random): THREE.BufferGeometry => {
  const stalks: Blade[] = Array.from({ length: 9 }, () => ({
    angle: random() * 6.28, length: between(random, 0.05, 0.3), width: 0.009, rise: between(random, 1.5, 2.3), droop: between(random, 0, 0.1), tone: -0.2 - random() * 0.5, from: random() * 0.12,
  }))
  const leaves = stalks.flatMap((stalk) => [0.35, 0.55, 0.75].map((up) =>
    bladesGeometry([{ angle: random() * 6.28, length: between(random, 0.2, 0.42), width: 0.013, rise: 0.22, droop: 0.24, tone: -0.1 - random() * 0.6 }], 3)
      .translate(Math.cos(stalk.angle) * ((stalk.from ?? 0) + stalk.length * up), (stalk.rise - stalk.droop) * up, Math.sin(stalk.angle) * ((stalk.from ?? 0) + stalk.length * up))))
  const plumes = stalks.map((stalk) => bladesGeometry([0, 1.6].map((turn) => ({ angle: turn, length: 0.09, width: 0.011, rise: 0.22, droop: 0.05, tone: -0.02 })), 3)
    .translate(Math.cos(stalk.angle) * ((stalk.from ?? 0) + stalk.length), stalk.rise - stalk.droop - 0.05, Math.sin(stalk.angle) * ((stalk.from ?? 0) + stalk.length)))
  return mergeGeometries([bladesGeometry(stalks, 4), ...leaves, ...plumes])
}
