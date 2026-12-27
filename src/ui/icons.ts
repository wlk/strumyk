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
  bark: [
    { d: 'M5 24Q8 13 20 5L27 9Q17 16 13 28Z', fill: '#7d6a55' },
    { d: 'M27 9Q17 16 13 28L16 28Q20 17 29 12Z', fill: '#c08f5e' },
    { d: 'M9 22Q12 14 21 8M12 25Q14 17 23 10', stroke: '#594836', width: 1.4 },
  ],
  fungus: [
    { d: 'M4 21Q5 8 17 7 28 8 28 21Z', fill: '#8b8a88' },
    { d: 'M7 17Q9 11 17 11 24 11 26 17', stroke: '#6b6966', width: 1.6 },
    { d: 'M3 21Q16 17 29 21 28 26 16 26 4 26 3 21Z', fill: '#d8bd92' },
  ],
  moss: [
    { d: 'M4 24Q3 16 9 14 11 8 17 10 23 7 25 14 30 17 28 24Z', fill: '#6f8f35' },
    { d: 'M9 14Q11 8 17 10 23 7 25 14 17 12 9 14Z', fill: '#93b24a' },
    { d: 'M4 24H28', stroke: '#4c3a28', width: 2.4 },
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
