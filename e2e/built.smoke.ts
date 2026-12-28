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

  // `walk=alone`: nobody is here to choose how to begin.
  await page.goto('/?test=1&walk=alone&quality=low')
  // An error ends the wait at once, and the report shows it instead of minutes of nothing.
  await expect.poll(() => {
    expect(errors, 'console errors').toEqual([])
    return page.evaluate(() => Boolean(window.__strumyk?.ready && window.__strumyk.state().playing))
  }, { message: 'the walk begins', timeout: START }).toBe(true)

  // Otherwise the picture below would show the loading screen, and pass with an empty canvas behind it.
  await expect(page.getByTestId('loading')).toBeHidden({ timeout: START })

  const begun = await page.evaluate(() => window.__strumyk!.state())
  expect(begun.draw!.triangles).toBeGreaterThan(100_000)
  await page.evaluate(() => window.__strumyk!.advance(1))
  const later = await page.evaluate(() => window.__strumyk!.state())
  expect(later.time - begun.time).toBeGreaterThan(0.9)

  // Nobody can come in here, but the shaders of their skin and of what they wear on their heads have to work in every engine.
  await page.evaluate(() => window.__strumyk!.expectOthers())
  const shaders = () => page.evaluate(() => ['skin', 'face'].filter((key) => window.__strumyk!.view()!.renderer.info.programs!.some(({ cacheKey }) => cacheKey.includes(key))))
  await expect.poll(shaders, { message: 'shaders for faces', timeout: START }).toEqual(['skin', 'face'])
  // Only drawing with them shows whether they work: the browser reports what is wrong with a shader when it is used.
  await expect.poll(() => page.evaluate(() => window.__strumyk!.view()!.isReady), { message: 'faces are drawn', timeout: START }).toBe(true)

  // Kept with the results of the run: CI offers the pictures of all engines for download.
  const picture = await page.locator('#view').screenshot({ path: report.outputPath('picture.png') })
  expect(picture.byteLength).toBeGreaterThan(PICTURE)
  expect(errors, 'console errors').toEqual([])
})
