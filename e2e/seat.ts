import { expect, type GamePage } from './game'

/** In front of a fallen trunk that is about as high as a chair, with a look at it: world place in metres, and radians. */
const BEFORE_TRUNK = { x: 77.6, z: 9.35, yaw: 0.5, pitch: -0.6 } as const
/** Until the player stands firmly and has seen the seat, seconds. */
const SEEN = 1.2

export const goToSeat = (game: GamePage): Promise<void> => game.page.evaluate(([{ x, z, yaw, pitch }, seconds]) => {
  const g = window.__strumyk!
  g.standAt(x, z)
  g.look(yaw, pitch)
  g.advance(seconds)
}, [BEFORE_TRUNK, SEEN] as const)

/** How high the camera is above the boots of the player, metres. */
export const eyeHeight = async (game: GamePage): Promise<number> => {
  const { camera, feet } = await game.state()
  return camera!.y - feet.y
}

/** Until the player sits, or stands again. */
export const untilSitting = (game: GamePage, sits: boolean): Promise<void> => expect.poll(async () => (await game.state()).sitting, { timeout: 10_000 }).toBe(sits)
