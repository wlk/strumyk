import type { EnvironmentState } from '../config/environment'

/** What covers chest and arms. A `raincoat` is thin and worn over the shirt, `down` is a quilted jacket. */
export type Top = 'shirt' | 'raincoat' | 'jacket' | 'down'
/** What a walker wears. Boots are not in it: they are of rubber all year, because everybody walks through the stream. */
export interface Clothing {
  readonly top: Top
  readonly hat: 'cap' | 'wool'
  readonly hands: 'bare' | 'gloves'
  readonly scarf: boolean
  readonly trousers: 'light' | 'heavy'
}

/** Late autumn in mist, as the photos show it. */
export const IN_THE_PHOTOS: Clothing = { top: 'jacket', hat: 'wool', hands: 'gloves', scarf: true, trousers: 'heavy' }

/** From here on a shirt is enough; below the others somebody puts on hat and gloves, a scarf, and the down jacket. Degrees Celsius. */
const DEGREES = { shirt: 15.5, hat: 8, scarf: 5.5, down: 0 } as const
/** More than this has to fall for a coat over the shirt. Share of the heaviest rain. */
const FALLS = 0.1

/** `chilly`: how many degrees colder than for most the air feels for this person. */
export const clothingFor = ({ temperature, rainRate, snowRate }: Pick<EnvironmentState, 'temperature' | 'rainRate' | 'snowRate'>, chilly: number): Clothing => {
  const felt = temperature - chilly
  if (felt >= DEGREES.shirt) return { top: Math.max(rainRate, snowRate) > FALLS ? 'raincoat' : 'shirt', hat: 'cap', hands: 'bare', scarf: false, trousers: 'light' }
  const isCold = felt < DEGREES.hat
  return { top: felt < DEGREES.down ? 'down' : 'jacket', hat: isCold ? 'wool' : 'cap', hands: isCold ? 'gloves' : 'bare', scarf: felt < DEGREES.scarf, trousers: 'heavy' }
}

/** Everything that keeps the rain off has a hood. */
export const hasHood = ({ top }: Clothing): boolean => top !== 'shirt'

export const isSame = (a: Clothing, b: Clothing): boolean =>
  a.top === b.top && a.hat === b.hat && a.hands === b.hands && a.scarf === b.scarf && a.trousers === b.trousers
