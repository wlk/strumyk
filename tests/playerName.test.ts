import { describe, expect, it } from 'vitest'
import { cleanName, isPlayerName, madeUpName, NAME_LENGTH, nameFrom } from '../src/config/playerName'

describe('the name a player gives themselves', () => {
  it('is taken as it was typed, without the spaces around it and with one space between words', () => {
    expect(cleanName('  Anna ')).toBe('Anna')
    expect(cleanName('Jean-Luc   de  la Tour')).toBe('Jean-Luc de la Tour')
    expect(cleanName("O'Neil")).toBe("O'Neil")
    expect(cleanName('Walker 2')).toBe('Walker 2')
  })

  it('may be written in any script', () => {
    for (const name of ['Zoë', 'Łukasz', 'Ægir', '王伟', 'Олена', 'Αθηνά', 'محمد', 'रवि']) expect(cleanName(name), name).toBe(name.normalize('NFC'))
    // The same letter, written in one piece and in two, is one name.
    expect(cleanName('Zoe\u0308')).toBe('Zo\u00eb')
  })

  it('is no name if it is empty, too long, or nothing but signs', () => {
    expect(cleanName('')).toBeNull()
    expect(cleanName('   ')).toBeNull()
    expect(cleanName('-')).toBeNull()
    expect(cleanName("' .")).toBeNull()
    expect(cleanName('a'.repeat(NAME_LENGTH))).toBe('a'.repeat(NAME_LENGTH))
    expect(cleanName('a'.repeat(NAME_LENGTH + 1))).toBeNull()
    expect(cleanName(7)).toBeNull()
    expect(cleanName(null)).toBeNull()
    expect(cleanName(['Anna'])).toBeNull()
  })

  it('has nothing in it that could change the page of another player or hide what stands there', () => {
    const bad = [
      '<b>Anna</b>', 'Anna<script>', 'a&amp;b', 'Anna\nBob', 'Anna\tBob', 'Anna\u0000', 'Anna\u202eBob', 'Anna\u200bBob', 'Anna\u2066Bob', 'An\ufeffna',
      'An\u0301\u0301\u0301\u0301na', 'Anna 😀', 'a/b', 'a\\b', 'a"b', 'a`b', 'a=b', 'a;b', 'a{b}', 'a%b', 'a#b', 'a@b',
    ]
    for (const name of bad) expect(cleanName(name), JSON.stringify(name)).toBeNull()
    // Letters and marks that draw nothing: a name of them is none, and with them one name looks like another.
    const unseen = ['\u3164', 'An\u3164\u3164na', 'Anna\uffa0', '\u115f\u1160', 'Anna\u034f', 'Anna\ufe0f', 'Anna\u{e0100}', 'Anna\u17b4', 'Anna\u180b']
    for (const name of unseen) expect(cleanName(name), JSON.stringify(name)).toBeNull()
    // What cannot be seen at the ends goes away with the spaces there.
    expect(cleanName('\ufeffAnna\u00a0')).toBe('Anna')
  })

  it('is told to others only exactly as it is shown', () => {
    expect(isPlayerName('Anna')).toBe(true)
    expect(isPlayerName(' Anna')).toBe(false)
    expect(isPlayerName('Anna  B')).toBe(false)
    expect(isPlayerName('Zoe\u0308')).toBe(false)
    expect(isPlayerName('')).toBe(false)
    expect(isPlayerName(undefined)).toBe(false)
  })

  it('is made up of two words for whoever has not chosen one, and every such name is a name', () => {
    expect(nameFrom([1, 3])).toBe('Slow Heron')
    const names = new Set<string>()
    for (let a = 0; a < 256; a++) {
      for (let b = 0; b < 256; b++) {
        const name = nameFrom([a, b])
        if (!isPlayerName(name)) throw new Error(`${name} is no name`)
        names.add(name)
      }
    }
    expect(names.size).toBe(128 * 128)
  })

  it('is made up by chance at the first start: a name, and not the same for everybody', () => {
    const names = Array.from({ length: 30 }, madeUpName)
    for (const name of names) expect(isPlayerName(name), name).toBe(true)
    expect(new Set(names).size).toBeGreaterThan(1)
  })
})
