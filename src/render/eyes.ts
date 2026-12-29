import { clamp } from '../core/math'

/** Eyes open up slowly in the dark and never enough to see everything. */
const SENSITIVITY = 1.8
const SECONDS = { darker: 2.4, brighter: 0.7 } as const
/** Under a dark sky eyes are used to less light, up to this factor. */
const DARK_SKY = 2.6

/** Exposure that eyes reach after a long time in this light (1 = as under the open sky). `sky` is the brightness of the sky itself. */
export const settledEyes = (daylight: number, sky = 1): number => 1 + SENSITIVITY * clamp(1 / sky, 1, DARK_SKY) * (1 - daylight) ** 3

/** Exposure after another `dt` seconds on the way to the settled one. */
export const adaptEyes = (exposure: number, settled: number, dt: number): number =>
  exposure + (settled - exposure) * (1 - Math.exp(-dt / (settled > exposure ? SECONDS.darker : SECONDS.brighter)))

/** The eyes of the player, which need a while to get used to other light. */
export class Eyes {
  /** 0 = not looked yet: the first picture is seen at once. */
  private exposure = 0

  look(daylight: number, sky: number, dt: number): number {
    const settled = settledEyes(daylight, sky)
    this.exposure = this.exposure === 0 ? settled : adaptEyes(this.exposure, settled, dt)
    return this.exposure
  }
}
