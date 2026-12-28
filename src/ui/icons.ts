import { svg } from './dom'

export interface Stroke { readonly d: string; readonly fill?: string; readonly stroke?: string; readonly width?: number }

export const drawing = (strokes: readonly Stroke[]): SVGSVGElement =>
  svg('svg', { viewBox: '0 0 32 32', 'aria-hidden': 'true' }, ...strokes.map(({ d, fill = 'none', stroke, width }) =>
    svg('path', { d, fill, 'stroke-linecap': 'round', ...(stroke && { stroke }), ...(width && { 'stroke-width': width }) })))
