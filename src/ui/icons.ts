import type { ItemKind } from '../world/layout'

const SVG = 'http://www.w3.org/2000/svg'

export interface Stroke { readonly d: string; readonly fill?: string; readonly stroke?: string; readonly width?: number }

const ICONS: Readonly<Record<ItemKind, readonly Stroke[]>> = {
  rock: [
    { d: 'M5 21 8 12 16 7 25 10 28 19 22 26 10 26Z', fill: '#8f8d88' },
    { d: 'M8 12 16 7 25 10 17 14Z', fill: '#b9b6af' },
    { d: 'M17 14 25 10 28 19 22 26Z', fill: '#74726d' },
  ],
  stick: [{ d: 'M5 27 15 16 27 5', stroke: '#a67a4f', width: 3 }, { d: 'M15 16 14 8M20 11.5 27 12', stroke: '#8a6440', width: 2 }],
  branch: [
    { d: 'M3 26 13 18 29 13', stroke: '#8f6a46', width: 3.6 },
    { d: 'M13 18 16 7M19 16 25 4M17 17 25 24', stroke: '#7d5b3b', width: 2 },
  ],
  log: [
    { d: 'M7 21 24 10', stroke: '#7d5b3b', width: 9 },
    { d: 'M3.6 22.5A4 4.8 35 1 0 10.4 19.5 4 4.8 35 1 0 3.6 22.5Z', fill: '#c39a6b' },
  ],
  shovel: [
    { d: 'M7 4 11 8M9 6 20 17', stroke: '#b98552', width: 2.6 },
    { d: 'M17 20 22 15 28 21Q29 28 28 28 22 29 17 20Z', fill: '#a9abae' },
  ],
}

export const drawing = (strokes: readonly Stroke[]): SVGSVGElement => {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 32 32')
  svg.setAttribute('aria-hidden', 'true')
  for (const { d, fill, stroke, width } of strokes) {
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', d)
    path.setAttribute('fill', fill ?? 'none')
    if (stroke) path.setAttribute('stroke', stroke)
    if (width) path.setAttribute('stroke-width', String(width))
    path.setAttribute('stroke-linecap', 'round')
    svg.append(path)
  }
  return svg
}

export const icon = (kind: ItemKind): SVGSVGElement => drawing(ICONS[kind])
