import type { LandmarkKind } from '../world/landmarks'

const PAPER = '#ece8e1'
const INK = '#2a251d'
/** The signs are drawn in a square of 24 units. */
const BOX = 24
const DISC = 17

interface Stroke { readonly path: Path2D; readonly width: number; readonly fill?: boolean }
const line = (d: string, width = 2.4): Stroke => ({ path: new Path2D(d), width })
const area = (d: string): Stroke => ({ path: new Path2D(d), width: 1, fill: true })

const SIGNS: Readonly<Record<LandmarkKind, readonly Stroke[]>> = {
  falls: [line('M3 5H21'), line('M8 5V14M12 5V16M16 5V14', 2), line('M4 20Q6.7 17 9.3 20T14.7 20T20 20', 2)],
  trunk: [line('M5 17 19 8', 6), line('M12 12 10 5', 2.4)],
  roots: [line('M12 3V10', 4), line('M12 10Q5 12 4 20M12 10Q10 15 9 21M12 10Q14 15 15 21M12 10Q19 12 20 20', 2)],
  tangle: [line('M3 17 21 8M4 7 20 18M10 3 14 21', 2.2)],
  tree: [area('M12 2.5A6.8 6.8 0 1 1 12 16A6.8 6.8 0 1 1 12 2.5Z'), line('M12 14V21.5', 3)],
  pond: [line('M3 8Q6 4.5 9 8T15 8T21 8M3 13Q6 9.5 9 13T15 13T21 13M6 18Q8.5 15 11 18T17 18')],
  shovel: [line('M12 3V13M8.5 3H15.5'), area('M7.5 12.5H16.5V17Q12 24 7.5 17Z')],
}

/** A round sign with its middle at x, y. `size` is its diameter. */
export const drawSign = (context: CanvasRenderingContext2D, kind: LandmarkKind, x: number, y: number, size: number, strength: number): void => {
  context.save()
  context.translate(x, y)
  context.scale(size / (DISC * 2), size / (DISC * 2))
  context.globalAlpha = strength
  context.beginPath()
  context.arc(0, 0, DISC - 1, 0, Math.PI * 2)
  context.fillStyle = PAPER
  context.fill()
  context.lineWidth = 2
  context.strokeStyle = context.fillStyle = INK
  context.stroke()
  context.translate(-BOX / 2, -BOX / 2)
  context.lineCap = 'round'
  for (const { path, width, fill } of SIGNS[kind]) {
    context.lineWidth = width
    if (fill) context.fill(path)
    else context.stroke(path)
  }
  context.restore()
}
