import type { JSHandle, Page } from '@playwright/test'

type Clip = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/**
 * The pixels of the finished picture: red, green, blue and alpha of one after the other, 0..255. They stay in the page, where one can count
 * quickly. `clip`: only this part of the page. `size`: only a square of so many pixels in the middle.
 */
export const pixelsOf = async (page: Page, { clip, size }: { readonly clip?: Clip; readonly size?: number } = {}): Promise<JSHandle<Uint8ClampedArray>> => {
  const shot = await (clip ? page.screenshot({ clip }) : page.locator('#view').screenshot({ type: 'png' }))
  return page.evaluateHandle(async ({ picture, size }) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob())
    const [width, height] = size === undefined ? [image.width, image.height] : [size, size]
    const context = new OffscreenCanvas(width, height).getContext('2d')!
    context.drawImage(image, (width - image.width) / 2, (height - image.height) / 2)
    return context.getImageData(0, 0, width, height).data
  }, { picture: shot.toString('base64'), size })
}

/** Average brightness, 0..1. */
export const brightnessOf = async (page: Page, clip?: Clip): Promise<number> =>
  (await pixelsOf(page, { clip })).evaluate((pixels) => pixels.reduce((sum, value, i) => (i % 4 === 3 ? sum : sum + value), 0) / (pixels.length * 0.75 * 255))
