/** What a picture brings up to date besides itself: the shadows close by or far away, or what the water mirrors. */
export type Chore = 'near' | 'far' | 'mirror'

export interface Moment {
  /** The eyes are somewhere else than in the last picture. */
  readonly arrived: boolean
  /** The sun is strong enough for shadows. */
  readonly sunny: boolean
  /** The air is clear enough to see those far away. */
  readonly farShows: boolean
  /** How far the eyes have moved since the shadows far away were drawn, metres. */
  readonly outrun: number
  /** How well what the water mirrors still suits the eyes: 0 it was made for them, 1 they would look past it. */
  readonly mirrorAge: number
}

/** Without sun, shadows are drawn once in so many pictures. */
const DULL = 120
/** Shadows far away are drawn after so many metres, at most in every so many pictures, and anyway after some time, because trees sway and lose their leaves. */
const FAR = { metres: 5, soonest: 8, latest: 90 } as const
/** A mirror image that is younger than this is left alone every other time. */
const YOUNG = 0.5

/**
 * Shares out what need not be new in every picture. Shadows and mirror image cost about as much as the picture itself: they take
 * turns, so that no picture takes much longer than the one before. Pictures at an uneven pace look worse than fewer of them.
 */
export class Upkeep {
  private picture = 0
  private readonly since: Record<'near' | 'far', number> = { near: Infinity, far: Infinity }

  next(moment: Moment): readonly Chore[] {
    this.picture++
    this.since.near++
    this.since.far++
    if (!moment.arrived) {
      if (this.picture % 2 === 0) return this.shadows(moment)
      return this.picture % 4 !== 1 && moment.mirrorAge < YOUNG ? [] : ['mirror']
    }
    // The next picture is the turn of the shadows, and those far away have waited longest.
    this.picture = 1
    this.since.far = Infinity
    this.since.near = 0
    return ['mirror', 'near']
  }

  private shadows({ sunny, farShows, outrun }: Moment): readonly Chore[] {
    const { near, far } = this.since
    if (!sunny && near < DULL) return []
    const isFarDue = farShows && far >= FAR.soonest && (outrun > FAR.metres || far >= FAR.latest)
    const chore = isFarDue ? 'far' : 'near'
    this.since[chore] = 0
    return [chore]
  }
}
