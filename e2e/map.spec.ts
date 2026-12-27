import type { Locator } from '@playwright/test'
import { expect, test } from './game'

/** What is drawn: shares of water and of the colour of the signs, and where the water lies (-1 to 1 from the middle, x to the right, y down). */
const look = (map: Locator) => map.evaluate((canvas: HTMLCanvasElement) => {
  const { width, height } = canvas
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
  const sum = { water: 0, signs: 0, x: 0, y: 0 }
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!]
    if (a < 255) continue
    if (r > 225 && g > 220 && b > 210) sum.signs++
    if (b <= r + 25 || g <= r + 15) continue
    sum.water++
    sum.x += ((i / 4) % width) / width * 2 - 1
    sum.y += Math.floor(i / 4 / width) / height * 2 - 1
  }
  const all = data.length / 4
  return { water: sum.water / all, signs: sum.signs / all, x: sum.x / Math.max(1, sum.water), y: sum.y / Math.max(1, sum.water) }
})

test.beforeEach(async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0&shovel=2')
})

test('the map shows the land from the start, and places only once they are found', async ({ game }) => {
  const { page } = game
  const [map, caption] = [page.getByTestId('map'), page.getByTestId('map-caption')]
  await expect(map).toHaveAttribute('aria-label', 'Map, facing east. Places found: none')
  await expect(caption).toHaveText('')
  const box = (await map.boundingBox())!
  const { width } = page.viewportSize()!
  expect(box.x + box.width, 'upper right corner').toBeGreaterThan(width - 30)
  expect(box.y).toBeLessThan(30)

  await expect.poll(async () => (await look(map)).water).toBeGreaterThan(0.01)
  const before = (await look(map)).signs

  await page.evaluate(() => { const g = window.__strumyk!; g.teleport(69, 1); g.advance(0.5) })
  await expect(caption).toHaveText('Found: Old oaks')
  await expect(map).toHaveAttribute('aria-label', /Places found: Old oaks$/)
  await expect.poll(async () => (await look(map)).signs).toBeGreaterThan(before + 0.002)
  expect((await game.state()).discovered).toEqual(['oaks'])
  await expect(caption, 'later only the name of the place').toHaveText('Old oaks', { timeout: 8000 })

  await page.evaluate(() => { const g = window.__strumyk!; g.teleport(85, 0); g.advance(0.5) })
  await expect(caption).toHaveText('')
  await expect(map).toHaveAttribute('aria-label', /Places found: Old oaks$/)
})

test('the way ahead is up: the stream moves around the map when the player turns', async ({ game }) => {
  const { page } = game
  const map = page.getByTestId('map')
  // On the right bank: the stream flows past to the north.
  await page.evaluate(() => { const g = window.__strumyk!; g.teleport(80, 8); g.look(0, 0); g.advance(0.2) })
  await expect.poll(async () => (await look(map)).y, 'facing north, the stream lies ahead').toBeLessThan(-0.15)
  await page.evaluate(() => window.__strumyk!.look(-Math.PI / 2, 0))
  await expect.poll(async () => (await look(map)).x, 'facing east, it lies on the left').toBeLessThan(-0.15)
  await page.evaluate(() => window.__strumyk!.look(Math.PI / 2, 0))
  await expect.poll(async () => (await look(map)).x, 'facing west, it lies on the right').toBeGreaterThan(0.15)
})

test('the news of a place waits while the game is paused', async ({ game }) => {
  const { page } = game
  const caption = page.getByTestId('map-caption')
  await page.evaluate(() => { const g = window.__strumyk!; g.teleport(69, 1); g.advance(0.5) })
  await expect(caption).toHaveText('Found: Old oaks')
  await page.keyboard.press('Tab')
  await page.waitForTimeout(5500)
  await page.getByTestId('play').click()
  await expect(caption).toBeVisible()
  await page.waitForTimeout(300)
  await expect(caption).toHaveText('Found: Old oaks')
})

test('the compass turns with the view, and the map leaves room for the settings', async ({ game }) => {
  const { page } = game
  const map = page.getByTestId('map')
  await page.evaluate(() => window.__strumyk!.look(0, 0))
  await expect(map).toHaveAttribute('aria-label', /facing north\./)
  await page.keyboard.down('ArrowRight')
  await expect(map).toHaveAttribute('aria-label', /facing east\./)
  await page.keyboard.up('ArrowRight')
  await page.keyboard.press('Tab')
  await expect(map).toBeHidden()
  await page.getByTestId('play').click()
  await expect(map).toBeVisible()
})

test('the map can be switched off in the settings, and stays off after a reload', async ({ game }) => {
  const { page } = game
  const [map, caption, box] = [page.getByTestId('map'), page.getByTestId('map-caption'), page.getByTestId('mapOn')]
  await game.menu()
  await expect(box).toBeChecked()
  // By keyboard alone, like everything else.
  await box.focus()
  await page.keyboard.press('Space')
  await expect(box).not.toBeChecked()
  await page.getByTestId('play').click()
  await expect(page.locator('.hud')).toBeVisible()
  await expect(map).toBeHidden()

  await page.evaluate(() => { const g = window.__strumyk!; g.teleport(69, 1); g.advance(0.5) })
  await expect(caption).toBeHidden()
  expect((await game.state()).discovered, 'places are found without the map as well').toEqual(['oaks'])

  await page.reload()
  await game.started()
  await expect(map).toBeHidden()

  await game.menu()
  await box.click()
  await page.getByTestId('play').click()
  await expect(map).toBeVisible()
  await expect(map).toHaveAttribute('aria-label', /Places found: Old oaks$/)
  await expect.poll(async () => (await look(map)).signs, 'drawn again').toBeGreaterThan(0.002)
  await expect(caption, 'old news are not told').toHaveText('Old oaks')
})
