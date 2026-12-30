export type Side = 'left' | 'right'
export const SIDES = ['left', 'right'] as const satisfies readonly Side[]
export const otherThan = (side: Side): Side => (side === 'left' ? 'right' : 'left')
/** +1 on the right. */
export const signOf = (side: Side): number => (side === 'right' ? 1 : -1)
