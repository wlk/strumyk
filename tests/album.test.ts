import { describe, expect, it, vi } from 'vitest'
import { Album, type Camera } from '../src/game/shell/album'
import { EMPTY_BACKPACK, stow, type Backpack, type Stowable } from '../src/player/backpack'

const thing = (id: number, kind: Stowable['kind'] = 'rock'): Stowable => ({ id, kind, mass: 1 })
const packOf = (...things: readonly Stowable[]): Backpack => things.reduce((pack, item) => stow(pack, item).pack, EMPTY_BACKPACK)
const picture = (id: number): ImageData => ({ id }) as unknown as ImageData
/** Notes what it was asked for, and gives a picture when the test says so. */
const camera = (): Camera & { readonly asked: number[]; readonly develop: () => Promise<void>; readonly fail: () => Promise<void> } => {
  const asked: number[] = []
  const waiting: { readonly resolve: () => void; readonly reject: () => void }[] = []
  const settle = async (how: 'resolve' | 'reject'): Promise<void> => {
    waiting.shift()?.[how]()
    await new Promise((done) => setTimeout(done))
  }
  return {
    asked,
    take: (id) => new Promise((resolve, reject) => {
      asked.push(id)
      waiting.push({ resolve: () => resolve(picture(id)), reject: () => reject(new Error('the graphics card is gone')) })
    }),
    develop: () => settle('resolve'), fail: () => settle('reject'),
  }
}

describe('the pictures of the things that the player carries', () => {
  it('are taken once for each thing, one after the other: first what can be seen', async () => {
    const [album, lens] = [new Album(), camera()]
    const carried = { pack: packOf(thing(1), thing(2), thing(3, 'stick')), held: thing(4, 'moss'), selected: null }
    for (let n = 0; n < 6; n++) {
      album.show(carried, lens)
      album.show(carried, lens)
      await lens.develop()
    }
    // In the hand, on top of both stacks, and below.
    expect(lens.asked).toEqual([4, 2, 3, 1])
    expect([...album.show(carried, lens).pictures.keys()].sort()).toEqual([1, 2, 3, 4])
  })

  it('are the same list until another one is there, so that nothing is drawn again for nothing', async () => {
    const [album, lens] = [new Album(), camera()]
    const carried = { pack: packOf(thing(1)), held: null, selected: null }
    const before = album.show(carried, lens).pictures
    expect(album.show(carried, lens).pictures).toBe(before)
    await lens.develop()
    const after = album.show(carried, lens).pictures
    expect(after).not.toBe(before)
    expect(after.get(1)).toEqual(picture(1))
    expect(album.show(carried, lens).pictures).toBe(after)
  })

  it('are thrown away with the things, also one that comes too late', async () => {
    const [album, lens] = [new Album(), camera()]
    const [both, one, none] = [packOf(thing(1), thing(2, 'stick')), packOf(thing(1)), EMPTY_BACKPACK].map((pack) => ({ pack, held: null, selected: null }))
    album.show(both!, lens)
    await lens.develop()
    album.show(both!, lens)
    // The stick is put down while its picture is taken.
    album.show(one!, lens)
    await lens.develop()
    expect([...album.show(one!, lens).pictures.keys()]).toEqual([1])
    expect(album.show(none!, lens).pictures.size).toBe(0)
  })

  it('wait for a new camera when the old one has failed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const [album, broken, next] = [new Album(), camera(), camera()]
    const carried = { pack: packOf(thing(1)), held: null, selected: null }
    album.show(carried, broken)
    await broken.fail()
    for (let n = 0; n < 5; n++) album.show(carried, broken)
    expect(broken.asked).toEqual([1])
    expect(warn).toHaveBeenCalledOnce()
    album.show(carried, next)
    await next.develop()
    expect(album.show(carried, next).pictures.get(1)).toEqual(picture(1))
    warn.mockRestore()
  })
})
