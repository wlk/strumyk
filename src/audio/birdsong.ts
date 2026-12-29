import type { Voice } from '../config/fauna'
import { clamp, lerp, smoothstep } from '../core/math'
import { between, type Random } from '../core/random'

/** Samples per second: enough for all but the very highest overtones. Deep voices need only half as many. */
const RATE = { usual: 24000, deep: 12000 } as const
const DEEP: ReadonlySet<Voice> = new Set(['cuckoo', 'woodPigeon', 'raven', 'crane', 'goose', 'mallard', 'boar', 'moorFrog', 'waterFrog', 'rook', 'heron'])
export const rateOf = (voice: Voice): number => (DEEP.has(voice) ? RATE.deep : RATE.usual)

export interface Note {
  /** Seconds after the beginning of the song. */
  readonly at: number
  readonly seconds: number
  /** Hertz at evenly spaced moments of the note, connected by a smooth line. */
  readonly pitch: readonly number[]
  readonly level: number
  /** Loudness of the second, third... harmonic compared to the first one. */
  readonly overtones?: readonly number[]
  /** Quick wavering of the pitch: times per second, and how far in parts of it. */
  readonly trill?: readonly [rate: number, depth: number]
  /** Rattling of the loudness: times per second, and how deep, 0..1. */
  readonly rattle?: readonly [rate: number, depth: number]
  /** Share of hissing noise around the pitch, 0..1. */
  readonly breath?: number
  /** Part of the note in which it gets loud; the rest fades. */
  readonly attack?: number
  /** 1 fades evenly, more dies away sooner, like a knock. */
  readonly decay?: number
}
export interface Phrase { readonly notes: readonly Note[]; /** How much of the forest answers, 0..1. */ readonly echo: number }

const many = <T>(count: number, make: (n: number) => T): readonly T[] => Array.from({ length: Math.round(count) }, (_, n) => make(n))
/** Around 1, for small differences between singers and songs. */
const about = (random: Random, much: number): number => 1 + (random() * 2 - 1) * much

type Singer = (random: Random) => Phrase

/** "Tee-cher, tee-cher": two notes like a squeaky pump. */
const greatTit: Singer = (random) => {
  const [high, step, beat] = [between(random, 4700, 5600), between(random, 1.25, 1.5), between(random, 0.29, 0.38)]
  return { echo: 0.35, notes: many(between(random, 4, 8), (n) => [
    { at: n * beat, seconds: 0.09, pitch: [high * 0.97, high, high * 0.95], level: 0.8 },
    { at: n * beat + beat * 0.42, seconds: 0.13, pitch: [high / step, (high / step) * 0.97], level: 1, overtones: [0.05] },
  ]).flat() }
}

/** A rattling fall of notes that ends in a flourish. */
const chaffinch: Singer = (random) => {
  const [high, low, count] = [between(random, 4700, 5300), between(random, 2700, 3200), between(random, 13, 19)]
  let at = 0
  const fall = many(count, (n) => {
    const t = n / count
    // In three steps, not evenly.
    const pitch = lerp(high, low, (Math.floor(t * 3) + smoothstep(0, 1, (t * 3) % 1) * 0.35) / 3)
    const note: Note = { at, seconds: lerp(0.08, 0.055, t), pitch: [pitch * 1.18, pitch, pitch * 0.82], level: lerp(0.45, 1, t) }
    at += lerp(0.135, 0.085, t)
    return note
  })
  const flourish: readonly Note[] = [
    { at, seconds: 0.1, pitch: [low, low * 1.7, low * 1.2], level: 1 }, { at: at + 0.12, seconds: 0.09, pitch: [low * 1.5, low * 0.9], level: 0.9 }, { at: at + 0.23, seconds: 0.17, pitch: [low * 1.1, low * 1.9, low * 1.35, low * 0.85], level: 1 },
  ]
  return { echo: 0.4, notes: [...fall, ...flourish] }
}

/** Its own name, over and over, never quite in order. */
const chiffchaff: Singer = (random) => {
  const [high, low, beat] = [between(random, 4500, 5000), between(random, 3500, 3900), between(random, 0.36, 0.44)]
  return { echo: 0.35, notes: many(between(random, 8, 15), (n) => {
    const pitch = (random() < 0.8 ? n % 2 === 0 : random() < 0.5) ? high : low
    return { at: n * beat * about(random, 0.03), seconds: 0.11, pitch: [pitch * 1.35, pitch, pitch * 0.94, pitch * 0.96], level: between(random, 0.75, 1), attack: 0.12 }
  }) }
}

/** Calm, fluting phrases, each with a hasty high twitter at its end. */
const blackbird: Singer = (random) => {
  let [at, pitch] = [0, between(random, 1900, 2400)]
  const flutes = many(between(random, 4, 7), (): Note => {
    const next = clamp(pitch * between(random, 0.72, 1.4), 1550, 3000)
    const seconds = between(random, 0.12, 0.34)
    const note: Note = { at, seconds, pitch: random() < 0.4 ? [pitch, pitch * 1.02, next] : [pitch, (pitch + next) / 2, next, next * 0.98], level: between(random, 0.7, 1), overtones: [0.12, 0.04], attack: 0.22, ...(random() < 0.25 && { trill: [between(random, 22, 32), 0.05] as const }) }
    at += seconds + between(random, 0.02, 0.12)
    pitch = next
    return note
  })
  const twitter = many(between(random, 3, 8), (): Note => {
    const high = between(random, 4200, 6800)
    const note: Note = { at, seconds: 0.05, pitch: [high, high * between(random, 0.7, 1.3)], level: between(random, 0.12, 0.28) }
    at += between(random, 0.05, 0.085)
    return note
  })
  return { echo: 0.6, notes: [...flutes, ...twitter] }
}

/** Silvery, thoughtful: thin high notes, then a trickling run. */
const robin: Singer = (random) => {
  let at = 0
  const parts = many(between(random, 3, 5), () => {
    const isRun = random() < 0.55
    const start = between(random, isRun ? 5500 : 3800, 7600)
    const notes = many(isRun ? between(random, 6, 12) : between(random, 1, 3), (n): Note => {
      const pitch = clamp(start * (isRun ? 0.93 ** n : about(random, 0.2)), 2400, 8200)
      const seconds = isRun ? between(random, 0.035, 0.06) : between(random, 0.12, 0.28)
      const note: Note = { at, seconds, pitch: [pitch, pitch * between(random, 0.8, 1.2), pitch * between(random, 0.85, 1.1)], level: between(random, 0.4, 1), ...(!isRun && random() < 0.4 && { trill: [between(random, 30, 45), 0.07] as const }) }
      at += seconds + (isRun ? 0.015 : between(random, 0.03, 0.09))
      return note
    })
    at += between(random, 0.06, 0.2)
    return notes
  })
  return { echo: 0.5, notes: parts.flat() }
}

const cuckoo: Singer = (random) => {
  const [high, third, beat] = [between(random, 640, 720), between(random, 1.19, 1.27), between(random, 1.15, 1.35)]
  const [overtones, attack] = [[0.1, 0.03], 0.25]
  return { echo: 0.75, notes: many(between(random, 4, 8), (n) => [
    { at: n * beat, seconds: 0.19, pitch: [high, high * 1.01, high * 0.96], level: 0.95, overtones, attack }, { at: n * beat + 0.33, seconds: 0.32, pitch: [high / third, (high / third) * 0.99], level: 1, overtones, attack },
  ]).flat() }
}

/** Five coos with the weight on the second. */
const woodPigeon: Singer = (random) => {
  const [pitch, verse] = [between(random, 430, 500), 2.55]
  const coos = [[0, 0.24, 0.6], [0.36, 0.52, 1], [0.98, 0.42, 0.85], [1.55, 0.24, 0.7], [1.88, 0.3, 0.7]] as const
  return { echo: 0.45, notes: many(between(random, 2, 4), (n) => coos.map(([at, seconds, level]): Note =>
    ({ at: n * verse + at, seconds, pitch: [pitch * 0.94, pitch * (level > 0.9 ? 1.06 : 1), pitch * 0.93], level, overtones: [0.16, 0.05], breath: 0.1, attack: 0.3 }))).flat() }
}

/** A short, full whistle: "dee-dleeo". */
const oriole: Singer = (random) => {
  const base = between(random, 1500, 1800)
  const shape = [[0, 0.12, [1, 1.35]], [0.13, 0.12, [1.4, 1.05]], [0.27, 0.16, [1, 1.5, 1.35]], [0.44, 0.34, [1.3, 0.95, 0.88]]] as const
  return { echo: 0.65, notes: shape.slice(random() < 0.4 ? 1 : 0).map(([at, seconds, steps], n) => ({ at, seconds, pitch: steps.map((step) => base * step * about(random, 0.04)), level: n === 1 ? 0.75 : 1, overtones: [0.2, 0.06], attack: 0.25 })) }
}

/** A dozen blows on dry wood in half a second. */
const drumming: Singer = (random) => {
  const [pitch, count] = [between(random, 900, 1400), between(random, 10, 16)]
  let at = 0
  return { echo: 0.7, notes: many(count, (n): Note => {
    const note: Note = { at, seconds: 0.05, pitch: [pitch * 1.1, pitch], level: smoothstep(-1, 3, n) * (1 - 0.6 * (n / count)), overtones: [0.3, 0.2, 0.1], breath: 0.45, attack: 0.02, decay: 4 }
    at += lerp(0.056, 0.042, n / count) * about(random, 0.04)
    return note
  }) }
}

/** Soft, a little sad. */
const bullfinch: Singer = (random) => {
  const pitch = between(random, 2100, 2500)
  return { echo: 0.4, notes: many(between(random, 1, 3), (n) => ({ at: n * between(random, 0.75, 1.1), seconds: 0.27, pitch: [pitch * 1.06, pitch, pitch * 0.86], level: 0.95 - n * 0.1, overtones: [0.12], attack: 0.3 })) }
}

const raven: Singer = (random) => {
  const pitch = between(random, 300, 380)
  return { echo: 0.7, notes: many(between(random, 2, 4), (n) => ({
    at: n * between(random, 0.48, 0.55), seconds: 0.27, pitch: [pitch * 0.92, pitch * 1.08, pitch * 0.85], level: about(random, 0.1) * 0.9, overtones: [0.9, 1, 0.8, 0.5, 0.35, 0.2, 0.1], rattle: [between(random, 62, 78), 0.75] as const, breath: 0.22, attack: 0.15,
  })) }
}

/** A harsh shriek like tearing cloth. */
const jay: Singer = (random) => ({ echo: 0.45, notes: many(between(random, 1, 3), (n) => ({
  at: n * 0.62, seconds: between(random, 0.38, 0.52), pitch: [1650, 1950, 1700, 1450].map((hertz) => hertz * about(random, 0.06)), level: 0.95, overtones: [0.8, 0.35], rattle: [between(random, 85, 115), 0.7] as const, breath: 0.75, attack: 0.1,
})) })

/** Trumpets of several birds that answer each other. */
const crane: Singer = (random) => {
  let at = 0
  return { echo: 0.8, notes: many(between(random, 3, 6), (): Note => {
    const [pitch, seconds] = [between(random, 780, 1050), between(random, 0.35, 0.75)]
    const note: Note = { at, seconds, pitch: [pitch * 0.82, pitch, pitch * 1.02, pitch * 0.94], level: between(random, 0.45, 1), overtones: [0.75, 0.4, 0.25, 0.1], rattle: [between(random, 24, 32), 0.6], attack: 0.12 }
    at += seconds * between(random, 0.5, 1.4)
    return note
  }) }
}

/** A flock on its way, everybody has something to say. */
const goose: Singer = (random) => {
  let at = 0
  return { echo: 0.65, notes: many(between(random, 4, 8), () => {
    const [pitch, level] = [between(random, 430, 620), between(random, 0.35, 1)]
    const [overtones, rattle] = [[0.9, 0.7, 0.5, 0.3, 0.15], [between(random, 45, 60), 0.35] as const]
    const notes: readonly Note[] = [{ at, seconds: 0.13, pitch: [pitch * 0.9, pitch * 1.15], level, overtones, rattle }, { at: at + 0.15, seconds: 0.18, pitch: [pitch * 1.05, pitch * 0.8], level: level * 0.85, overtones, rattle }]
    at += between(random, 0.14, 0.6)
    return notes
  }).flat() }
}

/** Mewing high up. */
const buzzard: Singer = (random) => {
  const pitch = between(random, 2500, 2900)
  return { echo: 0.7, notes: many(between(random, 1, 2), (n) => ({ at: n * 1.7, seconds: between(random, 0.75, 1), pitch: [pitch * 0.86, pitch, pitch * 0.9, pitch * 0.76, pitch * 0.66], level: 1, overtones: [0.3, 0.1], breath: 0.06, attack: 0.1 })) }
}

const mallard: Singer = (random) => {
  const [pitch, count] = [between(random, 230, 290), between(random, 3, 7)]
  return { echo: 0.4, notes: many(count, (n) => ({
    at: n * between(random, 0.24, 0.29), seconds: 0.17, pitch: [pitch * 1.12, pitch * 1.05, pitch * 0.88], level: 1 - (0.65 * n) / count, overtones: [0.7, 1, 0.9, 1, 0.7, 0.5, 0.35, 0.2], rattle: [55, 0.45] as const, breath: 0.2, attack: 0.1,
  })) }
}

/** Dry chirring from the grass. */
const grasshopper: Singer = (random) => {
  const [pitch, beat] = [between(random, 7200, 8600), between(random, 0.052, 0.07)]
  const count = between(random, 16, 38)
  return { echo: 0.05, notes: many(count, (n) => ({ at: n * beat, seconds: beat * 0.72, pitch: [pitch, pitch * 1.04], level: smoothstep(-2, 9, n) * about(random, 0.12) * 0.9, breath: 0.92, attack: 0.3 })) }
}

const boar: Singer = (random) => ({ echo: 0.25, notes: many(between(random, 2, 5), (n) => {
  const pitch = between(random, 95, 130)
  return { at: n * between(random, 0.34, 0.5), seconds: between(random, 0.14, 0.26), pitch: [pitch, pitch * 1.2, pitch * 0.85], level: between(random, 0.6, 1), overtones: [0.95, 0.9, 0.6, 0.4, 0.25, 0.12], rattle: [between(random, 24, 36), 0.6] as const, breath: 0.35, attack: 0.2 }
}) })

/** Soft bubbling, like a bottle that fills under water. */
const moorFrog: Singer = (random) => {
  const [pitch, beat, count] = [between(random, 330, 410), between(random, 0.17, 0.23), Math.round(between(random, 6, 14))]
  return { echo: 0.3, notes: many(count, (n) => ({
    at: n * beat + between(random, 0, 0.02), seconds: between(random, 0.085, 0.115), pitch: [pitch * 0.8, pitch * 1.22, pitch * 1.08].map((hertz) => hertz * about(random, 0.03)),
    // It swells, and the last ones are lost in the evening.
    level: smoothstep(-2, 3, n) * smoothstep(count + 1, count - 3, n) * about(random, 0.12) * 0.9, overtones: [0.35, 0.12], rattle: [between(random, 38, 50), 0.45] as const, attack: 0.3,
  })) }
}

/** A croak that rattles faster than anybody could count, and sometimes the falling end that the ancients heard as "koax". */
const waterFrog: Singer = (random) => {
  const [pitch, beat, count] = [between(random, 880, 1180), between(random, 0.11, 0.14), Math.round(between(random, 5, 9))]
  const [overtones, breath] = [[0.55, 0.8, 0.45, 0.2], 0.22]
  const croaks = many(count, (n): Note => ({
    at: n * beat, seconds: beat * 0.78, pitch: [pitch * 0.88, pitch, pitch * 0.95].map((hertz) => hertz * about(random, 0.02)), level: smoothstep(-2, 2, n) * about(random, 0.1) * 0.9,
    overtones, rattle: [between(random, 90, 110), 0.8], breath, attack: 0.2,
  }))
  const end: Note = { at: count * beat + 0.09, seconds: between(random, 0.2, 0.28), pitch: [pitch * 0.82, pitch * 0.78, pitch * 0.62], level: 0.8, overtones, rattle: [between(random, 70, 85), 0.7], breath, attack: 0.18 }
  return { echo: 0.3, notes: random() < 0.45 ? [...croaks, end] : croaks }
}

/** Hurried chatter that ends in a little rattle, from birds that never stop to sing. */
const swallow: Singer = (random) => {
  let at = 0
  const chatter = many(between(random, 7, 14), (): Note => {
    const pitch = between(random, 3300, 5600)
    const note: Note = { at, seconds: between(random, 0.035, 0.075), pitch: [pitch, pitch * between(random, 0.8, 1.35), pitch * between(random, 0.8, 1.1)], level: between(random, 0.4, 0.95), overtones: [0.08] }
    at += note.seconds + between(random, 0.02, 0.06)
    return note
  })
  const rattle: Note = { at, seconds: between(random, 0.16, 0.26), pitch: [2700, 2900, 2600], level: 0.55, overtones: [0.3], rattle: [between(random, 48, 62), 0.9], breath: 0.2, attack: 0.15 }
  return { echo: 0.12, notes: random() < 0.6 ? [...chatter, rattle] : chatter }
}

/** "Kyow, kyow": it rises quickly and falls slowly. */
const gull: Singer = (random) => {
  const [pitch, beat] = [between(random, 880, 1060), between(random, 0.42, 0.56)]
  return { echo: 0.45, notes: many(between(random, 2, 5), (n) => ({
    at: n * beat, seconds: beat * 0.72, pitch: [pitch * 0.85, pitch * 1.38, pitch * 1.22, pitch * 0.95].map((hertz) => hertz * about(random, 0.03)), level: 1 - n * 0.09, overtones: [0.75, 0.5, 0.3, 0.14], breath: 0.07, attack: 0.16,
  })) }
}

/** A hoarse "kaah", and others of the flock join in. */
const rook: Singer = (random) => {
  let at = 0
  return { echo: 0.5, notes: many(between(random, 2, 6), (): Note => {
    const [pitch, seconds] = [between(random, 520, 690), between(random, 0.26, 0.42)]
    const note: Note = { at, seconds, pitch: [pitch * 0.95, pitch * 1.06, pitch * 0.9], level: between(random, 0.4, 1), overtones: [1, 0.85, 0.6, 0.4, 0.22], rattle: [between(random, 85, 120), 0.65], breath: 0.42, attack: 0.12 }
    at += seconds + between(random, 0.04, 0.5)
    return note
  }) }
}

/** "Chack-chack-chack", dry and quick. */
const fieldfare: Singer = (random) => ({ echo: 0.3, notes: many(between(random, 3, 6), (n) => {
  const pitch = between(random, 1500, 1850)
  return { at: n * between(random, 0.12, 0.16), seconds: 0.07, pitch: [pitch * 1.15, pitch, pitch * 0.8], level: between(random, 0.7, 1), overtones: [0.7, 0.45, 0.2], rattle: [between(random, 120, 150), 0.6] as const, breath: 0.5, attack: 0.08, decay: 1.6 }
}) })

/** One rough "kraak", as if a branch gave way. */
const heron: Singer = (random) => {
  const pitch = between(random, 400, 470)
  return { echo: 0.6, notes: [{ at: 0, seconds: between(random, 0.34, 0.48), pitch: [pitch * 0.9, pitch * 1.12, pitch, pitch * 0.82], level: 1, overtones: [1, 0.9, 0.75, 0.5, 0.3, 0.18], rattle: [between(random, 58, 74), 0.7], breath: 0.32, attack: 0.08 }] }
}

const SINGERS: Readonly<Record<Voice, Singer>> = {
  greatTit, chaffinch, chiffchaff, blackbird, robin, cuckoo, woodPigeon, oriole, drumming, bullfinch, raven, jay, crane, goose, buzzard, mallard, grasshopper, boar, moorFrog, waterFrog,
  swallow, gull, rook, fieldfare, heron,
}

/** One song, different every time. */
export const songOf = (voice: Voice, random: Random): Phrase => SINGERS[voice](random)

/** Silence before a song and the time in which its echo fades, seconds. */
const LEAD = 0.01
const TAIL = 0.9
/** Trunks and slopes throw the sound back: seconds of delay and loudness. */
const ECHOES = [[0.047, 0.34], [0.083, 0.27], [0.121, 0.24], [0.178, 0.2], [0.243, 0.15], [0.337, 0.11], [0.461, 0.07], [0.613, 0.045]] as const

const pitchAt = (pitch: readonly number[], t: number): number => {
  const place = t * (pitch.length - 1)
  const n = Math.min(pitch.length - 2, Math.floor(place))
  return pitch.length === 1 ? pitch[0]! : lerp(pitch[n]!, pitch[n + 1]!, smoothstep(0, 1, place - n))
}

/** Adds a note to the samples, which belong to the caller. */
const play = (samples: Float32Array, { at, seconds, pitch, level, overtones = [], trill = [0, 0], rattle = [0, 0], breath = 0, attack = 0.18, decay = 1 }: Note, random: Random, rate: number): void => {
  const [start, count] = [Math.round((at + LEAD) * rate), Math.round(seconds * rate)]
  const total = 1 + overtones.reduce((sum, v) => sum + v, 0)
  // Noise that is multiplied with the tone lies around its pitch. It changes this fast, in parts of the pitch.
  let [phase, noise] = [0, 0]
  for (let i = 0; i < count && start + i < samples.length; i++) {
    const [t, time] = [i / count, i / rate]
    const hertz = pitchAt(pitch, t) * (1 + trill[1] * Math.sin(2 * Math.PI * trill[0] * time))
    phase += (2 * Math.PI * hertz) / rate
    let tone = Math.sin(phase)
    for (let n = 0; n < overtones.length; n++) if (hertz * (n + 2) < rate * 0.46) tone += overtones[n]! * Math.sin(phase * (n + 2))
    noise += (random() * 2 - 1 - noise) * 0.35
    const rough = 1 - breath + breath * noise * 2.6
    const loud = smoothstep(0, attack, t) * smoothstep(1, attack, t) ** decay * (1 - rattle[1] * (0.5 + 0.5 * Math.sin(2 * Math.PI * rattle[0] * time)))
    samples[start + i]! += (tone / total) * rough * loud * level
  }
}

/** The whole song with the answer of the forest, as loud as possible without clipping. */
export const renderSong = ({ notes, echo }: Phrase, random: Random, rate: number): Float32Array<ArrayBuffer> => {
  const seconds = Math.max(...notes.map((note) => note.at + note.seconds)) + LEAD + TAIL * Math.min(1, echo * 2)
  const dry = new Float32Array(Math.ceil(seconds * rate))
  for (const note of notes) play(dry, note, random, rate)
  const wet = dry.slice()
  for (const [delay, loud] of ECHOES) {
    const shift = Math.round(delay * about(random, 0.12) * rate)
    // Leaves swallow the high notes: every echo is duller than the sound itself.
    let dull = 0
    for (let i = shift; i < wet.length; i++) {
      dull += (dry[i - shift]! - dull) * 0.55
      wet[i]! += dull * loud * echo
    }
  }
  const peak = wet.reduce((most, v) => Math.max(most, Math.abs(v)), 1e-6)
  const fade = Math.min(wet.length, Math.round(0.03 * rate))
  return wet.map((v, i) => (v / peak) * Math.min(1, (wet.length - 1 - i) / fade))
}
