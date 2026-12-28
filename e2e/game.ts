import { expect, test as base, type Page } from '@playwright/test'
import type {} from '../src/game/testApi'

/** Firefox tells how it could be faster. That is no mistake of the game. */
const ADVICE = /incurring lazy initialization|no further warnings will be reported/

/**
 * The game as the tests open it. `walk=alone` answers how to begin, so that the walk begins by itself: only tests of
 * the start screen leave it out. An address with a room in it needs neither.
 */
export const TEST_PAGE = '/?test=1&walk=alone&weatherChanges=false'

/** One loaded game per test. Any console error fails the test. */
export class GamePage {
  readonly errors: string[] = []

  constructor(readonly page: Page) {
    page.on('console', (message) => {
      const text = message.text()
      if (message.type() === 'error' || (/GL_INVALID|WebGL/.test(text) && !ADVICE.test(text))) this.errors.push(text)
    })
    page.on('pageerror', (error) => this.errors.push(String(error)))
  }

  /** The walk begins by itself once the forest has grown. */
  async open(query = ''): Promise<void> {
    await this.page.goto(`${TEST_PAGE}&quality=low${query}`)
    await this.started()
  }

  async started(): Promise<void> {
    await this.page.waitForFunction(() => window.__strumyk?.ready && window.__strumyk.state().playing, undefined, { timeout: 30_000 })
    // The walk begins under the last picture of the loading screen, which takes a moment to fade.
    await expect(this.page.getByTestId('loading')).toBeHidden()
  }

  async menu(): Promise<void> {
    await this.page.keyboard.press('Tab')
    await expect(this.page.getByTestId('play')).toBeVisible()
  }

  state() { return this.page.evaluate(() => window.__strumyk!.state()) }

  async hold(key: string, milliseconds: number): Promise<void> {
    await this.page.keyboard.down(key)
    await this.page.waitForTimeout(milliseconds)
    await this.page.keyboard.up(key)
  }

  advance(seconds: number) { return this.page.evaluate((s) => window.__strumyk!.advance(s), seconds) }
  particles(kind: 'drop' | 'snow' | 'ice' | 'spray') { return this.page.evaluate((k) => window.__strumyk!.particles(k), kind) }
  /** Water that splashed onto dry ground and has not dried yet. */
  async wetMarks() { return (await this.page.evaluate(() => window.__strumyk!.wetMarks())).marks }

  /** Stand on level ground at location 2 with no tree in the way. */
  openGround(): Promise<void> {
    return this.page.evaluate(() => {
      const game = window.__strumyk!
      const trees = game.trees()
      const x = Array.from({ length: 60 }, (_, i) => 52 + i * 0.5).find((at) =>
        trees.every((t) => Math.hypot(t.x - at - 0.7, t.z - game.zAt(at, -4)) > 1.6 && Math.hypot(t.x - at - 4, t.z - game.zAt(at, -4)) > 1.2))!
      game.teleport(x, -4)
      game.look(-Math.PI / 2, 0)
      game.advance(0.3)
    })
  }

  /** Put an item on open ground in front of the player and look at it. `nth`: how many of its kind are lighter. */
  async presentItem(kind: 'rock' | 'stick' | 'branch' | 'bark' | 'fungus' | 'moss', nth = 2): Promise<number> {
    await this.openGround()
    return this.page.evaluate(([wanted, n]) => {
      const game = window.__strumyk!
      const { feet } = game.state()
      const item = game.items().filter((i) => i.kind === wanted).sort((a, b) => a.mass - b.mass)[n]!
      // Round things roll on a little, and beyond about 1.35 m nothing is offered.
      game.moveItem(item.id, feet.x + 1.1, feet.y + 0.6, feet.z)
      game.advance(1.5)
      const now = game.items().find((i) => i.id === item.id)!
      game.lookAt(now.x, now.y, now.z)
      game.advance(0.05)
      return item.id
    }, [kind, nth] as const)
  }

  item(id: number) { return this.page.evaluate((n) => window.__strumyk!.items().find((i) => i.id === n)!, id) }

  /** Stand in front of a big tree close to the stream and face it. */
  async faceTree(distance: number): Promise<{ readonly id: number; readonly x: number; readonly z: number }> {
    return this.page.evaluate((away) => {
      const game = window.__strumyk!
      const tree = game.trees().find((t) => t.species === 0 && t.scale > 0.7 && t.x > 52 && t.x < 92 && Math.abs(t.leanX) + Math.abs(t.leanZ) < 0.07)!
      const direction = game.zAt(tree.x, 0) > tree.z ? 1 : -1
      game.standAt(tree.x, tree.z + direction * away)
      game.advance(0.2)
      game.lookAt(tree.x, tree.y + 1.5, tree.z)
      game.advance(0.05)
      return { id: tree.id, x: tree.x, z: tree.z }
    }, distance)
  }
}

export const test = base.extend<{ game: GamePage }>({
  game: async ({ page }, use) => {
    const game = new GamePage(page)
    await use(game)
    expect(game.errors, 'console errors').toEqual([])
  },
})
export { expect }
