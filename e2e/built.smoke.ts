import { expect, test } from '@playwright/test'
import type {} from '../src/game/testApi'

/** A runner of CI draws with its processor and has few cores. A computer with a graphics card needs about five seconds. */
const START = 240_000 // ms
/** A blank canvas compresses to almost nothing. */
const PICTURE = 60_000 // bytes
/** Drivers and Firefox tell how it could be faster. That is no mistake of the game. */
const ADVICE = /GL Driver Message \(OpenGL, Performance|incurring lazy initialization|no further warnings will be reported/

test('the built game starts, draws the forest and lets time pass', async ({ page }, report) => {
  const errors: string[] = []
  page.on('console', (message) => {
    const text = message.text()
    if (message.type() === 'error' || (/GL_INVALID|WebGL/.test(text) && !ADVICE.test(text))) errors.push(text)
  })
  page.on('pageerror', (error) => errors.push(String(error)))

  // Nobody can come in here, but what others are drawn with has to work in every engine. It is made behind the loading screen
  // if they are expected before the first picture, as by a guest of a room. Later it would take many pictures, and a runner needs seconds for each.
  await page.addInitScript(() => {
    const asking = setInterval(() => {
      if (!window.__strumyk) return
      try {
        window.__strumyk.expectOthers()
        clearInterval(asking)
      } catch { /* The forest is still growing. */ }
    }, 1)
  })
  // `walk=alone`: nobody is here to choose how to begin. The published game sounds by default, and the
  // configuration mutes only Chrome: Firefox and WebKit would be heard on the computer that runs this.
  await page.goto('/?test=1&walk=alone&quality=low&musicOn=false&effectsOn=false')
  // An error ends the wait at once, and the report shows it instead of minutes of nothing.
  await expect.poll(() => {
    expect(errors, 'console errors').toEqual([])
    return page.evaluate(() => Boolean(window.__strumyk?.ready && window.__strumyk.state().playing))
  }, { message: 'the walk begins', timeout: START }).toBe(true)

  // Otherwise the picture below would show the loading screen, and pass with an empty canvas behind it.
  await expect(page.getByTestId('loading')).toBeHidden({ timeout: START })

  const begun = await page.evaluate(() => window.__strumyk!.state())
  expect(begun.settings, 'nothing to hear').toMatchObject({ musicOn: false, effectsOn: false })
  expect(begun.draw!.triangles).toBeGreaterThan(100_000)
  await page.evaluate(() => window.__strumyk!.advance(1))
  const later = await page.evaluate(() => window.__strumyk!.state())
  expect(later.time - begun.time).toBeGreaterThan(0.9)

  // Skin and what is worn on the head were drawn once: only then the browser reports what is wrong with a shader.
  await expect.poll(() => page.evaluate(() => window.__strumyk!.view()!.isReady), { message: 'others can be drawn', timeout: START }).toBe(true)
  const shaders = await page.evaluate(() => ['skin', 'face'].filter((key) => window.__strumyk!.view()!.renderer.info.programs!.some(({ cacheKey }) => cacheKey.includes(key))))
  expect(shaders).toEqual(['skin', 'face'])

  // Kept with the results of the run: CI offers the pictures of all engines for download.
  const picture = await page.locator('#view').screenshot({ path: report.outputPath('picture.png') })
  expect(picture.byteLength).toBeGreaterThan(PICTURE)
  expect(errors, 'console errors').toEqual([])
})
