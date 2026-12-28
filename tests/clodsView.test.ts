import { describe, expect, it } from 'vitest'
import { ClodsView } from '../src/render/clods/clodsView'
import { Ground } from '../src/world/ground'
import { zAt } from '../src/world/stream'

/** Open ground beside the stream, metres. */
const X = 52.5
const HERE = { x: X, z: zAt(X, -4) }
/** Metres between the points of the ground as it is drawn. */
const NET = 0.1
const scene = (share = 1): { readonly ground: Ground; readonly view: ClodsView } => {
  const ground = new Ground({ minX: 40, maxX: 80 })
  return { ground, view: new ClodsView(ground, share, NET) }
}
/** How many are drawn in each of the next pictures. */
const counts = (view: ClodsView, at = HERE, pictures = 20): readonly number[] => Array.from({ length: pictures }, () => { view.update(at); return view.count })

describe('the picture of clods on the ground', () => {
  it('shows none where nobody has dug', () => {
    expect(Math.max(...counts(scene().view))).toBe(0)
  })

  it('shows what fell off a shovel little by little, so that no picture has to wait for it, and all of it a moment later', () => {
    const { ground, view } = scene()
    view.update(HERE)
    ground.heap(HERE.x, HERE.z, 0.03)
    const seen = counts(view)
    expect(seen[0]).toBeLessThan(seen.at(-1)!)
    expect(seen.at(-1)).toBeGreaterThan(100)
    // Somebody who comes later sees the same ones, and at once.
    const later = new ClodsView(ground, 1, NET)
    later.update(HERE)
    expect(later.count).toBe(seen.at(-1))
  })

  it('takes them away when somebody digs up the heap', () => {
    const { ground, view } = scene()
    ground.heap(HERE.x, HERE.z, 0.03)
    const heaped = counts(view).at(-1)!
    for (let n = 0; n < 2; n++) ground.dig(HERE.x, HERE.z)
    expect(counts(view).at(-1)).toBeLessThan(heaped)
  })

  it('shows only those near the player, and fewer of them on a slow computer', () => {
    const { ground, view } = scene()
    ground.heap(HERE.x, HERE.z, 0.03)
    const near = counts(view).at(-1)!
    expect(counts(view, { x: HERE.x + 12, z: HERE.z }).at(-1)).toBe(0)
    expect(counts(view).at(-1)).toBe(near)
    const slow = new ClodsView(ground, 0.4, NET)
    expect(counts(slow).at(-1)).toBeLessThan(near * 0.6)
  })
})
