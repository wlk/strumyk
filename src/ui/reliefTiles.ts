import { clamp } from '../core/math'
import { paintRelief } from '../world/relief'

/** Edge of a tile and of one of its pixels, metres. */
const TILE = 16
const CELL = 0.5
/** Tiles overlap by one pixel, otherwise the background shines through between them. */
const EDGE = CELL
const PIXELS = TILE / CELL + 2
/** Tiles painted per frame while the player walks into land not seen before. */
const PER_FRAME = 2

interface Spot { readonly i: number; readonly k: number; readonly distance: number }

const paintTile = (i: number, k: number): OffscreenCanvas => {
  const tile = new OffscreenCanvas(PIXELS, PIXELS)
  const pixels = paintRelief({ minX: i * TILE - EDGE, minZ: k * TILE - EDGE, columns: PIXELS, rows: PIXELS, cell: CELL })
  tile.getContext('2d')!.putImageData(new ImageData(pixels, PIXELS, PIXELS), 0, 0)
  return tile
}

/** Tiles that a circle touches, the nearest first. */
const tilesAround = (x: number, z: number, radius: number): readonly Spot[] => {
  const [fromI, toI, fromK, toK] = [x - radius, x + radius, z - radius, z + radius].map((at) => Math.floor(at / TILE)) as [number, number, number, number]
  return Array.from({ length: (toI - fromI + 1) * (toK - fromK + 1) }, (_, n): Spot => {
    const [i, k] = [fromI + Math.floor(n / (toK - fromK + 1)), fromK + (n % (toK - fromK + 1))]
    return { i, k, distance: Math.hypot(x - clamp(x, i * TILE, (i + 1) * TILE), z - clamp(z, k * TILE, (k + 1) * TILE)) }
  }).filter(({ distance }) => distance < radius).sort((a, b) => a.distance - b.distance)
}

/** The land from above, painted piece by piece where the player comes along. */
export class ReliefTiles {
  private readonly painted = new Map<string, OffscreenCanvas>()

  /** Draws the land around x, z in metres. Returns whether nothing is missing. */
  draw(context: CanvasRenderingContext2D, x: number, z: number, radius: number): boolean {
    let left = PER_FRAME
    let complete = true
    for (const { i, k } of tilesAround(x, z, radius)) {
      const key = `${i},${k}`
      let tile = this.painted.get(key)
      if (!tile && left-- > 0) {
        tile = paintTile(i, k)
        this.painted.set(key, tile)
      }
      if (tile) context.drawImage(tile, i * TILE - EDGE, k * TILE - EDGE, TILE + 2 * EDGE, TILE + 2 * EDGE)
      else complete = false
    }
    return complete
  }
}
