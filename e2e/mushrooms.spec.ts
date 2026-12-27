import { expect, test, type GamePage } from './game'

/** Bend down beside a large fly agaric that stands on open ground, and look at its cap. */
const besideFlyAgaric = (game: GamePage) => game.page.evaluate(() => {
  const strumyk = window.__strumyk!
  const trees = strumyk.trees()
  const free = ({ x, z }: { readonly x: number; readonly z: number }) => trees.every((tree) => Math.hypot(tree.x - x, tree.z - z) > 0.9)
  const mushroom = strumyk.mushrooms().filter(({ kind }) => kind === 'flyAgaric').sort((a, b) => b.size - a.size)
    .find(({ x, z }) => free({ x: x + 0.9, z }) && free({ x: x + 0.45, z }))!
  strumyk.standAt(mushroom.x + 0.9, mushroom.z)
  strumyk.advance(0.4)
  strumyk.lookAt(mushroom.x, mushroom.y + 0.1, mushroom.z)
  return mushroom
})

/** Pixels as red as a fly agaric in the middle of the picture. Autumn leaves are never like that: they have more green in their red. */
const redPixels = async (game: GamePage): Promise<number> => {
  await game.page.waitForTimeout(400)
  const picture = (await game.page.locator('#view').screenshot({ type: 'png' })).toString('base64')
  return game.page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    // Only this one: others of its family stand a hand's width further on.
    const [width, height] = [120, 120]
    const context = new OffscreenCanvas(width, height).getContext('2d')!
    context.drawImage(image, (width - image.width) / 2, (height - image.height) / 2)
    const { data: pixels } = context.getImageData(0, 0, width, height)
    let red = 0
    for (let n = 0; n < pixels.length; n += 4) if (pixels[n]! > 110 && pixels[n + 1]! < pixels[n]! * 0.28 && pixels[n + 2]! < pixels[n]! * 0.28) red++
    return red
  }, picture)
}

test('a fly agaric stands in the autumn forest and is gone in summer', async ({ game }) => {
  await game.open('&season=autumn&weather=overcast')
  await besideFlyAgaric(game)
  expect(await redPixels(game)).toBeGreaterThan(150)
  await game.page.evaluate(() => { window.__strumyk!.set({ season: 'summer' }); window.__strumyk!.settle() })
  expect(await redPixels(game)).toBeLessThan(15)
  const kinds = new Set((await game.page.evaluate(() => window.__strumyk!.mushrooms())).map(({ kind }) => kind))
  expect(kinds).toContain('chanterelle')
  expect(kinds).not.toContain('flyAgaric')
})

test('whoever digs up the ground takes the mushroom away with it', async ({ game }) => {
  await game.open('&season=autumn&weather=overcast')
  const { x, z } = await besideFlyAgaric(game)
  expect(await redPixels(game)).toBeGreaterThan(150)
  await game.page.evaluate(([x, z]) => {
    const strumyk = window.__strumyk!
    // About three centimetres of soil: far too little to hide it, so it is gone only if it goes with the ground.
    strumyk.heap(x!, (z! - strumyk.zAt(x!, 0)) / (strumyk.zAt(x!, 1) - strumyk.zAt(x!, 0)), 0.004)
    strumyk.advance(0.1)
  }, [x, z])
  expect(await redPixels(game)).toBeLessThan(15)
})
