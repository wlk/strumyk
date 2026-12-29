/** What can be typed into the terminal, by the alphabet. What becomes of it stands in game/shell/cheats.ts. */
export type Cheat = 'give-me-stones' | 'help'

export const CHEATS: Readonly<Record<Cheat, string>> = {
  'give-me-stones': 'A small heap of stones where you look',
  help: 'What can be typed here',
}
const NAMES = Object.keys(CHEATS) as readonly Cheat[]
/** The key that opens the terminal is also how every command begins. */
export const MARK = '/'
/** Lines that can be brought back. */
const REMEMBERED = 30

export const written = (cheat: Cheat): string => `${MARK}${cheat}`
/** What people type: capitals, spaces around it and between the words, and no stroke in front of it. */
const tidy = (line: string): string => line.trim().toLowerCase().replace(/^\/+/, '').replace(/[\s_]+/g, '-')
const startingWith = (line: string): readonly Cheat[] => NAMES.filter((name) => name.startsWith(tidy(line)))
const like = (line: string): Cheat | undefined => startingWith(line)[0] ?? NAMES.find((name) => name.includes(tidy(line)))

/** The command in a line, or null if there is none of that name. */
export const readCheat = (line: string): Cheat | null => NAMES.find((name) => name === tidy(line)) ?? null

/** The line with the rest of the word, as far as it is clear which one is meant. */
export const completed = (line: string): string => {
  const [first, ...others] = startingWith(line)
  if (!first || tidy(line) === '') return line
  const isShared = (length: number): boolean => others.every((name) => name.startsWith(first.slice(0, length)))
  let length = first.length
  while (!isShared(length)) length--
  return `${MARK}${first.slice(0, length)}`
}

/** Why nothing happened, and what may have been meant. */
export const unknownCheat = (line: string): string => {
  const likely = like(line)
  return likely ? `There is no command ${MARK}${tidy(line)}. Did you mean ${written(likely)}?` : `There is no command ${MARK}${tidy(line)}. Type ${written('help')} to see them all.`
}

/** The lines that were typed before. The arrow keys go back through them, and forward again to the one that is being typed. */
export class TypedLines {
  private lines: readonly string[] = []
  /** Which one is shown: the first after the last is the one that is being typed. */
  private at = 0
  private draft = ''

  add(line: string): void {
    // The same line again and again is only worth one step back.
    this.lines = [...this.lines.filter((other) => other !== line), line].slice(-REMEMBERED)
    this.at = this.lines.length
    this.draft = ''
  }

  /** `now` is what stands in the field, to come back to. */
  earlier(now: string): string {
    if (this.at === this.lines.length) this.draft = now
    this.at = Math.max(0, this.at - 1)
    return this.lines[this.at] ?? now
  }

  later(now: string): string {
    if (this.at === this.lines.length) return now
    this.at++
    return this.lines[this.at] ?? this.draft
  }
}
