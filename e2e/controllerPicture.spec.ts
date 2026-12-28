import type { Page } from '@playwright/test'
import { FakeSteamController, FakeXbox } from './controllers'
import { expect, test } from './game'

/** Without `walk=`: the player is asked how to begin. */
const ASKING = '/?test=1&quality=low&season=lateAutumn&weather=overcast&wind=0'
/** From a small phone to a big screen. */
const SCREENS = [[360, 640], [568, 320], [734, 343], [820, 1180], [1000, 640], [1920, 1080]] as const
/** Seconds. From then on the picture goes with the first thing that the player does. */
const NOTICED = 2

/** The class of the picture until it begins to fade. While it does, it still counts as visible. */
const SHOWN = /\bon\b/

/** Every label, the controller and the message above them have to be on the screen, and apart from each other. */
const misfits = (page: Page): Promise<readonly string[]> => page.evaluate(() => {
  const parts = document.querySelectorAll('[data-testid=pad-chart] :is(li, .body), [data-testid=notice]')
  const boxes = [...parts].map((part) => ({ name: part.textContent || 'the controller', box: part.getBoundingClientRect() }))
  const cutOff = boxes.filter(({ box }) => box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight)
  const apart = (a: DOMRect, b: DOMRect): boolean => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top
  return [
    ...cutOff.map(({ name }) => `${name} is cut off`),
    ...boxes.flatMap((one, n) => boxes.slice(n + 1).filter((other) => !apart(one.box, other.box)).map((other) => `${one.name} lies on ${other.name}`)),
  ]
})

test('a picture says what the buttons do when a walk begins, until the player walks', async ({ game }) => {
  const { page } = game
  const [pad, picture, help] = [new FakeXbox(page), page.getByTestId('pad-chart'), page.locator('.hud')]
  await pad.plugIn()
  await page.goto(ASKING)
  await expect(page.getByTestId('start-alone')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('loading')).toBeHidden()
  // Nobody reads it while still choosing how to begin.
  await expect(picture).toBeHidden()
  await pad.press('a')
  await game.started()
  await expect(picture).toBeVisible()
  await expect(picture).toHaveAttribute('data-kind', 'standard')
  await expect(picture.getByRole('listitem').filter({ hasText: 'look, click to sit' })).toHaveText(/^Right stick/)
  await expect(help).toHaveCSS('opacity', '0')
  await game.advance(NOTICED)
  // Whoever looks at another window for a moment has not begun to play.
  await page.evaluate(() => dispatchEvent(new Event('blur')))
  await game.advance(0.1)
  await expect(picture).toHaveClass(SHOWN)

  await pad.sticks([0, -1])
  await expect(picture).toBeHidden()
  await pad.sticks([0, 0])
  await expect(help).toHaveCSS('opacity', '1')
  // From now on the list in the settings is enough.
  await pad.press('menu')
  await expect(page.getByTestId('play')).toBeVisible()
  await pad.press('b')
  await expect(page.getByTestId('play')).toBeHidden()
  await pad.press('lb')
  await expect(picture).not.toHaveClass(SHOWN)
})

test('a Steam Controller has a picture of its own, also when the walk began without it', async ({ game }) => {
  const { page } = game
  const [steam, picture] = [new FakeSteamController(page), page.getByTestId('pad-chart')]
  await steam.plugIn(true)
  await game.open()
  await expect(picture).toBeHidden()
  await steam.switchOn()
  const press = async (button: 'menu' | 'b'): Promise<void> => {
    await steam.fingers({ down: [button] })
    await steam.fingers({})
  }
  // The first button of all is the one for the settings: the picture has to wait until they are closed.
  await press('menu')
  await expect(page.getByTestId('play')).toBeVisible()
  await expect(picture).toBeHidden()
  await press('menu')
  await expect(page.getByTestId('play')).toBeHidden()
  await expect(picture).toBeVisible()
  await expect(picture).toHaveAttribute('data-kind', 'steam')
  for (const name of ['Right pad', 'Left grip', 'Right grip']) await expect(picture.getByRole('listitem').filter({ hasText: name })).toBeVisible()
  await game.advance(NOTICED)
  await press('b')
  await expect.poll(async () => (await game.state()).crouching).toBe(true)
  await expect(picture).toBeHidden()
})

test('the pictures of the controllers fit on every screen, also below a message', async ({ game }) => {
  const { page } = game
  const [pad, steam, picture] = [new FakeXbox(page), new FakeSteamController(page), page.getByTestId('pad-chart')]
  await pad.plugIn()
  await steam.plugIn(true)
  // As in a browser that does not count the buttons of a controller as somebody who may switch the sound on.
  await page.addInitScript(() => Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: false } }))
  await game.open('&effectsOn=true')
  const fits = async (kind: string): Promise<void> => {
    await expect(picture).toHaveAttribute('data-kind', kind)
    expect(await picture.getByRole('listitem').count()).toBeGreaterThan(10)
    for (const [width, height] of SCREENS) {
      await page.setViewportSize({ width, height })
      expect(await misfits(page), `${kind} at ${width} × ${height}`).toEqual([])
    }
  }
  // Browsers tell of a controller only after a button was pressed.
  await pad.press('lb')
  await expect(page.getByTestId('notice')).toContainText('allows sound only after that')
  await fits('standard')
  await steam.switchOn()
  await steam.fingers({ down: ['lb'] })
  await fits('steam')
})

test.describe('with a touch screen', () => {
  test.use({ hasTouch: true })

  test('the picture of the controller never covers the buttons for fingers', async ({ game }) => {
    const { page } = game
    const [pad, picture] = [new FakeXbox(page), page.getByTestId('pad-chart')]
    await pad.plugIn()
    await game.open()
    await pad.press('lb')
    await expect(picture).toBeVisible()
    await page.touchscreen.tap(500, 200)
    await expect(picture).toBeHidden()
    await expect(page.getByTestId('touch-menu')).toBeVisible()
    await expect(page.locator('.hud')).toHaveCSS('opacity', '1')
  })
})
