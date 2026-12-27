import { clamp01, type Vec3 } from '../core/math'

/**
 * Names over the heads of the others. They hang `above` the eyes, are as clear as they get up to `near` and gone at
 * `far`, all in metres. In mist they are lost where the walker is: nobody is found by their name. Every `step`
 * metres the ground is looked at on the way from the eye to the name.
 */
export const NAME_TAGS = { above: 0.3, near: 14, far: 45, step: 1.5 } as const

/** Somebody whose name could be read. */
export interface Named { readonly id: number; readonly name: string; readonly feet: Vec3; /** Height of the eyes above the feet. */ readonly eyes: number }

export interface NameTag {
  readonly id: number
  readonly name: string
  /** Where it hangs in the forest. */
  readonly at: Vec3
  /** How clearly it is read, above 0 and up to 1. */
  readonly strength: number
}

const hiddenByGround = (eye: Vec3, at: Vec3, distance: number, heightAt: (x: number, z: number) => number): boolean => {
  for (let along = NAME_TAGS.step; along < distance - NAME_TAGS.step / 2; along += NAME_TAGS.step) {
    const t = along / distance
    if (heightAt(eye.x + (at.x - eye.x) * t, eye.z + (at.z - eye.z) * t) > eye.y + (at.y - eye.y) * t) return true
  }
  return false
}

/**
 * The names that can be read from where the eye is. `sight` is how far one sees through the mist, metres, and
 * `heightAt` the ground. Whoever has told no name has none over their head.
 */
export const nameTags = (eye: Vec3, walkers: readonly Named[], sight: number, heightAt: (x: number, z: number) => number): readonly NameTag[] => {
  const far = Math.min(NAME_TAGS.far, sight)
  const near = Math.min(NAME_TAGS.near, far / 2)
  return walkers.flatMap(({ id, name, feet, eyes }) => {
    if (name === '') return []
    const at = { x: feet.x, y: feet.y + eyes + NAME_TAGS.above, z: feet.z }
    const distance = Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z)
    const strength = clamp01((far - distance) / (far - near))
    return strength > 0 && !hiddenByGround(eye, at, distance, heightAt) ? [{ id, name, at, strength }] : []
  })
}
