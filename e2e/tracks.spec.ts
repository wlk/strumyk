import { TRACKS } from '../src/world/animalTracks'
import { rubbedTrees, WALLOWS } from '../src/world/wallow'
import { expect, test, type GamePage } from './game'

type Place = readonly [x: number, z: number]
interface Pixel { readonly red: number; readonly green: number; readonly light: number }

/** Look at a place from another one, with the own body out of the way. `rise` is how far above the feet it is, metres. */
const lookFrom = (game: GamePage, from: Place, [x, z]: Place, rise = 0) => game.page.evaluate(([fromX, fromZ, x, z, rise]) => {
  const strumyk = window.__strumyk!
  strumyk.body()!.group.visible = false
  strumyk.standAt(fromX!, fromZ!)
  strumyk.advance(0.5)
  strumyk.lookAt(x!, strumyk.state().feet.y + rise!, z!)
}, [...from, x, z, rise])

/** The pixels in the middle of the picture, 0..255. */
const middle = async (game: GamePage, size: number): Promise<readonly Pixel[]> => {
  await game.page.waitForTimeout(500)
  const picture = (await game.page.locator('#view').screenshot({ type: 'png' })).toString('base64')
  return game.page.evaluate(async ({ data, size }) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    const context = new OffscreenCanvas(size, size).getContext('2d')!
    context.drawImage(image, (size - image.width) / 2, (size - image.height) / 2)
    const { data: pixels } = context.getImageData(0, 0, size, size)
    return Array.from({ length: size * size }, (_, n) => {
      const [red, green, blue] = [pixels[n * 4]!, pixels[n * 4 + 1]!, pixels[n * 4 + 2]!]
      return { red, green, light: (red + green + blue) / 3 }
    })
  }, { data: picture, size })
}
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length

test('a boar has left prints in deep mud, and they are gone where soil is heaped up', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=fog&wind=0')
  const prints = TRACKS.filter(({ kind }) => kind === 'boar').flatMap((trail) => trail.prints)
  const { x, z } = prints.find((print) => print.size > 0.95 && Math.abs(print.x - 83) < 0.3)!
  const from: Place = [x - 0.2, z - 0.6]
  await lookFrom(game, from, [x, z])
  const before = (await middle(game, 60)).map(({ light }) => light)
  // The inside of the holes.
  const inside = before.flatMap((light, n) => (light < mean(before) * 0.45 ? [n] : []))
  expect(inside.length).toBeGreaterThan(30)
  const raised = await game.page.evaluate(([x, z]) => {
    const strumyk = window.__strumyk!
    strumyk.heap(x!, (z! - strumyk.zAt(x!, 0)) / (strumyk.zAt(x!, 1) - strumyk.zAt(x!, 0)), 0.004)
    return strumyk.dugAt(x!, z!)
  }, [x, z])
  await lookFrom(game, from, [x, z], raised)
  const after = (await middle(game, 60)).map(({ light }) => light)
  // Loose soil has dark gaps as well, but not just there.
  expect(mean(inside.map((n) => after[n]!))).toBeGreaterThan(mean(after) * 0.6)
})

test('a tree beside the wallow has mud on its bark, low down and on the side toward it', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
  const { frame, trees } = WALLOWS[0]!
  // The beech: its bark is smooth, and nothing stands before it.
  const { x, z, radius } = rubbedTrees(WALLOWS[0]!)[trees.findIndex(({ at }) => at[0] > 0)]!
  const away = Math.hypot(frame.x - x, frame.z - z)
  const [toX, toZ] = [(frame.x - x) / away, (frame.z - z) / away]
  /** Bark is as green as red. Mud is brown. */
  const brown = async (side: 1 | -1, rise: number): Promise<number> => {
    await lookFrom(game, [x + toX * side * 1.2, z + toZ * side * 1.2], [x + toX * side * radius, z + toZ * side * radius], rise)
    return mean((await middle(game, 40)).map(({ red, green }) => red - green))
  }
  const [mud, above, behind] = [await brown(1, 0.3), await brown(1, 1.3), await brown(-1, 0.3)]
  expect(mud).toBeGreaterThan(above * 1.5)
  expect(mud).toBeGreaterThan(behind * 1.5)
})
