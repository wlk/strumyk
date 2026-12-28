import { describe, expect, it } from 'vitest'
import { vec3, type Vec3 } from '../src/core/math'
import { unsupported, type Built, type Contact } from '../src/physics/support'

const by = (name: string | null, x: number, y: number, z = 0): Contact => ({ by: name, at: vec3(x, y, z) })
const branch = (name: string, middle: Vec3, ...contacts: readonly Contact[]): Built => ({ type: 'thing', name, middle, contacts, isLight: false, isPlanted: false })
const stick = (name: string, middle: Vec3, ...contacts: readonly Contact[]): Built => ({ type: 'thing', name, middle, contacts, isLight: true, isPlanted: false })
const post = (name: string, x: number): Built => ({ type: 'thing', name, middle: vec3(x, 0.5, 0), contacts: [by(null, x, 0)], isLight: true, isPlanted: true })
const mud = (name: string, x: number, y: number, ...holds: readonly (string | null)[]): Built => ({ type: 'mud', name, middle: vec3(x, y, 0), contacts: holds.map((other) => by(other, x, y)) })
const falls = (...all: readonly Built[]): readonly string[] => [...unsupported(all)].toSorted()

describe('what holds', () => {
  it('a branch that leans on a trunk stays, one that has only its foot on the ground falls', () => {
    expect(falls(branch('a', vec3(0, 1, 0), by(null, -1, 0), by(null, 1, 2)))).toEqual([])
    expect(falls(branch('a', vec3(0, 1, 0), by(null, -1, 0)))).toEqual(['a'])
  })

  it('a branch across two posts falls when one of them is taken away', () => {
    const beam = branch('beam', vec3(0, 1, 0), by('left', -1, 1), by('right', 1, 1))
    expect(falls(post('left', -1), post('right', 1), beam)).toEqual([])
    expect(falls(post('left', -1), beam)).toEqual(['beam'])
  })

  it('two sticks that only hold each other fall together', () => {
    expect(falls(stick('a', vec3(0, 1, 0), by('b', -0.3, 1), by('b', 0.3, 1)), stick('b', vec3(0, 1, 0), by('a', -0.3, 1), by('a', 0.3, 1)))).toEqual(['a', 'b'])
    expect(falls(stick('a', vec3(0, 1, 0), by('m', 0, 1)), mud('m', 0, 1, 'a'))).toEqual(['a', 'm'])
  })

  it('mud holds on wood, and holds a stick, but no branch by its end', () => {
    expect(falls(post('post', 0), mud('m', 0, 0.8, 'post'), stick('stick', vec3(0.4, 0.8, 0), by('m', 0, 0.8)))).toEqual([])
    expect(falls(post('post', 0), mud('m', 0, 0.8, 'post'), branch('branch', vec3(1.2, 0.8, 0), by('m', 0, 0.8)))).toEqual(['branch'])
  })

  it('a wall of mud stands on the ground, a roof of nothing but mud does not hang in the air', () => {
    const wall = Array.from({ length: 5 }, (_, n) => mud(`${n}`, 0, 0.1 + n * 0.15, n === 0 ? null : `${n - 1}`))
    expect(falls(...wall)).toEqual([])
    const tower = Array.from({ length: 12 }, (_, n) => mud(`${n}`, 0, 0.1 + n * 0.15, n === 0 ? null : `${n - 1}`))
    expect(falls(...tower)).toHaveLength(12 - 6)
    const roof = Array.from({ length: 5 }, (_, n) => mud(`${n}`, n * 0.3, 1, n === 0 ? null : `${n - 1}`))
    expect(falls(...roof)).toEqual(['3', '4'])
  })
})
