import type { Bone } from '../src/player/skeleton'
import { expect, test, type GamePage } from './game'

const HANDS: readonly Bone[] = ['left:hand', 'right:hand']
const FEET: readonly Bone[] = ['left:foot', 'right:foot']
/** Along the shadows of the sun. */
const AWAY_FROM_SUN = 2.48

const onScreen = (game: GamePage, bones: readonly Bone[]) =>
  game.page.evaluate((list) => list.map((bone) => window.__strumyk!.onScreen(bone)), bones)
const inPicture = async (game: GamePage, bones: readonly Bone[]): Promise<boolean> =>
  (await onScreen(game, bones)).every((at) => at !== null && Math.abs(at.x) < 1 && Math.abs(at.y) < 1)
const look = (game: GamePage, pitch: number, yaw = -Math.PI / 2) =>
  game.page.evaluate(([y, p]) => window.__strumyk!.look(y, p), [yaw, pitch] as const)

const hideBody = (game: GamePage) => game.page.evaluate(() => { window.__strumyk!.view()!.body.group.visible = false })

/** Average brightness, 0..1, of a part of the picture that is given in shares of its size. */
const brightness = async ({ page }: GamePage, [left, top, right, bottom]: readonly [number, number, number, number]): Promise<number> => {
  const { width, height } = page.viewportSize()!
  const clip = { x: left * width, y: top * height, width: (right - left) * width, height: (bottom - top) * height }
  const picture = (await page.screenshot({ clip })).toString('base64')
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, bitmap.width, bitmap.height)
    return pixels.reduce((sum, value, i) => (i % 4 === 3 ? sum : sum + value), 0) / (pixels.length * 0.75 * 255)
  }, picture)
}

test('hands are in the picture nearly always, feet when the player looks down', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
  await game.openGround()
  for (const pitch of [0.3, 0, -0.4, -0.8, -1.3]) {
    await look(game, pitch)
    await expect.poll(() => inPicture(game, ['left:finger10', 'right:finger10']), { message: `hands at ${pitch}` }).toBe(true)
  }
  await expect.poll(() => inPicture(game, [...FEET, 'left:shin', 'right:shin'])).toBe(true)
  const [left, right] = await onScreen(game, FEET)
  expect(left!.x).toBeLessThan(right!.x)
  await look(game, 0)
  await expect.poll(() => inPicture(game, FEET)).toBe(false)
})

test('the picture is seen from the head: nodding moves the eyes ahead and down, crouching lowers them', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
  await game.openGround()
  const eyes = () => game.page.evaluate(() => { const { x, y, z } = window.__strumyk!.view()!.camera.position; return { x, y, z } })
  const level = await eyes()
  const { feet } = await game.state()
  expect(level.y - feet.y).toBeGreaterThan(1.5)
  // The view goes along +x here.
  expect(level.x - feet.x).toBeGreaterThan(0.05)
  await look(game, -1.3)
  await expect.poll(async () => (await eyes()).y).toBeLessThan(level.y - 0.08)
  await look(game, 0)
  await game.page.keyboard.down('KeyC')
  await expect.poll(async () => (await eyes()).y).toBeLessThan(level.y - 0.5)
  expect(await inPicture(game, ['left:finger10', 'right:finger10'])).toBe(true)
  await game.page.keyboard.up('KeyC')
})

test('a hand closes around what is picked up', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
  const id = await game.presentItem('rock')
  await game.page.keyboard.press('KeyE')
  await game.page.waitForTimeout(500)
  const apart = await game.page.evaluate((n) => {
    const api = window.__strumyk!
    const rock = api.items().find((i) => i.id === n)!
    const hand = api.view()!.body.placeOf('right:hand')
    return Math.hypot(rock.x - hand.x, rock.y - hand.y, rock.z - hand.z)
  }, id)
  // An empty hand would be 0.36 m away while the player looks at the ground.
  expect(apart).toBeLessThan(0.22)
  expect(await inPicture(game, HANDS.slice(1))).toBe(true)
})

test('the body throws a shadow in the sun', async ({ game }) => {
  await game.open('&season=winter&weather=clear&wind=0')
  await game.openGround()
  await look(game, -0.45, AWAY_FROM_SUN)
  await game.page.waitForTimeout(400)
  const chest = [0.47, 0.78, 0.53, 0.92] as const
  const shadow = await brightness(game, chest)
  await hideBody(game)
  await game.page.waitForTimeout(400)
  expect(shadow).toBeLessThan((await brightness(game, chest)) * 0.93)
})

test('without sun the ground is darker around the feet', async ({ game }) => {
  // While it snows the sun is too weak for shadows: what is left is the shade under the open sky.
  await game.open('&season=winter&weather=snow&wind=0')
  await game.openGround()
  await look(game, -1.3)
  await game.page.waitForTimeout(600)
  const [left, right] = await onScreen(game, FEET)
  // Between and just ahead of the boots.
  const toes = Math.max(0.05, 0.5 - Math.max(left!.y, right!.y) / 2 - 0.14)
  const ground = [0.46, toes, 0.54, toes + 0.05] as const
  const shaded = await brightness(game, ground)
  await hideBody(game)
  await game.page.waitForTimeout(300)
  expect(shaded).toBeLessThan((await brightness(game, ground)) * 0.97)
})
