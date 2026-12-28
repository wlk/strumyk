import { el } from './dom'

/** What things look like, by their number. */
export type Pictures = ReadonlyMap<number, ImageData>

/** The picture of a thing as it lies in the forest. Empty for the moment that it takes to make one. */
export const itemPicture = (pictures: Pictures, id: number): HTMLCanvasElement => {
  const picture = pictures.get(id)
  const canvas = el('canvas', { 'aria-hidden': 'true', class: 'thing', 'data-item': String(id), width: String(picture?.width ?? 1), height: String(picture?.height ?? 1) })
  if (picture) canvas.getContext('2d')?.putImageData(picture, 0, 0)
  return canvas
}
