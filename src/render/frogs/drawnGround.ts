import { fraction } from '../../core/math'
import { WORLD } from '../../world/stream'

/**
 * Height of the ground in the picture, which knows it only every `cell` metres and draws flat triangles in between: with few
 * points it is some centimetres off in a hollow or on the edge of a bank. That is much for whoever is as small as a frog.
 */
export const drawnHeightAt = ({ heightAt, cell }: { heightAt(x: number, z: number): number; readonly cell: number }, x: number, z: number): number => {
  const [i, k] = [(x - WORLD.farMinX) / cell, (z + WORLD.halfZ) / cell]
  const [across, along] = [fraction(k), fraction(i)]
  const [x0, z0] = [x - along * cell, z - across * cell]
  // The same two triangles as in `stripIndex`: they meet from the next point across to the next one along the stream.
  const [b, c] = [heightAt(x0, z0 + cell), heightAt(x0 + cell, z0)]
  if (across + along <= 1) {
    const a = heightAt(x0, z0)
    return a + (b - a) * across + (c - a) * along
  }
  const d = heightAt(x0 + cell, z0 + cell)
  return d + (c - d) * (1 - across) + (b - d) * (1 - along)
}
