import * as THREE from 'three'
import { hasHood, type Clothing } from '../player/clothing'
import { FACES } from '../player/face'
import type { Skins } from './head/skinGeometry'
import { GARMENTS, sew, type Garment, type Numbers } from './patterns'
import { Tailor } from './tailor'

/** Everything that walkers can wear, ready to be drawn, and what of it goes together. */
const geometryOf = ({ position, normal, cloth, open, detail, bones, shares, index }: Numbers): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  geometry.setAttribute('aCloth', new THREE.BufferAttribute(cloth, 1))
  geometry.setAttribute('aOpen', new THREE.BufferAttribute(open, 1))
  if (detail) geometry.setAttribute('aDetail', new THREE.BufferAttribute(detail, 4))
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4))
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(shares, 4))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  return geometry
}

/** Shapes take long to make and are the same for everybody: each is made once, when it is needed, and never given back. */
export class Lasting {
  private geometry: THREE.BufferGeometry | null = null

  constructor(private readonly garment: Garment, private readonly tailor: Tailor) {}

  get isMade(): boolean { return this.geometry !== null }
  /** Made at once if it is not there yet, however long that takes. */
  get whole(): THREE.BufferGeometry { return (this.geometry ??= geometryOf(sew(this.garment))) }
  /** Has it made while the walk goes on. False if nobody does that. */
  order(): boolean { return this.tailor.order(this.garment, (numbers) => { this.geometry ??= geometryOf(numbers) }) }
}

const TAILOR = new Tailor(() => (typeof Worker === 'undefined' ? null : new Worker(new URL('./tailorWorker.ts', import.meta.url), { type: 'module' })))
const SHAPES = Object.fromEntries(GARMENTS.map((garment) => [garment, new Lasting(garment, TAILOR)])) as Readonly<Record<Garment, Lasting>>

/** A place on the body, and what is there in some clothes. Null: nothing. */
export type Worn = (clothing: Clothing) => Lasting | null
const TOPS: Readonly<Record<Clothing['top'], Lasting>> = { shirt: SHAPES.shirt, raincoat: SHAPES.jacket, jacket: SHAPES.jacket, down: SHAPES.down }
/** What players see of their own body, and what of it is only in their shadow. */
export const OWN = {
  legs: () => SHAPES.legs,
  top: ({ top }) => TOPS[top],
  hands: ({ top, hands }) => (hands === 'gloves' ? SHAPES.gloves : top === 'shirt' ? SHAPES.bareArms : SHAPES.bareHands),
  pack: () => SHAPES.pack,
  headShadow: ({ hat }) => (hat === 'cap' ? SHAPES.capShadow : SHAPES.hatShadow),
  hoodShadow: (clothing) => (hasHood(clothing) ? SHAPES.hoodShadow : null),
} as const satisfies Readonly<Record<string, Worn>>
/** What only others see. */
export const OTHERS = {
  eyes: () => SHAPES.eyes,
  hat: ({ hat }) => (hat === 'cap' ? SHAPES.cap : SHAPES.hat),
  scarf: ({ scarf }) => (scarf ? SHAPES.scarf : null),
  collar: ({ top, scarf }) => (scarf ? null : top === 'shirt' ? SHAPES.shirtCollar : SHAPES.collar),
  hoodUp: (clothing) => (hasHood(clothing) ? SHAPES.hoodUp : null),
  hoodDown: (clothing) => (hasHood(clothing) ? SHAPES.hoodDown : null),
} as const satisfies Readonly<Record<string, Worn>>

/**
 * Is everything there for somebody in these clothes? What is missing gets ordered, and is there some pictures later. `isWhole`: with
 * all that only others see. `atOnce`: nobody sees how long a picture takes, so one garment is made in each call instead.
 */
export const isReady = (clothing: Clothing, isWhole: boolean, atOnce: boolean): boolean => {
  const missing = [...Object.values<Worn>(OWN), ...(isWhole ? Object.values<Worn>(OTHERS) : [])].flatMap((worn) => worn(clothing) ?? []).filter(({ isMade }) => !isMade)
  if (missing.length === 0) return true
  if (atOnce || !missing.map((one) => one.order()).every(Boolean)) void missing[0]!.whole
  return false
}
/** Has the faces made that are not yet, one for each step. */
export const faceSteps = (skins: Skins): readonly (() => void)[] => FACES.map((face) => () => skins.of(face))
