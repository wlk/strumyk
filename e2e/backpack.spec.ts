import { expect, test } from './game'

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
