import { expect, test } from './game'

test('the weather changes by itself, slowly, and the next walk begins with the one that was chosen', async ({ game }) => {
  await game.open('&weatherChanges=true&season=summer&weather=clear&wind=0')
  const { page } = game
  const before = (await game.state()).environment
  await page.evaluate(() => { window.__strumyk!.turnWeather(); window.__strumyk!.advance(1) })
  const { settings, environment } = await game.state()
  expect(settings.weather).not.toBe('clear')
  // Nothing happens all of a sudden.
  expect(environment.sunIntensity).toBeGreaterThan(before.sunIntensity * 0.9)
  await game.advance(90)
  expect((await game.state()).environment.sunIntensity).toBeLessThan(before.sunIntensity * 0.3)

  await page.keyboard.press('Escape')
  await expect(page.getByTestId(`weather-${settings.weather}`)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('weatherChanges')).toBeChecked()
  // Something else is changed: it is saved together with the weather that the player chose, and not with that of the moment.
  await page.getByTestId('mapOn').click()
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('strumyk.settings.development.v1')!) as { readonly weather: string })
  expect(saved.weather).toBe('clear')

  await page.getByTestId('weatherChanges').click()
  await page.evaluate(() => { window.__strumyk!.turnWeather(); window.__strumyk!.advance(1) })
  expect((await game.state()).settings).toMatchObject({ weather: settings.weather, weatherChanges: false })
})
