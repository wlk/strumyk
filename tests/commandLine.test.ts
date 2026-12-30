import { describe, expect, it } from 'vitest'
import { CHEATS, completed, readCheat, TypedLines, unknownCheat, written, type Cheat } from '../src/ui/commandLine'

describe('a line in the terminal', () => {
  it('is a command, however people write it', () => {
    for (const line of ['/give-me-stones', ' /Give-Me-Stones ', 'give-me-stones', 'give me stones', '//give_me_stones', '/ give me stones']) expect(readCheat(line), line).toBe('give-me-stones')
    for (const cheat of Object.keys(CHEATS) as readonly Cheat[]) expect(readCheat(written(cheat))).toBe(cheat)
  })

  it('is none if there is no command of that name, and says so', () => {
    for (const line of ['', '/', '/give', '/give-me-gold', '/constructor', '/__proto__']) expect(readCheat(line), line).toBeNull()
    expect(unknownCheat('/give-me')).toBe('There is no command /give-me. Did you mean /give-me-stones?')
    expect(unknownCheat('/Stones')).toBe('There is no command /stones. Did you mean /give-me-stones?')
    expect(unknownCheat('/fly')).toBe('There is no command /fly. Type /help to see them all.')
  })

  it('is completed as far as it is clear what is meant', () => {
    expect(completed('/g')).toBe('/give-me-stones')
    expect(completed('he')).toBe('/help')
    expect(completed('/give-me-stones')).toBe('/give-me-stones')
    for (const line of ['/', '', '/fly']) expect(completed(line), line).toBe(line)
  })
})

describe('the lines that were typed before', () => {
  it('come back one by one, and at the end the line that was being typed', () => {
    const lines = new TypedLines()
    lines.add('/one')
    lines.add('/two')
    expect(lines.earlier('/dra')).toBe('/two')
    expect(lines.earlier('/two')).toBe('/one')
    expect(lines.earlier('/one')).toBe('/one')
    expect(lines.later('/one')).toBe('/two')
    expect(lines.later('/two')).toBe('/dra')
    expect(lines.later('/dra')).toBe('/dra')
  })

  it('leave the field alone as long as there are none', () => {
    const lines = new TypedLines()
    expect(lines.earlier('/x')).toBe('/x')
    expect(lines.later('/x')).toBe('/x')
  })

  it('are kept once each', () => {
    const lines = new TypedLines()
    for (const line of ['/one', '/two', '/one']) lines.add(line)
    expect(lines.earlier('')).toBe('/one')
    expect(lines.earlier('')).toBe('/two')
    expect(lines.earlier('')).toBe('/two')
  })
})
