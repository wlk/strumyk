import { describe, expect, it } from 'vitest'
import { normalize, vec3 } from '../src/core/math'
import { Daub, lumpKey } from '../src/world/daub'
import { MudRoof } from '../src/world/mudRoof'

const LOAD = 0.017

describe('a roof of mud', () => {
  it('keeps rain from what is under it, and from nothing else', () => {
    const daub = new Daub()
    daub.put(vec3(-3, 2, 4), vec3(0, 1, 0), LOAD)
    const roof = new MudRoof(daub)
    expect(roof.covers(vec3(-3, 0.5, 4))).toBe(true)
    expect(roof.covers(vec3(-2.85, 0.5, 4.1))).toBe(true)
    // On top of it, and beside it.
    expect(roof.covers(vec3(-3, 2.2, 4))).toBe(false)
    expect(roof.covers(vec3(-2.6, 0.5, 4))).toBe(false)
  })

  it('a sloping one is lower on one side, and covers less', () => {
    const daub = new Daub()
    daub.put(vec3(0, 2, 0), normalize(vec3(1, 1, 0)), LOAD)
    const roof = new MudRoof(daub)
    expect(roof.heightAt(0.1, 0)).toBeLessThan(roof.heightAt(-0.05, 0) - 0.1)
    expect(roof.heightAt(0, 0.2)).toBeGreaterThan(1.8)
    expect(roof.heightAt(0.23, 0)).toBe(-Infinity)
  })

  it('follows what is thrown on it and what comes off', () => {
    const daub = new Daub()
    const roof = new MudRoof(daub)
    expect(roof.heightAt(1, 1)).toBe(-Infinity)
    daub.put(vec3(1, 2, 1), vec3(0, 1, 0), LOAD)
    expect(roof.heightAt(1, 1)).toBeGreaterThan(1.9)
    const [lump] = [...daub.all]
    daub.take(lumpKey(lump!), 1)
    expect(roof.heightAt(1, 1)).toBe(-Infinity)
  })
})
