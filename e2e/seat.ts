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

/** The end of the jetty, on the last poles but a few, with the lake ahead: along the stream and from its middle, metres, and radians. */
const ON_JETTY = { x: 641, distance: -5.55, yaw: Math.PI, highest: 2.6 } as const
/** On the bank beside the stream, with a look across it. */
const ON_BANK = { x: 58, distance: 1.7, yaw: 0 } as const

export const goToJetty = (game: GamePage): Promise<void> => game.page.evaluate(([{ x, distance, yaw, highest }, seconds]) => {
  const g = window.__strumyk!
  // The forest around there has to be ready first.
  g.teleport(x, distance)
  g.standOn(x, g.zAt(x, distance), highest)
  g.look(yaw, -0.1)
  g.advance(seconds)
}, [ON_JETTY, SEEN] as const)

/** `pitch`: how far up they look, radians. */
export const goToBank = (game: GamePage, pitch: number): Promise<void> => game.page.evaluate(([{ x, distance, yaw }, up, seconds]) => {
  const g = window.__strumyk!
  g.teleport(x, distance)
  g.look(yaw, up)
  g.advance(seconds)
}, [ON_BANK, pitch, SEEN] as const)

/** How high the camera is above the boots of the player, metres. */
export const eyeHeight = async (game: GamePage): Promise<number> => {
  const { camera, feet } = await game.state()
  return camera!.y - feet.y
}

/** Until the player sits, or stands again. */
export const untilSitting = (game: GamePage, sits: boolean): Promise<void> => expect.poll(async () => (await game.state()).sitting, { timeout: 10_000 }).toBe(sits)
