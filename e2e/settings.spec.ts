import { expect, test, TEST_PAGE } from './game'

const SEASONS = ['spring', 'summer', 'autumn', 'lateAutumn', 'winter'] as const
const WEATHERS = ['clear', 'overcast', 'fog', 'rain', 'snow'] as const
const IMPOSSIBLE: Readonly<Record<string, readonly string[]>> = { spring: ['snow'], summer: ['snow'], autumn: ['snow'], lateAutumn: [], winter: ['rain'] }

for (const season of SEASONS) {
  test(`${season}: every fitting weather can be drawn`, async ({ game }) => {
    await game.open()
    await game.menu()
    await game.page.getByTestId(`season-${season}`).click()
    for (const weather of WEATHERS) {
      const button = game.page.getByTestId(`weather-${weather}`)
      if (IMPOSSIBLE[season]!.includes(weather)) {
        await expect(button).toBeDisabled()
        continue
      }
      await button.click()
      await game.page.evaluate(() => window.__strumyk!.settle())
      await game.page.waitForTimeout(250)
      const { settings } = await game.state()
      expect(settings).toMatchObject({ season, weather })
      const picture = await game.page.locator('#view').screenshot()
      expect(picture.byteLength, weather).toBeGreaterThan(40_000)
    }
  })
}

test('settings survive a reload', async ({ game }) => {
  await game.page.goto(TEST_PAGE)
  await game.started()
  await game.menu()
  await game.page.getByTestId('season-winter').click()
  await game.page.getByTestId('weather-clear').click()
  await game.page.getByTestId('musicOn').click()
  await game.page.getByTestId('music').fill('0.2')
  await game.page.reload()
  await game.started()
  expect((await game.state()).settings).toMatchObject({ season: 'winter', weather: 'clear', music: 0.2, musicOn: true, effectsOn: false })
  await expect(game.page.getByTestId('season-winter')).toHaveAttribute('aria-pressed', 'true')
})

test('music follows season and weather', async ({ game }) => {
  await game.open('&season=lateAutumn&weather=fog')
  const piece = async () => (await game.state()).piece
  await game.page.keyboard.press('KeyW') // sound starts with the first key
  await expect.poll(piece).toMatchObject({ season: 'lateAutumn', weather: 'fog', region: 'forest', changes: 1 })
  await game.page.keyboard.press('KeyN') // next season
  await expect.poll(piece).toMatchObject({ season: 'winter', weather: 'fog', changes: 2 })
  await game.page.keyboard.press('KeyN')
  await game.page.keyboard.press('KeyN')
  for (let i = 0; i < 2; i++) await game.page.keyboard.press('KeyB') // rain, clear: no snow in summer
  expect((await game.state()).settings).toMatchObject({ season: 'summer', weather: 'clear' })
  await expect.poll(piece).toMatchObject({ season: 'summer', weather: 'clear', region: 'forest' })
})

test('music follows the land, once the bar is over', async ({ game }) => {
  await game.open('&season=spring&weather=clear')
  const piece = async () => (await game.state()).piece
  await game.page.keyboard.press('KeyW')
  await expect.poll(piece).toMatchObject({ region: 'forest', changes: 1 })
  await game.page.evaluate(() => window.__strumyk!.teleport(220, 8))
  await expect.poll(piece, { timeout: 15_000 }).toMatchObject({ season: 'spring', region: 'open', changes: 2 })
})

test('music and sound effects are switched off and on separately', async ({ game }) => {
  const { page } = game
  const loud = async () => {
    const { music, effects } = (await game.state()).sound!
    return { music: music > 0.05, effects: effects > 0.05 }
  }
  const [music, effects] = [page.getByTestId('musicOn'), page.getByTestId('effectsOn')]
  await page.goto(TEST_PAGE)
  await game.started()
  await game.menu()
  // Development versions, such as this one, are silent until somebody ticks a box.
  await expect(music).not.toBeChecked()
  await expect(effects).not.toBeChecked()
  await expect(page.getByTestId('music')).toBeDisabled()
  expect((await game.state()).sound).toEqual({ music: 0, effects: 0 })
  await music.click()
  await effects.click()
  await expect.poll(loud).toEqual({ music: true, effects: true })

  await page.getByText('Music', { exact: true }).click()
  await expect(music).not.toBeChecked()
  await expect(page.getByTestId('music')).toBeDisabled()
  await expect(page.getByTestId('volume')).toBeEnabled()
  await expect.poll(loud).toEqual({ music: false, effects: true })

  await effects.focus()
  await page.keyboard.press('Space')
  await expect(effects).not.toBeChecked()
  await expect.poll(loud).toEqual({ music: false, effects: false })
  await music.click()
  await expect.poll(loud).toEqual({ music: true, effects: false })

  await page.reload()
  await game.started()
  await game.menu()
  await expect(music).toBeChecked()
  await expect(effects).not.toBeChecked()
  await expect.poll(loud).toEqual({ music: true, effects: false })
})

test('Tab opens the panel, stops the walk and continues afterwards', async ({ game }) => {
  await game.open()
  await game.page.keyboard.press('Tab')
  await expect(game.page.getByTestId('play')).toHaveText('Continue')
  await expect(game.page.getByTestId('version')).toHaveText('Development version')
  expect((await game.state()).playing).toBe(false)
  await game.page.getByTestId('play').click()
  await expect(game.page.getByTestId('play')).toBeHidden()
})

test('a click anywhere on the picture goes on, too, also from the backpack', async ({ game }) => {
  const { page } = game
  await game.open()
  const { width, height } = page.viewportSize()!
  // Beside the settings, below the map in the corner, and where the bar with the backpack is.
  for (const [x, y] of [[0.7, 0.5], [0.97, 0.06], [0.6, 0.95]] as const) {
    await game.menu()
    expect((await game.state()).playing).toBe(false)
    await page.mouse.click(width * x, height * y)
    await expect(page.getByTestId('play'), `${x}, ${y}`).toBeHidden()
    expect((await game.state()).playing).toBe(true)
  }
  await page.keyboard.press('KeyI')
  await expect(page.getByTestId('backpack')).toBeVisible()
  await page.mouse.click(width * 0.05, height * 0.5)
  await expect(page.getByTestId('backpack')).toBeHidden()
  expect((await game.state()).playing).toBe(true)
})

test('a press that began before the settings opened, or on a slider, does not close them', async ({ game }) => {
  const { page } = game
  await game.open()
  const { width, height } = page.viewportSize()!
  await page.mouse.move(width * 0.7, height * 0.5)
  await page.mouse.down()
  await game.menu()
  await page.mouse.up()
  await expect(page.getByTestId('play')).toBeVisible()
  const slider = (await page.getByTestId('wind').boundingBox())!
  await page.mouse.move(slider.x + slider.width / 2, slider.y + slider.height / 2)
  await page.mouse.down()
  await page.mouse.move(width * 0.7, height * 0.5, { steps: 4 })
  await page.mouse.up()
  await expect(page.getByTestId('play')).toBeVisible()
})

test('picture quality can be changed during the game', async ({ game }) => {
  await game.open()
  const before = (await game.state()).draw!.triangles
  await game.menu()
  // Two choices in a row: the last one counts.
  await game.page.getByTestId('quality-high').click()
  await game.page.getByTestId('quality-medium').click()
  await expect.poll(async () => (await game.state()).draw?.triangles ?? 0, { timeout: 15_000 }).toBeGreaterThan(before * 1.2)
})

test('a failed change of the picture quality is shown, even when the panel was closed', async ({ game }) => {
  await game.open()
  await game.page.route('**/textures/**', (route) => route.abort())
  await game.page.evaluate(() => window.__strumyk!.set({ quality: 'medium' }))
  await expect(game.page.getByText('Changing the picture quality failed')).toBeVisible()
  expect((await game.state()).playing).toBe(false)
  // The blocked downloads are logged; nothing else may be.
  expect(game.errors.splice(0).filter((text) => !/ERR_FAILED|texture|load/i.test(text))).toEqual([])
})
