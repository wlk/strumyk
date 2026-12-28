import { clamp } from '../core/math'
import { NO_WAY, type PadButton, type PadState, type Way } from './pad'

/** The part of the browser's `Gamepad` that matters here. */
export interface StandardPad {
  readonly axes: readonly number[]
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[]
}

/** Numbers of the standard layout, https://www.w3.org/TR/gamepad/#remapping. An Xbox controller has it in every browser. */
const BUTTONS: Readonly<Record<Exclude<PadButton, 'lt' | 'rt' | 'leftGrip' | 'rightGrip'>, number>> = {
  a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, view: 8, menu: 9, stick: 10, rightStick: 11, up: 12, down: 13, left: 14, right: 15,
}
const TRIGGERS = { lt: 6, rt: 7 } as const

const axis = (value: number | undefined): number => (value !== undefined && Number.isFinite(value) ? clamp(value, -1, 1) : 0)
const way = (x: number | undefined, y: number | undefined): Way => ({ x: axis(x), y: axis(y) })

/** An Xbox controller, or any other one that the browser knows. */
export const readStandard = ({ axes, buttons }: StandardPad): PadState => {
  const [moveX, moveY, lookX, lookY] = axes
  const pulled = (index: number): number => clamp(axis(buttons[index]?.value), 0, 1)
  return {
    move: way(moveX, moveY), look: way(lookX, lookY), swipe: NO_WAY,
    triggers: { lt: pulled(TRIGGERS.lt), rt: pulled(TRIGGERS.rt) },
    pressed: new Set((Object.keys(BUTTONS) as (keyof typeof BUTTONS)[]).filter((name) => buttons[BUTTONS[name]]?.pressed)),
  }
}
