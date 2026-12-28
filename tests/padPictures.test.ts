import { describe, expect, it } from 'vitest'
import type { PadButton, PadKind } from '../src/player/pad'
import { NO_PAD } from '../src/player/pad'
import { PadControls } from '../src/player/padControls'
import { PAD_PICTURES, PICTURE, type PadLabel, type Point } from '../src/ui/padPictures'

const KINDS: readonly PadKind[] = ['standard', 'steam']
/** What the picture says about each button. `up` does nothing in the forest. A new button has to be added here and in the pictures. */
const DOES: Readonly<Record<PadButton, RegExp | null>> = {
  a: /jump/, b: /crouch/, x: /pick up/, y: /backpack/, lb: /run/, rb: /kick/, lt: /put down/, rt: /hit/, view: /backpack/, menu: /settings/,
  stick: /run/, up: null, down: /put down/, left: /backpack/, right: /backpack/, leftGrip: /run/, rightGrip: /jump/, rightStick: /sit/,
}
const ONLY_STEAM: readonly PadButton[] = ['leftGrip', 'rightGrip']
/** Lines of text are this high in the picture, in its units. */
const TEXT_HEIGHT = 28

const labelsOf = (kind: PadKind): readonly PadLabel[] => [...PAD_PICTURES[kind].left, ...PAD_PICTURES[kind].right]
const nameOf = ({ name, does }: PadLabel): string => `${name}: ${does}`

type Piece = readonly [from: Point, to: Point]
const piecesOf = ({ line }: PadLabel): readonly Piece[] => line.slice(1).map((to, n) => [line[n]!, to])
/** Twice the area of a triangle, with a sign for the way around it. */
const side = ([ax, ay]: Point, [bx, by]: Point, [cx, cy]: Point): number => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
/** Whether two pieces share some of their width (0) or height (1). */
const overlap = (a: Piece, b: Piece, axis: 0 | 1): boolean =>
  Math.max(Math.min(a[0][axis], a[1][axis]), Math.min(b[0][axis], b[1][axis])) <= Math.min(Math.max(a[0][axis], a[1][axis]), Math.max(b[0][axis], b[1][axis]))
const cross = (a: Piece, b: Piece): boolean => overlap(a, b, 0) && overlap(a, b, 1)
  && side(...a, b[0]) * side(...a, b[1]) <= 0 && side(...b, a[0]) * side(...b, a[1]) <= 0

describe.each(KINDS)('the picture of a controller: %s', (kind) => {
  const { left, right } = PAD_PICTURES[kind]
  const labels = labelsOf(kind)

  it('says what every button does that the controller has', () => {
    for (const [button, does] of Object.entries(DOES) as [PadButton, RegExp | null][]) {
      const said = labels.filter(({ parts }) => parts.includes(button)).map(nameOf)
      const missing = does === null || (kind !== 'steam' && ONLY_STEAM.includes(button))
      expect(said, button).toHaveLength(missing ? 0 : 1)
      if (does && !missing) expect(said[0], button).toMatch(does)
    }
  })

  it('says where to walk and where to look', () => {
    expect(labels.find(({ parts }) => parts.includes('move'))?.does).toMatch(/walk/)
    expect(labels.find(({ parts }) => parts.includes('look'))?.does).toMatch(/look/)
  })

  it('has room for every label', () => {
    for (const column of [left, right]) {
      const rows = column.map(({ line: [[, row]] }) => row)
      expect(rows[0]).toBeGreaterThanOrEqual(TEXT_HEIGHT / 2)
      expect(rows.at(-1)).toBeLessThanOrEqual(PICTURE.height - TEXT_HEIGHT / 2)
      for (const [n, row] of rows.entries()) if (n > 0) expect(row - rows[n - 1]!, nameOf(column[n]!)).toBeGreaterThanOrEqual(TEXT_HEIGHT)
    }
    // Longer ones do not fit beside the picture on a small phone.
    for (const label of labels) expect(nameOf(label).length, nameOf(label)).toBeLessThanOrEqual(34)
  })

  it('leads from every label to a place on the controller, and no line crosses another one', () => {
    for (const { line: [[x]] } of left) expect(x).toBe(PICTURE.left)
    for (const { line: [[x]] } of right) expect(x).toBe(PICTURE.right)
    for (const { line } of labels) for (const [x, y] of line.slice(1)) {
      expect(x).toBeGreaterThan(PICTURE.left)
      expect(x).toBeLessThan(PICTURE.right)
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(PICTURE.height)
    }
    for (const [n, one] of labels.entries()) for (const other of labels.slice(n + 1)) {
      const meet = piecesOf(one).some((a) => piecesOf(other).some((b) => cross(a, b)))
      expect(meet, `${nameOf(one)} and ${nameOf(other)}`).toBe(false)
    }
  })
})

describe('the pictures of the controllers', () => {
  it('leave out no button that does something', () => {
    for (const button of Object.keys(DOES) as PadButton[]) {
      let deeds = 0
      const count = (): void => { deeds++ }
      const controls = new PadControls({
        onUse: () => undefined, onSteer: ({ run }) => { if (run) deeds++ }, onLook: () => undefined, onJump: count, onCrouch: count, onSlot: count, onAction: count, onPanel: count, onScroll: count,
      })
      const trigger = button === 'lt' || button === 'rt'
      controls.poll([{
        ...NO_PAD, move: { x: 0, y: -1 }, pressed: new Set(trigger ? [] : [button]), triggers: { lt: button === 'lt' ? 1 : 0, rt: button === 'rt' ? 1 : 0 },
      }], 1 / 60, 'forest')
      expect(deeds > 0, button).toBe(DOES[button] !== null)
    }
  })
})
