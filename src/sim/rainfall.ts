import type { EnvironmentState } from '../config/environment'
import { lerp } from '../core/math'

/**
 * How much rain gathers on the ground in the heaviest rain, m/s. That is nearly a hundred times more than outside: nobody waits an hour for a puddle.
 * `stays`: seconds until about two thirds of it are gone again, on dry ground in the sun and where everything is soaked.
 */
const RAIN = { falls: 0.001, stays: [140, 420] } as const

type Weather = Pick<EnvironmentState, 'rainRate' | 'wetness' | 'standingRain'>

const staysFor = ({ wetness }: Weather): number => lerp(...RAIN.stays, wetness)

/** Metres of rain on the ground after this weather has gone on for long. */
export const usualRain = (weather: Weather): number => weather.standingRain + weather.rainRate * RAIN.falls * staysFor(weather)

/** Metres of rain that stand on the ground after `dt` more seconds: some falls, some seeps away. */
export const rainAfter = (gathered: number, weather: Weather, dt: number): number => {
  const goal = usualRain(weather)
  return goal + (gathered - goal) * Math.exp(-dt / staysFor(weather))
}
