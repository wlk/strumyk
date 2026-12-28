import { expect, test, type GamePage } from './game'

/** What the picture in a slot shows: how much of it the thing covers, 0..1, whether a corner is empty, and all of it as text. */
const pictureIn = ({ page }: GamePage, id: string) => page.getByTestId(id).locator('canvas').evaluate((element) => {
  const canvas = element as HTMLCanvasElement
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  const covered = data.filter((value, n) => n % 4 === 3 && value > 128).length / (data.length / 4)
  return { covered, corner: data[3], all: canvas.toDataURL() }
})
const seenIn = async (game: GamePage, id: string) => {
  await expect.poll(async () => (await pictureIn(game, id)).covered).toBeGreaterThan(0.03)
  return pictureIn(game, id)
}

test.beforeEach(async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
})

test('things go into the backpack and come back with the number keys', async ({ game }) => {
  const getByTestId = (id: string) => game.page.getByTestId(id)
  const id = await game.presentItem('rock')
  await game.page.keyboard.press('KeyE')
  await expect(getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
  await game.page.keyboard.press('KeyR')
  await expect(getByTestId('hand')).toHaveAttribute('data-kind', '')
  await expect(getByTestId('slot-1')).toHaveAttribute('data-kind', 'rock')
  await game.presentItem('stick')
  await game.page.keyboard.press('KeyE')
  await game.page.keyboard.press('KeyR')
  await expect(getByTestId('slot-2')).toHaveAttribute('data-kind', 'stick')
  await game.page.keyboard.press('Digit1')
  expect((await game.state()).hands).toMatchObject({ mode: 'holding', itemId: id })
  await game.page.keyboard.press('Digit2')
  await expect(getByTestId('hand')).toHaveAttribute('data-kind', 'stick')
  await expect(getByTestId('slot-1')).toHaveAttribute('data-kind', 'rock')
})

test('bark, fungi and moss have a slot each, with a picture and a name', async ({ game }) => {
  for (const [n, kind] of (['bark', 'fungus', 'moss'] as const).entries()) {
    await game.presentItem(kind)
    await game.page.keyboard.press('KeyE')
    await game.page.keyboard.press('KeyR')
    await expect(game.page.getByTestId(`slot-${n + 1}`)).toHaveAttribute('data-kind', kind)
  }
  await game.page.keyboard.press('KeyI')
  for (const name of ['Bark', 'Fungus', 'Moss']) await expect(game.page.getByTestId('backpack')).toContainText(name)
})

test('I opens the backpack; things can be put down from there', async ({ game }) => {
  const id = await game.presentItem('rock')
  await game.page.keyboard.press('KeyE')
  await game.page.keyboard.press('KeyR')
  await game.page.keyboard.press('KeyI')
  const panel = game.page.getByTestId('backpack')
  await expect(panel).toContainText('Rock')
  expect((await game.state()).playing).toBe(false)
  await game.page.getByTestId('drop-1').click()
  await expect(panel).toContainText('Nothing yet')
  await game.page.keyboard.press('KeyI')
  await expect(panel).toBeHidden()
  expect((await game.state()).playing).toBe(true)
  const [{ feet }, rock] = [await game.state(), await game.item(id)]
  expect(Math.hypot(rock.x - feet.x, rock.z - feet.z)).toBeLessThan(2.5)
})

test('the bar and the backpack show the very things that were picked up', async ({ game }) => {
  const { page } = game
  const ids: number[] = []
  const pictures: string[] = []
  for (let n = 0; n < 2; n++) {
    ids.push(await game.presentItem('rock', 2 + n * 9))
    await page.keyboard.press('KeyE')
    await expect(page.getByTestId('hand')).toHaveAttribute('data-kind', 'rock')
    const { corner, all } = await seenIn(game, 'hand')
    expect(corner).toBe(0)
    pictures.push(all)
    await page.keyboard.press('KeyR')
    // The one that comes out first is on top.
    await expect(page.getByTestId('slot-1').locator('canvas')).toHaveAttribute('data-item', String(ids[n]))
    expect((await seenIn(game, 'slot-1')).all).toBe(all)
  }
  expect(pictures[0]).not.toBe(pictures[1])
  await page.keyboard.press('KeyI')
  await expect(page.getByTestId('backpack').locator('canvas')).toHaveAttribute('data-item', String(ids[1]))
  expect((await seenIn(game, 'backpack')).all).toBe(pictures[1])
  await page.getByTestId('drop-1').click()
  await expect(page.getByTestId('backpack').locator('canvas')).toHaveAttribute('data-item', String(ids[0]))
  expect((await seenIn(game, 'backpack')).all).toBe(pictures[0])
})
