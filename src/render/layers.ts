/**
 * Who sees what. Layer 0 is for everybody. Trees around the player are there twice: as finely as eyes see them, and with all branches but few
 * corners for whoever sees them small. In the distance one of each does for all.
 */
const [SIMPLE, FINE, DISTANT] = [1, 2, 3] as const

export const LAYERS = { simple: SIMPLE, fine: FINE, distant: DISTANT } as const
export const SEEN_BY = {
  eyes: [FINE, DISTANT],
  shadowsNear: [FINE],
  shadowsFar: [SIMPLE, DISTANT],
  water: [SIMPLE, DISTANT],
} as const
