import type { Page } from '@playwright/test'

/** Several fingers at once. Playwright itself can only tap, so these are made of pointer events, which work in every browser. */
export class Fingers {
  constructor(private readonly page: Page) {}

  private send(type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', id: number, x: number, y: number): Promise<void> {
    return this.page.evaluate(([kind, pointerId, clientX, clientY]) => {
      const store = window as unknown as { fingers?: Map<number, Element> }
      const held = (store.fingers ??= new Map())
      // Like a real finger: all events go to where it came down.
      if (kind === 'pointerdown') held.set(pointerId, document.elementFromPoint(clientX, clientY)!)
      held.get(pointerId)!.dispatchEvent(new PointerEvent(kind, { pointerId, clientX, clientY, pointerType: 'touch', isPrimary: pointerId === 1, bubbles: true, cancelable: true }))
      if (kind === 'pointerup' || kind === 'pointercancel') held.delete(pointerId)
    }, [type, id, x, y] as const)
  }

  down(id: number, x: number, y: number): Promise<void> { return this.send('pointerdown', id, x, y) }
  move(id: number, x: number, y: number): Promise<void> { return this.send('pointermove', id, x, y) }
  up(id: number, x = 0, y = 0): Promise<void> { return this.send('pointerup', id, x, y) }

  /** The system takes the finger away, for example for a call. */
  cancel(id: number): Promise<void> { return this.send('pointercancel', id, 0, 0) }

  /** Puts a finger on the middle of an element. */
  async hold(id: number, testId: string): Promise<{ readonly x: number; readonly y: number }> {
    const element = this.page.getByTestId(testId)
    await element.waitFor() // buttons appear with the next picture
    const box = (await element.boundingBox())!
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await this.down(id, at.x, at.y)
    return at
  }
}
