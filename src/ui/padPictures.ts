import type { PadButton, PadKind } from '../player/pad'

/** In the units of the drawings, from the upper left corner. */
export type Point = readonly [x: number, y: number]
/** The space of a drawing, with the lines that lead to the labels on both sides of it. The controller in it is about 270 wide. */
export const PICTURE = { left: 20, right: 380, height: 300 } as const

export interface PadLabel {
  /** What it explains: buttons, or what points somewhere. */
  readonly parts: readonly (PadButton | 'move' | 'look')[]
  /** The same name as in the hints during the walk. */
  readonly name: string
  readonly does: string
  /** From the label at the edge of the drawing to the place on the controller. */
  readonly line: readonly [from: Point, ...way: Point[]]
}
type Saying = Omit<PadLabel, 'line'>

/** `body`: the housing. `part`: what can be pressed or moved. `detail`: helps to recognise it. `behind`: on the back. */
export interface Shape { readonly look: 'body' | 'part' | 'detail' | 'behind'; readonly d: string }

export interface PadPicture {
  readonly shapes: readonly Shape[]
  /** What is printed on the four round buttons, and where. */
  readonly letters: Readonly<Record<'A' | 'B' | 'X' | 'Y', Point>>
  /** The labels on either side, from top to bottom. */
  readonly left: readonly PadLabel[]
  readonly right: readonly PadLabel[]
}

/** In as few words as possible: nobody reads for long when a walk begins. The settings say more, see `controls.ts`. */
const SAYS = {
  lt: { parts: ['lt'], name: 'LT', does: 'put down, heap up soil' },
  lb: { parts: ['lb'], name: 'LB', does: 'hold to run' },
  view: { parts: ['view'], name: 'View', does: 'open the backpack' },
  stick: { parts: ['move', 'stick'], name: 'Left stick', does: 'walk, click to run' },
  across: { parts: ['left', 'right'], name: 'D-pad ← →', does: 'from the backpack' },
  up: { parts: ['up'], name: 'D-pad ↑', does: 'stand wood up' },
  down: { parts: ['down'], name: 'D-pad ↓', does: 'put down' },
  leftGrip: { parts: ['leftGrip'], name: 'Left grip', does: 'hold to run' },
  rt: { parts: ['rt'], name: 'RT', does: 'hit, throw, dig' },
  rb: { parts: ['rb'], name: 'RB', does: 'kick, hold: push, pull a rock' },
  menu: { parts: ['menu'], name: 'Menu', does: 'settings, all buttons' },
  look: { parts: ['look', 'rightStick'], name: 'Right stick', does: 'look, click to sit' },
  y: { parts: ['y'], name: 'Y', does: 'into the backpack' },
  x: { parts: ['x'], name: 'X', does: 'pick up, shake, drag' },
  b: { parts: ['b'], name: 'B', does: 'crouch' },
  a: { parts: ['a'], name: 'A', does: 'jump, climb' },
  rightGrip: { parts: ['rightGrip'], name: 'Right grip', does: 'jump, climb' },
} as const satisfies Readonly<Record<string, Saying>>

const label = (saying: Saying, ...line: PadLabel['line']): PadLabel => ({ ...saying, line })

const circle = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`
/** A D-pad: `reach` from the middle to the end of an arm, `half` the width of the arms. */
const plus = (x: number, y: number, reach: number, half: number): string => {
  const arm = reach - half
  return `M${x - half} ${y - reach}h${2 * half}v${arm}h${arm}v${2 * half}h${-arm}v${arm}h${-2 * half}v${-arm}h${-arm}v${-2 * half}h${arm}Z`
}
const part = (...paths: readonly string[]): readonly Shape[] => paths.map((d) => ({ look: 'part', d }))
const detail = (...paths: readonly string[]): readonly Shape[] => paths.map((d) => ({ look: 'detail', d }))

/** An Xbox controller. Others that browsers know have the same things in nearly the same places. */
const STANDARD: PadPicture = {
  shapes: [
    ...part('M106 92C102 68 110 52 134 50C152 49 160 58 163 76Z', 'M294 92C298 68 290 52 266 50C248 49 240 58 237 76Z'),
    ...part('M104 100C108 82 124 72 150 72H172Q179 72 179 79V92L118 102Z', 'M296 100C292 82 276 72 250 72H228Q221 72 221 79V92L282 102Z'),
    { look: 'body', d: 'M152 86H248C270 86 284 90 293 102C313 128 327 188 329 224C330 250 311 258 297 246C283 233 270 208 254 201C240 196 160 196 146 201C130 208 117 233 103 246C89 258 70 250 71 224C73 188 87 128 107 102C116 90 130 86 152 86Z' },
    ...part(circle(128, 132, 20), circle(236, 174, 20), plus(164, 174, 18, 6)),
    ...detail(circle(128, 132, 13), circle(236, 174, 13), circle(200, 107, 9)),
    ...part(circle(184, 130, 5.5), circle(216, 130, 5.5)),
    ...part(circle(272, 113, 10), circle(253, 132, 10), circle(291, 132, 10), circle(272, 151, 10)),
  ],
  letters: { Y: [272, 113], X: [253, 132], B: [291, 132], A: [272, 151] },
  left: [
    label(SAYS.lt, [20, 38], [108, 38], [130, 60]),
    label(SAYS.lb, [20, 68], [101, 68], [120, 87]),
    label(SAYS.view, [20, 98], [152, 98], [180, 126]),
    label(SAYS.stick, [20, 128], [111, 128]),
    label(SAYS.up, [20, 158], [154, 158], [161, 162]),
    label(SAYS.across, [20, 188], [138, 188], [150, 174]),
    label(SAYS.down, [20, 221], [133, 221], [164, 190]),
  ],
  right: [
    label(SAYS.rt, [380, 38], [292, 38], [270, 60]),
    label(SAYS.rb, [380, 68], [299, 68], [280, 87]),
    label(SAYS.menu, [380, 98], [248, 98], [220, 126]),
    label(SAYS.y, [380, 128], [330, 128], [313, 111], [282, 111]),
    label(SAYS.x, [380, 158], [341, 158], [303, 120], [289, 120], [262, 129]),
    label(SAYS.b, [380, 188], [354, 188], [300, 134]),
    label(SAYS.a, [380, 218], [339, 218], [279, 158]),
    label(SAYS.look, [380, 248], [310, 248], [250, 188]),
  ],
}

/** The Steam Controller of 2015: two touch pads, a stick, and a lever under each hand. */
const STEAM: PadPicture = {
  shapes: [
    ...part('M95 96C91 72 99 56 123 54C141 53 149 62 152 80Z', 'M305 96C309 72 301 56 277 54C259 53 251 62 248 80Z'),
    ...part('M93 104C97 84 113 75 140 75H160Q167 75 167 82V96L108 108Z', 'M307 104C303 84 287 75 260 75H240Q233 75 233 82V96L292 108Z'),
    { look: 'body', d: 'M128 88C152 85 164 94 200 94C236 94 248 85 272 88C304 91 319 116 327 150C337 192 345 226 337 248C330 264 311 264 299 248C287 232 270 219 248 217C230 215 170 215 152 217C130 219 113 232 101 248C89 264 70 264 63 248C55 226 63 192 73 150C81 116 96 91 128 88Z' },
    ...part(circle(122, 132, 30), circle(278, 132, 30), circle(170, 188, 17)),
    ...detail(plus(122, 132, 22, 7), circle(278, 132, 21), circle(170, 188, 11), circle(200, 128, 10)),
    ...part(circle(181, 128, 5), circle(219, 128, 5)),
    ...part(circle(230, 167, 9), circle(213, 184, 9), circle(247, 184, 9), circle(230, 201, 9)),
    { look: 'behind', d: 'M80 180C72 204 69 230 74 248C78 256 86 254 91 244C95 222 92 202 80 180Z' },
    { look: 'behind', d: 'M320 180C328 204 331 230 326 248C322 256 314 254 309 244C305 222 308 202 320 180Z' },
  ],
  letters: { Y: [230, 167], X: [213, 184], B: [247, 184], A: [230, 201] },
  left: [
    label(SAYS.lt, [20, 22], [84, 22], [122, 60]),
    label(SAYS.lb, [20, 53], [74, 53], [112, 90]),
    label(SAYS.view, [20, 84], [62, 84], [76, 98], [151, 98], [178, 125]),
    label(SAYS.up, [20, 115], [121, 115]),
    label(SAYS.across, [20, 146], [94, 146], [103, 135]),
    label(SAYS.down, [20, 177], [104, 177], [122, 153]),
    label({ ...SAYS.stick, name: 'Stick' }, [20, 208], [142, 208], [155, 197]),
    label(SAYS.leftGrip, [20, 239], [80, 239]),
  ],
  right: [
    label(SAYS.rt, [380, 22], [322, 22], [280, 64]),
    label(SAYS.rb, [380, 53], [327, 53], [290, 90]),
    label(SAYS.menu, [380, 84], [325, 84], [311, 98], [249, 98], [222, 125]),
    label({ ...SAYS.look, name: 'Right pad' }, [380, 115], [310, 115], [296, 129]),
    label(SAYS.y, [380, 146], [325, 146], [305, 166], [239, 166]),
    label(SAYS.x, [380, 177], [322, 177], [318, 173], [245, 173], [221, 181]),
    label(SAYS.b, [380, 208], [277, 208], [255, 186]),
    label(SAYS.a, [380, 239], [268, 239], [236, 207]),
    label(SAYS.rightGrip, [380, 270], [342, 270], [320, 248]),
  ],
}

export const PAD_PICTURES: Readonly<Record<PadKind, PadPicture>> = { standard: STANDARD, steam: STEAM }
