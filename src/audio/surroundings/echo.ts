import { wallEcho } from './foley'

/** Less than this nobody hears. */
const UNHEARD = 0.02
/** Share of a sound that comes back between walls that stand close on both sides. */
const SHARE = 0.4
/** Seconds in which it comes and goes for somebody who walks in or out. */
const SLOW = 0.6

/** What rock walls make of short sounds: steps, voices, things that fall. */
export class Echo {
  private walls: { readonly send: GainNode; readonly echo: ConvolverNode } | null = null
  /** When nothing of it can be heard any more, seconds. Null while the walls answer. */
  private silentFrom: number | null = 0

  /** Everything that goes into `sounds` comes back from the walls into `output`. */
  constructor(private readonly context: BaseAudioContext, private readonly sounds: AudioNode, private readonly output: AudioNode) {}

  /** `walls` is how close they stand, 0..1. Without any the echo rests and costs nothing. */
  update(walls: number): void {
    const { context: { currentTime: now } } = this
    if (walls > UNHEARD) {
      this.walls ??= this.build()
      if (this.silentFrom !== null) this.sounds.connect(this.walls.send)
      this.silentFrom = null
      this.walls.send.gain.setTargetAtTime(walls * SHARE, now, SLOW)
    } else if (this.walls && this.silentFrom === null) {
      this.walls.send.gain.setTargetAtTime(0, now, SLOW)
      this.silentFrom = now + 5 * SLOW
    } else if (this.walls && this.silentFrom! > 0 && now > this.silentFrom!) {
      this.sounds.disconnect(this.walls.send)
      this.silentFrom = 0
    }
  }

  private build(): NonNullable<Echo['walls']> {
    const { context } = this
    const [send, echo] = [context.createGain(), context.createConvolver()]
    const [left, right] = [wallEcho(context.sampleRate, Math.random), wallEcho(context.sampleRate, Math.random)]
    const buffer = context.createBuffer(2, left.length, context.sampleRate)
    buffer.copyToChannel(left, 0)
    buffer.copyToChannel(right, 1)
    echo.buffer = buffer
    send.gain.value = 0
    send.connect(echo).connect(this.output)
    return { send, echo }
  }
}
