/** The first pictures take long, because the graphics card gets its programs then. */
const PICTURES = 3
/**
 * What else is missing, above all what the others in a room are drawn with, may take so many milliseconds more. Whoever needs seconds
 * for a picture gets at least so many of them: enough for all of it, and the walk would be no quicker than the loading screen.
 */
const PATIENCE = { time: 5000, pictures: 10 } as const

/** Draws behind the loading screen until everything is there that the walk needs from the beginning, but not for ever. */
export const warmUp = async (draw: () => Promise<void>, isReady: () => boolean, now: () => number = () => performance.now()): Promise<void> => {
  for (let i = 0; i < PICTURES; i++) await draw()
  const end = now() + PATIENCE.time
  for (let i = 0; !isReady() && (i < PATIENCE.pictures || now() < end); i++) await draw()
}
