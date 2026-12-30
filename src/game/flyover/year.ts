import { betweenEnvironments, targetEnvironment } from '../../config/environment'
import type { Season, Settings } from '../../config/settings'
import { clamp, smoothstep } from '../../core/math'
import { nearestIn } from '../../core/tables'
import type { Guidance } from '../systems/environment'

/** The seasons that pass while the camera flies, equally long. The year closes where the stream begins: at the spring, in spring. */
export const YEAR: readonly Season[] = ['spring', 'summer', 'autumn', 'lateAutumn', 'winter', 'spring']
/** So much of the time of a season it turns into the next one, half of that on each side of the border between them. */
const TURNING = 0.56
/** The air is so clear that one sees far, as a share of the haze that a clear day can have. */
const HAZE = 0.25
/** The picture looks so far ahead to know whether the sky is changing, as a share of the flight. */
const SOON = 0.005

/** The forest at one moment of the year. */
export interface MomentOfYear extends Guidance {
  /** The season that it is most like: for music, birds and animals, which know nothing in between. */
  readonly season: Season
}

/** The settings that a season of the flight goes by. The weather is always clear, and everything else is as the player likes it. */
export const clearDayIn = (season: Season, settings: Settings): Settings => ({ ...settings, season, weather: 'clear', intensity: HAZE })

/**
 * A year in the forest that passes evenly from 0 to 1, and only on clear days. The stream keeps the water that it has: a flight
 * before the walk must not drain or fill what an earlier walk dammed up. And nobody changes clothes meanwhile.
 */
export const planYear = (settings: Settings): ((share: number) => MomentOfYear) => {
  const { inflow, temperature } = targetEnvironment(settings)
  const looks = YEAR.map((season) => ({ ...targetEnvironment(clearDayIn(season, settings)), inflow, temperature }))
  const last = YEAR.length - 1
  /** 0 in the middle of the first season, `last` in the middle of the last one, and still for a while in the middle of each. */
  const lookAt = (share: number): Guidance['now'] => {
    const at = share * YEAR.length - 0.5
    const before = clamp(Math.floor(at), 0, last - 1)
    const t = smoothstep(0.5 - TURNING / 2, 0.5 + TURNING / 2, at - before)
    return t === 0 ? looks[before]! : t === 1 ? looks[before + 1]! : betweenEnvironments(looks[before]!, looks[before + 1]!, t)
  }
  return (share) => ({
    now: lookAt(share), soon: lookAt(share + SOON), season: nearestIn(YEAR, Math.floor(share * YEAR.length)),
  })
}
