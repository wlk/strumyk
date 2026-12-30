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
  path: [line('M5 21Q5 15 11 14T19 4', 2.6), line('M4 9H8M15 19H20', 2)],
  brook: [line('M4 4Q6 10 12 12T20 21', 2.8), line('M20 4Q18 10 12 12', 2)],
  shelter: [line('M4 20 13.5 3M20 20 10.5 3M9 20 12.6 5M15 20 11.4 5', 2)],
  pile: [line('M3 19H21M3 14.5H19M5 10H21M7 5.5H18', 2.8)],
  peak: [line('M2.5 20 10 5 17.5 20M14 12.5 16.5 8.5 21.8 20')],
  crag: [area('M2.5 20 4.5 11.5 9.5 8 12.6 13V20Z'), area('M14 20V9.5L17.6 4.5 21.5 12V20Z')],
  mound: [line('M2 19Q7.5 7 13 19M11.5 15Q15.5 5 22 19')],
  gully: [line('M3 4Q9.5 7 9.5 20.5M21 4Q14.5 7 14.5 20.5'), line('M12 7V9.5M12 13V15.5M12 19V20.5', 1.8)],
  feeder: [line('M2.5 10.5 12 3.5 21.5 10.5', 2.6), line('M6.5 9V21M17.5 9V21', 2), line('M4.5 16H19.5', 3.4)],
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
