import { lerp } from '../../core/math'
import { distanceToWalls } from '../../world/site'
import { SPECIES } from '../../world/treeSkeleton'
import type { Place, Scene } from './walking'
import { distanceTo } from './watcher'

/** Heights of what looks and what is looked at, metres. Nobody looks for what hides somebody closer than `clear` to either of them. */
export const SIGHT = { eye: 1.6, chest: 0.65, every: 0.5, clear: 1, beside: 0.2 } as const

/** Whether neither a trunk nor a wall nor the ground hides somebody from the player. */
export const isInSight = ({ habitat, watcher }: Pick<Scene, 'habitat' | 'watcher'>, at: Place): boolean => {
  const length = distanceTo(watcher, at)
  const [dx, dz] = [(at.x - watcher.x) / length, (at.z - watcher.z) / length]
  const [from, to] = [watcher.eye ?? habitat.heightAt(watcher.x, watcher.z) + SIGHT.eye, habitat.heightAt(at.x, at.z) + SIGHT.chest]
  const isHidden = habitat.trees.between(Math.min(watcher.x, at.x) - 1, Math.max(watcher.x, at.x) + 1).some(({ x, z, species, scale }) => {
    const { radius, footprint } = SPECIES[species]!
    const along = (x - watcher.x) * dx + (z - watcher.z) * dz
    return along > 0 && along < length && Math.abs((x - watcher.x) * dz - (z - watcher.z) * dx) < (radius + footprint) * scale + SIGHT.beside
  })
  if (isHidden) return false
  for (let done: number = SIGHT.clear; done < length - SIGHT.clear; done += SIGHT.every) {
    const [x, z] = [watcher.x + dx * done, watcher.z + dz * done]
    if (habitat.heightAt(x, z) > lerp(from, to, done / length) || distanceToWalls(x, z) < SIGHT.beside) return false
  }
  return true
}
