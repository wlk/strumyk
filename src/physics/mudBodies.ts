import { lumpKey, sizeOf, turnOf, type Daub, type Lump } from '../world/daub'
import type { PhysicsWorld } from './physicsWorld'

/** Mud is solid: things lie on it, and nobody walks through a wall of it. */
export class MudBodies {
  private readonly handles = new Map<string, number>()
  private readonly keys = new Map<number, string>()

  constructor(private readonly world: PhysicsWorld, daub: Daub) {
    for (const lump of daub.all) this.add(lump)
    daub.onChange((edits) => {
      for (const { before, after } of edits) {
        if (before) this.remove(before)
        if (after) this.add(after)
      }
    })
  }

  /** The name of the lump that a collider belongs to. */
  readonly lumpAt = (handle: number): string | null => this.keys.get(handle) ?? null

  private add(lump: Lump): void {
    const handle = this.world.addMud({ at: lump.at, rotation: turnOf(lump), ...sizeOf(lump) })
    this.handles.set(lumpKey(lump), handle)
    this.keys.set(handle, lumpKey(lump))
  }

  private remove(lump: Lump): void {
    const handle = this.handles.get(lumpKey(lump))
    if (handle === undefined) return
    this.world.removeMud(handle)
    this.handles.delete(lumpKey(lump))
    this.keys.delete(handle)
  }
}
