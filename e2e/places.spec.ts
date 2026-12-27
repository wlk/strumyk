import { createSpots } from '../src/world/spots'
import { FRAMES } from '../src/world/spots/places'
import { expect, test } from './game'

const { door, middle } = createSpots().spots.shelter

test.beforeEach(async ({ game }) => {
  await game.open('&season=lateAutumn&weather=overcast&wind=0')
})

test('somebody who crouches gets into the shelter of sticks', async ({ game }) => {
  const { page } = game
  await page.evaluate(([[x, z], [tx, tz]]) => {
    const g = window.__strumyk!
    g.standAt(x, z)
    g.look(Math.atan2(x - tx, z - tz), 0)
    g.advance(0.3)
  }, [door, middle] as const)
  await expect(page.getByTestId('map-caption')).toHaveText('Found: Shelter of sticks')
  await page.keyboard.down('KeyC')
  await page.keyboard.down('KeyW')
  const nearest = await page.evaluate(([x, z]) => {
    const g = window.__strumyk!
    return Math.min(...Array.from({ length: 240 }, () => {
      g.advance(1 / 60)
      const { feet } = g.state()
      return Math.hypot(feet.x - x, feet.z - z)
    }))
  }, middle)
  await page.keyboard.up('KeyW')
  await page.keyboard.up('KeyC')
  expect(nearest).toBeLessThan(0.4)
})

test('the places of the photos can be visited one after the other', async ({ game }) => {
  const { page } = game
  for (const { x, z } of Object.values(FRAMES)) {
    await page.evaluate(([px, pz]) => { const g = window.__strumyk!; g.standAt(px, pz); g.advance(0.5) }, [x, z] as const)
    const { feet } = await game.state()
    expect(Math.hypot(feet.x - x, feet.z - z)).toBeLessThan(2.5)
  }
  expect((await game.state()).discovered).toEqual(expect.arrayContaining(['sideBrook', 'paleTrunk', 'bentBough', 'poles', 'beechHollow', 'fallenGiant']))
})
