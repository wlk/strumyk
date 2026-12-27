import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { Particles, type Landing } from '../src/render/particles'

const FRAME = 1 / 60

/** Lets the particles move until one lands, and says after how many frames. */
const untilLanding = (particles: Particles): { readonly landing: Landing | undefined; readonly frames: number } => {
  for (let frames = 1; frames <= 300; frames++) {
    const [landing] = particles.update(FRAME, 0, 0)
    if (landing) return { landing, frames }
  }
  return { landing: undefined, frames: 300 }
}

describe('water in the air', () => {
  it('a drop of a splash that is bound for the bank above the stream is drawn all the way up to it', () => {
    const particles = new Particles(8, new THREE.Texture())
    // Out of the water at height 0 toward a bank 30 cm above it.
    particles.spawn({ kind: 'spray', x: 0, y: 0.01, z: 0, vx: 1, vy: 3, vz: 0, size: 0.003, floor: 0.3, delay: 0, life: 2 })
    particles.update(FRAME, 0, 0)
    expect(particles.countOf('spray')).toBe(1)
    const { landing, frames } = untilLanding(particles)
    // Up and down again takes about half a second.
    expect(frames).toBeGreaterThan(20)
    expect(landing?.kind).toBe('spray')
    expect(landing!.y).toBeCloseTo(0.3, 5)
    expect(landing!.x).toBeGreaterThan(0.3)
    expect(particles.countOf('spray')).toBe(0)
  })

  it('a drop from a tree ends on the ground below it', () => {
    const particles = new Particles(8, new THREE.Texture())
    particles.spawn({ kind: 'drop', x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: 0, size: 0.003, floor: 0.5, delay: 0, life: 5 })
    const { landing, frames } = untilLanding(particles)
    expect(landing?.kind).toBe('drop')
    expect(landing!.y).toBeCloseTo(0.5, 5)
    expect(frames).toBeGreaterThan(25)
    expect(frames).toBeLessThan(45)
  })

  it('one that outlives its time is given up without a landing', () => {
    const particles = new Particles(8, new THREE.Texture())
    particles.spawn({ kind: 'spray', x: 0, y: 0, z: 0, vx: 0, vy: 9, vz: 0, size: 0.003, floor: -100, delay: 0, life: 0.2 })
    expect(untilLanding(particles).landing).toBeUndefined()
    expect(particles.countOf('spray')).toBe(0)
  })
})
