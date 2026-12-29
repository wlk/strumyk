/**
 * Who sees what. Layer 0 is for everybody. Trees are there twice: as finely as eyes see them, and with all branches but few corners
 * for whoever sees them small.
 */
export const LAYERS = {
  /** For the eyes, and for shadows close by. */
  fine: 2,
  /** For the water and for shadows far away. */
  simple: 1,
} as const
