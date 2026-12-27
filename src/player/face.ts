/** A colour as the light finds it: red, green and blue, 0..1. */
export type Tint = readonly [red: number, green: number, blue: number]

/** What others see of a walker above the collar. */
export interface Face { readonly skin: Tint; readonly hair: Tint; readonly eyes: Tint; readonly hat: Tint; readonly scarf: Tint }

/** People as they are met in a forest. Neighbours in this list look as different as possible. */
const PEOPLE: readonly Pick<Face, 'skin' | 'hair' | 'eyes'>[] = [
  { skin: [0.6, 0.4, 0.31], hair: [0.07, 0.045, 0.03], eyes: [0.17, 0.2, 0.16] },
  { skin: [0.21, 0.115, 0.075], hair: [0.022, 0.018, 0.016], eyes: [0.06, 0.033, 0.02] },
  { skin: [0.63, 0.43, 0.34], hair: [0.27, 0.18, 0.09], eyes: [0.13, 0.19, 0.26] },
  { skin: [0.42, 0.26, 0.17], hair: [0.03, 0.021, 0.016], eyes: [0.09, 0.05, 0.028] },
  { skin: [0.62, 0.4, 0.31], hair: [0.2, 0.075, 0.03], eyes: [0.14, 0.17, 0.12] },
  { skin: [0.12, 0.064, 0.044], hair: [0.02, 0.017, 0.015], eyes: [0.05, 0.028, 0.018] },
  { skin: [0.55, 0.36, 0.26], hair: [0.21, 0.2, 0.19], eyes: [0.15, 0.16, 0.17] },
]
/** Hats and scarves of wool, in the colours of the forest. */
const WOOL: readonly Pick<Face, 'hat' | 'scarf'>[] = [
  { hat: [0.16, 0.06, 0.045], scarf: [0.2, 0.19, 0.16] },
  { hat: [0.04, 0.085, 0.1], scarf: [0.19, 0.125, 0.045] },
  { hat: [0.21, 0.14, 0.045], scarf: [0.075, 0.085, 0.095] },
  { hat: [0.2, 0.19, 0.17], scarf: [0.15, 0.05, 0.045] },
  { hat: [0.06, 0.085, 0.05], scarf: [0.17, 0.15, 0.12] },
]

/** Numbers come from other computers: whatever they are, they lead somewhere into the list. */
const at = <T>(list: readonly T[], id: number): T => list[Math.abs(Math.trunc(id)) % list.length] ?? list[0]!

/** The face of the walker with this number in a room: the same for everybody who sees them. */
export const faceOf = (id: number): Face => ({ ...at(PEOPLE, id), ...at(WOOL, id) })
