import { ease, lerp } from '../core/math'
import { mushroomsUp } from './mushrooms'
import type { Season, Settings, Weather } from './settings'

/** Linear RGB, 0..1. */
export type Rgb = readonly [number, number, number]

/** Everything the renderer and the simulations need to know about season and weather. */
export interface EnvironmentState {
  readonly fogColor: Rgb
  readonly fogDensity: number
  readonly skyTop: Rgb
  readonly sunColor: Rgb
  readonly sunIntensity: number
  readonly ambientColor: Rgb
  readonly ambientIntensity: number
  readonly clouds: number
  readonly exposure: number
  /** Of the air, degrees Celsius. People dress for it. */
  readonly temperature: number
  /** Ground and object wetness. */
  readonly wetness: number
  readonly snowCover: number
  /** Canopy leaf density; the understorey keeps leaves longer, as in the photos. */
  readonly foliage: number
  readonly understorey: number
  readonly foliageColorA: Rgb
  readonly foliageColorB: Rgb
  readonly litterTint: Rgb
  /** Share of the leaves of last autumn that still lies on the ground. */
  readonly fallenLeaves: number
  /** How easily leaves let go of their twigs, 0..1. */
  readonly leafFall: number
  readonly herbs: number
  readonly flowers: number
  /** Share of the mushrooms of each kind that are up, 0..1, in the order of `MUSHROOMS`. */
  readonly mushrooms: readonly number[]
  readonly rainRate: number
  readonly snowRate: number
  /** How far the stream has frozen: 0 open, 1 only fast water left. */
  readonly ice: number
  /** Water entering the stream, cubic metres per second. */
  readonly inflow: number
  /** Rain that stands on the ground even when none has fallen for long, metres: the wet and the dry times of the year. */
  readonly standingRain: number
  readonly wind: number
  readonly treeWetTarget: number
  readonly treeSnowTarget: number
}

interface SeasonLook extends Pick<EnvironmentState,
  'foliage' | 'understorey' | 'foliageColorA' | 'foliageColorB' | 'litterTint' | 'fallenLeaves' | 'leafFall' | 'herbs' | 'flowers' | 'standingRain'> {
  readonly snow: number
  /** Ice on the stream in dry weather, and while snow falls. */
  readonly ice: number
  readonly snowIce: number
  readonly baseInflow: number
  readonly sun: Rgb
  readonly warmth: Rgb
}

const SEASON_LOOKS: Record<Season, SeasonLook> = {
  spring: {
    foliage: 0.42, understorey: 0.75, foliageColorA: [0.115, 0.2, 0.035], foliageColorB: [0.21, 0.29, 0.07],
    litterTint: [0.76, 0.69, 0.6], fallenLeaves: 0.6, leafFall: 0.004, herbs: 0.9, flowers: 1, snow: 0, ice: 0, snowIce: 0, baseInflow: 0.024, standingRain: 0.02,
    sun: [1, 0.93, 0.82], warmth: [0.98, 1.02, 0.98],
  },
  summer: {
    foliage: 1, understorey: 1, foliageColorA: [0.035, 0.085, 0.018], foliageColorB: [0.085, 0.15, 0.03],
    litterTint: [0.66, 0.58, 0.48], fallenLeaves: 0.42, leafFall: 0.003, herbs: 1, flowers: 0.08, snow: 0, ice: 0, snowIce: 0, baseInflow: 0.013, standingRain: 0,
    sun: [1, 0.95, 0.86], warmth: [0.97, 1.02, 0.96],
  },
  autumn: {
    foliage: 0.5, understorey: 0.8, foliageColorA: [0.4, 0.11, 0.015], foliageColorB: [0.6, 0.32, 0.04],
    litterTint: [1.12, 1.0, 0.88], fallenLeaves: 0.9, leafFall: 0.4, herbs: 0.3, flowers: 0, snow: 0, ice: 0, snowIce: 0, baseInflow: 0.017, standingRain: 0.004,
    sun: [1, 0.87, 0.68], warmth: [1.03, 1, 0.95],
  },
  lateAutumn: {
    foliage: 0.012, understorey: 0.3, foliageColorA: [0.42, 0.11, 0.015], foliageColorB: [0.75, 0.34, 0.04],
    litterTint: [1, 1, 1], fallenLeaves: 1, leafFall: 1, herbs: 0.12, flowers: 0, snow: 0, ice: 0, snowIce: 0.62, baseInflow: 0.02, standingRain: 0.01,
    sun: [1, 0.88, 0.74], warmth: [1, 1, 1],
  },
  winter: {
    foliage: 0, understorey: 0.08, foliageColorA: [0.24, 0.1, 0.03], foliageColorB: [0.36, 0.18, 0.06],
    litterTint: [0.8, 0.78, 0.78], fallenLeaves: 1, leafFall: 0.2, herbs: 0, flowers: 0, snow: 0.85, ice: 0.45, snowIce: 1, baseInflow: 0.014, standingRain: 0.01,
    sun: [1, 0.9, 0.8], warmth: [0.96, 0.99, 1.05],
  },
}

type WeatherLook = Pick<EnvironmentState,
  'fogColor' | 'fogDensity' | 'skyTop' | 'sunIntensity' | 'ambientIntensity' | 'clouds' | 'exposure' | 'wetness'>

const weatherLook = (weather: Weather, k: number): WeatherLook => {
  switch (weather) {
    case 'clear':
      return {
        fogColor: [0.62, 0.72, 0.83], fogDensity: lerp(0.0035, 0.0085, k), skyTop: [0.1, 0.24, 0.55],
        sunIntensity: 4.6, ambientIntensity: 0.85, clouds: 0.25, exposure: 1, wetness: 0.12,
      }
    case 'overcast':
      return {
        fogColor: [0.62, 0.65, 0.69], fogDensity: lerp(0.008, 0.02, k), skyTop: [0.5, 0.55, 0.62],
        sunIntensity: 0.55, ambientIntensity: 1.15, clouds: 0.95, exposure: 1.02, wetness: 0.4,
      }
    case 'fog':
      return {
        fogColor: [0.86, 0.865, 0.875], fogDensity: lerp(0.01, 0.036, k), skyTop: [0.92, 0.925, 0.94],
        sunIntensity: 0.45, ambientIntensity: 0.9, clouds: 1, exposure: 1.12, wetness: 0.75,
      }
    case 'rain':
      return {
        fogColor: [0.44, 0.47, 0.51], fogDensity: lerp(0.014, 0.034, k), skyTop: [0.34, 0.37, 0.42],
        sunIntensity: 0.12, ambientIntensity: 0.95, clouds: 1, exposure: 1.12, wetness: 1,
      }
    case 'snow':
      return {
        fogColor: [0.7, 0.73, 0.78], fogDensity: lerp(0.02, 0.05, k), skyTop: [0.6, 0.64, 0.7],
        sunIntensity: 0.18, ambientIntensity: 1.15, clouds: 1, exposure: 0.98, wetness: 0.45,
      }
  }
}

/** Degrees Celsius. Clouds and mist keep the sun off, but also the frost of a clear night in winter. */
const TEMPERATURES: Record<Season, Record<Weather, number>> = {
  spring: { clear: 15, overcast: 12, fog: 9, rain: 9, snow: -1 },
  summer: { clear: 25, overcast: 21, fog: 18, rain: 17, snow: -1 },
  autumn: { clear: 12, overcast: 9, fog: 7, rain: 7, snow: -1 },
  lateAutumn: { clear: 6, overcast: 4, fog: 2, rain: 3, snow: -2 },
  winter: { clear: -8, overcast: -4, fog: -5, rain: 1, snow: -3 },
}

const TREE_WETNESS: Record<Weather, number> = { clear: 0, overcast: 0.15, fog: 0.6, rain: 1, snow: 0.1 }

/** Share of the water that frost keeps back. */
const ICE_HOLDS = 0.35

const multiply = (a: Rgb, b: Rgb): Rgb => [a[0] * b[0], a[1] * b[1], a[2] * b[2]]

export const targetEnvironment = (settings: Settings): EnvironmentState => {
  const { season, weather, intensity, wind, flow } = settings
  const look = SEASON_LOOKS[season]
  const sky = weatherLook(weather, intensity)
  const raining = weather === 'rain'
  const snowing = weather === 'snow'
  const rainRate = raining ? lerp(0.3, 1, intensity) : 0
  const snowCover = snowing ? Math.max(look.snow, 0.55) + 0.12 : look.snow
  const ice = snowing ? look.snowIce * lerp(0.85, 1, intensity) : look.ice
  const summerSun = season === 'summer' && weather === 'clear'
  return {
    ...sky,
    fogColor: multiply(sky.fogColor, look.warmth),
    sunColor: look.sun,
    ambientColor: look.warmth,
    temperature: TEMPERATURES[season][weather],
    wetness: summerSun ? 0 : sky.wetness,
    snowCover,
    foliage: look.foliage,
    understorey: look.understorey,
    foliageColorA: look.foliageColorA,
    foliageColorB: look.foliageColorB,
    litterTint: look.litterTint,
    fallenLeaves: look.fallenLeaves,
    leafFall: look.leafFall,
    herbs: look.herbs,
    flowers: look.flowers,
    standingRain: look.standingRain,
    mushrooms: mushroomsUp(season, snowCover),
    rainRate,
    snowRate: snowing ? lerp(0.35, 1, intensity) : 0,
    ice,
    inflow: look.baseInflow * flow * (1 + rainRate * 1.6) * (1 - ICE_HOLDS * ice),
    wind: Math.min(1, wind * (raining ? 1.4 : 1)),
    treeWetTarget: TREE_WETNESS[weather],
    treeSnowTarget: snowing ? 1 : look.snow * 0.85,
  }
}

/** Seconds it takes each value to move most of the way; the rest use the default. */
const RATES: Partial<Record<keyof EnvironmentState, number>> = {
  snowCover: 0.35, wetness: 0.5, inflow: 0.35, foliage: 0.6, understorey: 0.6, treeWetTarget: 4, treeSnowTarget: 4,
  // Slow enough to watch the stream freeze over.
  ice: 0.032,
}
const DEFAULT_RATE = 0.9

const approach = <T extends number | readonly number[]>(from: T, to: T, t: number): T =>
  (typeof from === 'number'
    ? lerp(from, to as number, t)
    : (from as readonly number[]).map((v, i) => lerp(v, (to as readonly number[])[i]!, t))) as T

/** One step of all values of `to`: of the whole environment, or of some of it. */
export const approachEnvironment = <Part extends Partial<EnvironmentState>>(from: Required<Part>, to: Part, dt: number): Part =>
  Object.fromEntries(
    (Object.keys(to) as (keyof EnvironmentState)[]).map((key) => [
      key,
      approach(from[key]!, to[key]!, ease(RATES[key] ?? DEFAULT_RATE, dt)),
    ]),
  ) as unknown as Part

/** With fewer leaves than this share a forest is bare. */
const BARE = 0.05
/** Buds are green when they open: the leaves of a bare forest have their new colour after this share of the change. */
const BUDDING = 0.2
/** Something between two looks of the forest: `t` = 0 is the first, 1 the second. */
export const betweenEnvironments = (from: EnvironmentState, to: EnvironmentState, t: number): EnvironmentState => {
  const coloured = from.foliage < BARE && to.foliage >= BARE ? Math.min(1, t / BUDDING) : t
  return Object.fromEntries((Object.keys(to) as (keyof EnvironmentState)[]).map((key) =>
    [key, approach(from[key], to[key], key === 'foliageColorA' || key === 'foliageColorB' ? coloured : t)])) as unknown as EnvironmentState
}

/** What the sky and the light it sends into the forest are made of. */
const SKY_KEYS = ['fogColor', 'fogDensity', 'skyTop', 'sunColor', 'clouds', 'snowCover'] as const satisfies readonly (keyof EnvironmentState)[]

/** Biggest difference between two skies: lets the renderer skip work as long as it is too small to be seen. */
export const skyDistance = (a: EnvironmentState, b: EnvironmentState): number =>
  SKY_KEYS.reduce((worst, key) => {
    const [va, vb] = [a[key], b[key]].map((v) => (typeof v === 'number' ? [v] : [...v])) as [number[], number[]]
    return Math.max(worst, ...va.map((v, i) => Math.abs(v - vb[i]!)))
  }, 0)
