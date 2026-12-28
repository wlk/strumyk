import { expect, test, type GamePage } from './game'

const QUIET = '&season=lateAutumn&weather=overcast&wind=0'

test.describe('things on the ground', () => {
  test.beforeEach(async ({ game }) => {
    await game.open(QUIET)
  })

  for (const kind of ['rock', 'stick', 'bark', 'fungus', 'moss'] as const) {
    test(`${kind} can be picked up and thrown`, async ({ game }) => {
      const id = await game.presentItem(kind)
      await expect(game.page.getByTestId('prompt')).toContainText(`Pick up the ${kind}`)
      await game.page.keyboard.press('KeyE')
      expect((await game.state()).hands).toMatchObject({ mode: 'holding', itemId: id })
      await game.page.evaluate(() => window.__strumyk!.look(-Math.PI / 2, 0.25))
      const { feet } = await game.state()
      await game.page.keyboard.down('KeyF')
      await expect(game.page.getByTestId('power')).toBeVisible()
      await game.page.waitForTimeout(700)
      await game.page.keyboard.up('KeyF')
      await game.page.waitForTimeout(1500)
      const landed = await game.item(id)
      expect((await game.state()).hands.mode).toBe('empty')
      expect(Math.hypot(landed.x - feet.x, landed.z - feet.z)).toBeGreaterThan(2.5)
    })
  }

  test('a kick sends a small log rolling, and a heavy trunk stays nearly where it lies', async ({ game }) => {
    await game.openGround()
    /** Lays the lightest or the heaviest log of the forest across the way, kicks it, and tells how far it went, metres. */
    const kicked = async (which: 'lightest' | 'heaviest'): Promise<{ readonly way: number; readonly mass: number }> => {
      const id = await game.page.evaluate((wanted) => {
        const g = window.__strumyk!
        const { feet } = g.state()
        const logs = g.items().filter(({ kind }) => kind === 'log').sort((a, b) => a.mass - b.mass)
        const log = wanted === 'lightest' ? logs[0]! : logs.at(-1)!
        g.moveItem(log.id, feet.x + 0.85, feet.y + 0.35, feet.z, Math.PI / 2)
        g.advance(2.5)
        return log.id
      }, which)
      const before = await game.item(id)
      await game.page.keyboard.press('KeyF')
      await game.advance(3)
      const after = await game.item(id)
      // Out of the way of the next one.
      await game.page.evaluate(([n, x, y, z]) => { window.__strumyk!.moveItem(n!, x! - 8, y! + 0.4, z!) }, [id, before.x, before.y, before.z])
      return { way: Math.hypot(after.x - before.x, after.z - before.z), mass: before.mass }
    }
    const [light, heavy] = [await kicked('lightest'), await kicked('heaviest')]
    expect(light.mass).toBeLessThan(12)
    expect(heavy.mass).toBeGreaterThan(100)
    // The ground is uneven here, and a small log rolls back a little from where it got to.
    expect(light.way).toBeGreaterThan(0.2)
    expect(heavy.way).toBeLessThan(0.05)
  })

  test('a rock thrown at a tree bounces back and shakes it', async ({ game }) => {
    const id = await game.presentItem('rock')
    await game.page.keyboard.press('KeyE')
    const tree = await game.faceTree(3.4)
    const { feet } = await game.state()
    await game.page.waitForTimeout(100)
    await game.hold('KeyF', 1000)
    let closest = Infinity
    for (let i = 0; i < 12; i++) {
      const p = await game.item(id)
      closest = Math.min(closest, Math.hypot(p.x - tree.x, p.z - tree.z))
      await game.page.waitForTimeout(80)
    }
    const landed = await game.item(id)
    const toTree = Math.hypot(tree.x - feet.x, tree.z - feet.z)
    const along = ((landed.x - feet.x) * (tree.x - feet.x) + (landed.z - feet.z) * (tree.z - feet.z)) / toTree
    expect(closest, 'rock reached the trunk').toBeLessThan(1.1)
    expect(along, 'rock stayed on this side of the trunk').toBeLessThan(toTree - 0.2)
  })

  test('a tap hits the tree with the rock and keeps it in the hand', async ({ game }) => {
    const id = await game.presentItem('rock')
    await game.page.keyboard.press('KeyE')
    await game.page.evaluate(() => { window.__strumyk!.set({ weather: 'rain' }); window.__strumyk!.settle(); window.__strumyk!.advance(6) })
    await game.faceTree(1.2)
    // Splashes of the time that was skipped are still in the air.
    await expect.poll(() => game.particles('drop')).toBeLessThan(150)
    const before = await game.particles('drop')
    await game.page.keyboard.press('KeyF')
    await expect.poll(async () => (await game.particles('drop')) - before).toBeGreaterThan(40)
    expect((await game.state()).hands).toMatchObject({ mode: 'holding', itemId: id })
  })

  test('with a rock in the hand and a branch ahead, the rock can still be put down', async ({ game }) => {
    const rock = await game.presentItem('rock')
    await game.page.keyboard.press('KeyE')
    const branch = await game.presentItem('branch')
    await expect(game.page.getByTestId('prompt')).toContainText('put the rock down first')
    await expect(game.page.getByTestId('hand-keys')).toContainText('put down')
    await game.page.keyboard.press('KeyG')
    expect((await game.state()).hands.mode).toBe('empty')
    await expect(game.page.getByTestId('hand-keys')).toBeEmpty()
    const [feet, lying] = [(await game.state()).feet, await game.item(rock)]
    expect(Math.hypot(lying.x - feet.x, lying.z - feet.z)).toBeLessThan(1.6)
    const at = await game.item(branch)
    await game.page.evaluate(({ x, y, z }) => { window.__strumyk!.lookAt(x, y, z); window.__strumyk!.advance(0.05) }, at)
    await expect(game.page.getByTestId('prompt')).toContainText('Hold to drag the branch')
  })

  test('a rock that is put down goes a little toward where the player looks', async ({ game }) => {
    const id = await game.presentItem('rock')
    await game.page.keyboard.press('KeyE')
    // Lifted, and the player looks across the open ground: downstream is ahead with this yaw.
    await game.page.evaluate(() => { window.__strumyk!.advance(2); window.__strumyk!.look(-Math.PI / 2, -0.3); window.__strumyk!.advance(0.5) })
    const held = await game.item(id)
    await game.page.keyboard.press('KeyG')
    expect((await game.state()).hands.mode).toBe('empty')
    await game.advance(0.3)
    const put = await game.item(id)
    expect(put.x - held.x).toBeGreaterThan(0.1)
    expect(Math.hypot(put.x - held.x, put.z - held.z)).toBeLessThan(1)
  })

  test('whoever crouches lays a rock exactly where they look', async ({ game }) => {
    const id = await game.presentItem('rock')
    await game.page.keyboard.press('KeyE')
    await game.advance(2)
    // Together with G this is a shortcut of the browser, which must not get it.
    await game.page.keyboard.down('ControlLeft')
    await expect.poll(async () => (await game.state()).crouching).toBe(true)
    await game.page.evaluate(() => { window.__strumyk!.look(-Math.PI / 2, -0.9); window.__strumyk!.advance(1) })
    await game.page.keyboard.press('KeyG')
    expect((await game.state()).hands.mode).toBe('empty')
    await game.advance(2)
    await game.page.keyboard.up('ControlLeft')
    const [{ feet }, put] = [await game.state(), await game.item(id)]
    // The eyes of somebody who crouches look down at a spot about 70 cm ahead with this pitch.
    expect(put.x - feet.x).toBeGreaterThan(0.5)
    expect(put.x - feet.x).toBeLessThan(0.95)
    expect(Math.abs(put.z - feet.z)).toBeLessThan(0.06)
  })

  test('a broken branch is dragged as long as the key is held', async ({ game }) => {
    const id = await game.presentItem('branch')
    await expect(game.page.getByTestId('prompt')).toContainText('Hold to drag the branch')
    await game.page.keyboard.down('KeyE')
    expect((await game.state()).hands).toMatchObject({ mode: 'dragging', itemId: id })
    const from = await game.item(id)
    await game.hold('KeyS', 2200)
    const to = await game.item(id)
    expect((await game.state()).hands.mode).toBe('dragging')
    expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeGreaterThan(0.8)
    await game.page.keyboard.up('KeyE')
    expect((await game.state()).hands.mode).toBe('empty')
  })

  test('opening the settings lets go of a dragged branch', async ({ game }) => {
    const id = await game.presentItem('branch')
    await game.page.keyboard.down('KeyE')
    expect((await game.state()).hands).toMatchObject({ mode: 'dragging', itemId: id })
    await game.menu()
    expect((await game.state()).hands.mode).toBe('empty')
    await game.page.keyboard.up('KeyE')
  })
})

test.describe('things that go into the stream', () => {
  /** Stands on the bank with a rock in the hand and looks at the water two steps downstream. */
  const atTheStream = async (game: GamePage): Promise<void> => {
    await game.presentItem('rock')
    await game.page.keyboard.press('KeyE')
    await game.page.evaluate(() => {
      const api = window.__strumyk!
      api.teleport(36, -1.4)
      api.advance(0.5)
      const x = api.state().feet.x + 1.6
      api.lookAt(x, api.water(x, 0).surface!, api.zAt(x, 0))
      api.advance(0.1)
    })
  }

  test('a thrown rock splashes, muddies the water and wets the banks, and both are gone after a while', async ({ game }) => {
    await game.open('&season=summer&weather=clear&wind=0')
    await atTheStream(game)
    const { feet } = await game.state()
    /** Wet marks within reach of a splash at the feet of the player. Things settle into the stream elsewhere, too. */
    const marks = async () => (await game.wetMarks()).filter((mark) => Math.hypot(mark.x - feet.x, mark.z - feet.z) < 8)
    expect(await marks()).toHaveLength(0)
    await game.page.keyboard.down('KeyF')
    await game.page.waitForTimeout(350)
    await game.page.keyboard.up('KeyF')
    await expect.poll(() => game.particles('spray')).toBeGreaterThan(40)
    await expect.poll(async () => (await marks()).length).toBeGreaterThan(5)
    /** The muddiest water along the middle of the stream, from the player to a few steps downstream. */
    const muddiest = () => game.page.evaluate((from) => {
      const api = window.__strumyk!
      return Math.max(...Array.from({ length: 60 }, (_, n) => api.silt(from + n * 0.2, api.zAt(from + n * 0.2, 0)).here))
    }, feet.x)
    expect(await muddiest()).toBeGreaterThan(0.2)
    // The air is clear of water long before the ground is dry.
    await expect.poll(() => game.particles('spray')).toBe(0)
    expect((await marks()).length).toBeGreaterThan(5)
    for (let part = 0; part < 4; part++) await game.advance(30)
    expect(await marks()).toHaveLength(0)
    expect(await muddiest()).toBe(0)
  })
})

test.describe('walking through twigs', () => {
  /** Drops that appear while the player walks past a sapling. Time passes in steps, so a slow computer gets as far as a fast one. */
  const brush = async (game: import('./game').GamePage, query: string): Promise<number> => {
    await game.open(`&wind=0${query}`)
    const start = await game.page.evaluate(() => {
      const api = window.__strumyk!
      const sapling = api.trees().find(({ x }) => Math.abs(x - 57.8) < 0.01)!
      api.standAt(sapling.x - 1.7, sapling.z + 0.45)
      api.look(-Math.PI / 2, -0.1)
      api.advance(0.5)
      return api.state().feet.x
    })
    await game.page.keyboard.down('KeyW')
    // No picture is drawn meanwhile, so nothing lands and nothing drips from the trees above.
    const { drops, x } = await game.page.evaluate(() => {
      const api = window.__strumyk!
      const before = api.particles('drop')
      api.advance(1.2)
      return { drops: api.particles('drop') - before, x: api.state().feet.x }
    })
    await game.page.keyboard.up('KeyW')
    expect(x - start).toBeGreaterThan(1.5)
    return drops
  }

  test('brushes the rain off them', async ({ game }) => { expect(await brush(game, '&season=summer&weather=rain')).toBeGreaterThan(60) })
  test('brushes nothing off on a dry day', async ({ game }) => { expect(await brush(game, '&season=summer&weather=clear')).toBe(0) })
})

test.describe('shaking trees', () => {
  const shake = async (game: import('./game').GamePage, query: string) => {
    await game.open(query)
    await game.advance(4)
    const tree = await game.faceTree(1.3)
    await expect(game.page.getByTestId('prompt')).toContainText('Shake the tree')
    const before = { drop: await game.particles('drop'), snow: await game.particles('snow') }
    await game.page.keyboard.press('KeyE')
    // Nothing falls before the hands have reached the trunk.
    await game.advance(0.5)
    return { tree, drop: (await game.particles('drop')) - before.drop, snow: (await game.particles('snow')) - before.snow }
  }

  test('wet tree: water drops fall', async ({ game }) => {
    const { drop, snow } = await shake(game, '&season=lateAutumn&weather=rain')
    expect(drop).toBeGreaterThan(80)
    expect(snow).toBe(0)
  })

  test('winter: snow falls', async ({ game }) => {
    const { drop, snow } = await shake(game, '&season=winter&weather=snow')
    expect(snow).toBeGreaterThan(50)
    expect(drop).toBeLessThan(40)
  })

  test('dry summer tree: neither', async ({ game }) => {
    const { drop, snow } = await shake(game, '&season=summer&weather=clear')
    expect(drop).toBeLessThanOrEqual(0) // splashes from the stream may still be fading
    expect(snow).toBe(0)
  })
})
