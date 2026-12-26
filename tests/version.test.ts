import { describe, expect, it } from 'vitest'
import { VERSION, versionText } from '../src/config/version'

describe('version', () => {
  it('tells when the game was built, in the time zone of the player', () => {
    const builtAt = '2026-12-26T17:54:31.123Z'
    expect(versionText(builtAt, 'UTC')).toBe('Version of 26 Dec 2026, 17:54 UTC')
    expect(versionText(builtAt, 'Europe/Warsaw')).toBe('Version of 26 Dec 2026, 18:54 CET')
  })

  it('has a new date when it is already tomorrow for the player', () => {
    expect(versionText('2026-12-31T23:30:00Z', 'Europe/Warsaw')).toBe('Version of 1 Jan 2027, 00:30 CET')
  })

  it('calls everything without a valid build time a development version', () => {
    expect(versionText('')).toBe('Development version')
    expect(versionText('yesterday')).toBe('Development version')
    expect(VERSION).toBe('Development version')
  })
})
