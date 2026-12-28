import { describe, expect, it } from 'vitest'
import { firstStep, startChoices } from '../src/ui/startChoices'

describe('how a walk begins', () => {
  const withRooms = startChoices({ rooms: true })
  const without = startChoices({ rooms: false })
  const ids = (choices: typeof withRooms): readonly string[] => choices.map(({ id }) => id)

  it('offers to walk alone or together where there are rooms, alone first', () => {
    expect(ids(withRooms).slice(0, 2)).toEqual(['alone', 'together'])
    expect(withRooms[0]!.label).toBe('Walk alone')
    expect(withRooms[1]!.label).toBe('Walk together')
    for (const { hint } of withRooms.slice(0, 2)) expect(hint).not.toBe('')
  })

  it('offers the flight over the forest last, with rooms and without', () => {
    expect(ids(withRooms)).toEqual(['alone', 'together', 'demo'])
    expect(ids(without)).toEqual(['alone', 'demo'])
    expect(withRooms.at(-1)!.label).toBe('Watch the flyover')
  })

  it('does not offer what cannot be had: without a relay nobody walks together, and nobody is called alone', () => {
    expect(ids(without)).not.toContain('together')
    expect(without[0]).toMatchObject({ id: 'alone', label: 'Begin the walk' })
  })

  it('names every way once', () => {
    for (const choices of [withRooms, without]) {
      expect(new Set(ids(choices)).size).toBe(choices.length)
      for (const { label } of choices) expect(label).not.toBe('')
    }
  })

  it('asks the player when there is more than one way', () => {
    expect(firstStep(withRooms, '', false)).toBe('ask')
    expect(firstStep(withRooms, '?season=winter', false)).toBe('ask')
  })

  it('asks nothing where there is only one way to begin', () => {
    expect(firstStep(without.slice(0, 1), '', false)).toBe('alone')
  })

  it('lets the address answer in place of the player', () => {
    expect(firstStep(withRooms, '?test=1&walk=alone', false)).toBe('alone')
    expect(firstStep(withRooms, '?walk=together&quality=low', false)).toBe('together')
    expect(firstStep(without, '?walk=demo', false)).toBe('demo')
  })

  it('asks all the same when the address names no way there is', () => {
    expect(firstStep(withRooms, '?walk=backwards', false)).toBe('ask')
    expect(firstStep(withRooms, '?walk=', false)).toBe('ask')
  })

  it('opens no room for an address that asks for one where there are none', () => {
    expect(firstStep(without.slice(0, 1), '?walk=together', false)).toBe('alone')
  })

  it('asks nobody who has just chosen a walk in the settings: it goes on alone', () => {
    expect(firstStep(withRooms, '', false, true)).toBe('alone')
    expect(firstStep(withRooms, '?season=winter', false, true)).toBe('alone')
  })

  it('still follows an address that says how to begin after such a choice', () => {
    expect(firstStep(withRooms, '?walk=together', false, true)).toBe('together')
  })

  it('asks nobody who comes by an invitation, whatever else the address says', () => {
    expect(firstStep(withRooms, '', true)).toBe('invited')
    expect(firstStep(withRooms, '?walk=alone', true)).toBe('invited')
    expect(firstStep(withRooms, '', true, true)).toBe('invited')
  })
})
