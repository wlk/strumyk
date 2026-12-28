import type { Mesh } from 'three'
import type { Bone } from '../src/player/skeleton'
import { CLOTH } from '../src/render/bodyShape'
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

const hideBody = (game: GamePage) => game.page.evaluate(() => { window.__strumyk!.body()!.group.visible = false })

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

const FINGERS: readonly Bone[] = ['left:finger10', 'right:finger10']

test('hands and feet are in the picture when the player looks down, and nothing is in the way of who looks ahead', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
  await game.openGround()
  for (const pitch of [0.3, 0, -0.3]) {
    await look(game, pitch)
    for (const finger of FINGERS) await expect.poll(() => inPicture(game, [finger]), { message: `${finger} at ${pitch}` }).toBe(false)
  }
  for (const pitch of [-1, -1.3]) {
    await look(game, pitch)
    await expect.poll(() => inPicture(game, FINGERS), { message: `hands at ${pitch}` }).toBe(true)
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
  // The hands lie on the thighs.
  await look(game, -0.9)
  await expect.poll(() => inPicture(game, FINGERS)).toBe(true)
  await game.page.keyboard.up('KeyC')
})

/** Distance between a hand and the middle of a thing, and height of the thing above the feet, metres. */
const fromHand = (game: GamePage, bone: Bone, id: number) =>
  game.page.evaluate(([name, n]) => {
    const api = window.__strumyk!
    const thing = api.items().find((i) => i.id === n)!
    const hand = api.body()!.placeOf(name)
    return { apart: Math.hypot(thing.x - hand.x, thing.y - hand.y, thing.z - hand.z), height: thing.y - api.state().feet.y }
  }, [bone, id] as const)

test('a hand reaches for a rock where it lies, closes around it and lifts it', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
  const id = await game.presentItem('rock')
  await game.page.keyboard.press('KeyE')
  // The hand comes down to the rock. An empty one would be 0.36 m away while the player looks at the ground.
  await expect.poll(async () => { const { apart, height } = await fromHand(game, 'right:hand', id); return apart < 0.22 && height < 0.7 }, { intervals: [30] }).toBe(true)
  await expect.poll(async () => (await fromHand(game, 'right:hand', id)).height).toBeGreaterThan(0.8)
  expect((await fromHand(game, 'right:hand', id)).apart).toBeLessThan(0.22)
  expect(await inPicture(game, HANDS.slice(1))).toBe(true)
})

test('both hands take hold of a branch, and stay on it while it is dragged', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
  const id = await game.presentItem('branch')
  await game.page.keyboard.down('KeyE')
  await game.advance(1.5)
  await game.hold('KeyS', 800)
  for (const hand of HANDS) expect((await fromHand(game, hand, id)).apart, hand).toBeLessThan(0.6)
  // A branch that points at the player goes past the hip, with one hand ahead and the other one beside the body.
  await look(game, -0.7)
  await expect.poll(async () => (await inPicture(game, ['left:hand'])) || (await inPicture(game, ['right:hand']))).toBe(true)
  await look(game, -1.2)
  await expect.poll(() => inPicture(game, HANDS)).toBe(true)
})

/** Where the right hand is in every picture of the next seconds, seen from the eyes. The view goes along +x. */
const wayOfHand = (game: GamePage, seconds: number) =>
  game.page.evaluate((duration) => new Promise<readonly { readonly ahead: number; readonly up: number }[]>((resolve) => {
    const places: { readonly ahead: number; readonly up: number }[] = []
    const begin = performance.now()
    const look = (): void => {
      const { camera } = window.__strumyk!.view()!
      const at = window.__strumyk!.body()!.placeOf('right:hand')
      places.push({ ahead: at.x - camera.position.x, up: at.y - camera.position.y })
      if (performance.now() - begin < duration * 1000) requestAnimationFrame(look)
      else resolve(places)
    }
    look()
  }), seconds)

test('the arm is drawn back for a throw and swings forward with the rock', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
  const id = await game.presentItem('rock')
  await game.page.keyboard.press('KeyE')
  await game.advance(1.6)
  await look(game, 0)
  const carried = (await wayOfHand(game, 0.4)).at(-1)!
  await game.page.keyboard.down('KeyF')
  let drawn = carried
  await expect.poll(async () => { drawn = (await wayOfHand(game, 0.1)).at(-1)!; return drawn.ahead < carried.ahead - 0.2 && drawn.up > carried.up + 0.1 }).toBe(true)
  const swing = wayOfHand(game, 1.5)
  await game.page.keyboard.up('KeyF')
  expect(Math.max(...(await swing).map(({ ahead }) => ahead))).toBeGreaterThan(drawn.ahead + 0.2)
  await expect.poll(async () => (await fromHand(game, 'right:hand', id)).apart).toBeGreaterThan(2)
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

test('whoever walks from late autumn into summer gets warm: jacket and gloves are gone, in the winter they come back', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast')
  /** What legs, chest and hands of the own body are covered with. */
  const worn = (): Promise<readonly (number | undefined)[]> =>
    game.page.evaluate(() => window.__strumyk!.body()!.group.children.slice(0, 3).map((mesh) => (mesh as Mesh).geometry.getAttribute('aCloth')?.getX(0)))
  expect(await worn()).toEqual([CLOTH.trousers, CLOTH.jacket, CLOTH.gloves])
  await game.page.evaluate(() => window.__strumyk!.set({ season: 'summer' }))
  await expect.poll(worn, { timeout: 30_000 }).toEqual([CLOTH.trousers, CLOTH.shirt, CLOTH.skin])
  await game.page.evaluate(() => window.__strumyk!.set({ season: 'winter' }))
  await expect.poll(worn, { timeout: 30_000 }).toEqual([CLOTH.trousers, CLOTH.down, CLOTH.gloves])
})
