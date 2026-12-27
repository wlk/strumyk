import { describe, expect, it } from 'vitest'
import { firstStep, startChoices } from '../src/ui/startChoices'

describe('how a walk begins', () => {
  const choices = startChoices()
  const more = [...choices, { ...choices[0]!, label: 'Another way' }]

  it('offers the walk itself first', () => {
    expect(choices[0]!.id).toBe('alone')
    expect(new Set(choices.map(({ id }) => id)).size).toBe(choices.length)
    for (const { label } of choices) expect(label).not.toBe('')
  })

  it('asks nothing where there is only one way to begin', () => {
    expect(firstStep(choices.slice(0, 1), '', false)).toBe('alone')
  })

  it('asks the player when there is more than one way', () => {
    expect(firstStep(more, '', false)).toBe('ask')
    expect(firstStep(more, '?season=winter', false)).toBe('ask')
  })

  it('lets the address answer in place of the player', () => {
    expect(firstStep(more, '?test=1&walk=alone', false)).toBe('alone')
  })

  it('asks all the same when the address names no way there is', () => {
    expect(firstStep(more, '?walk=backwards', false)).toBe('ask')
    expect(firstStep(more, '?walk=', false)).toBe('ask')
  })

  it('asks nobody who comes by an invitation, whatever else the address says', () => {
    expect(firstStep(more, '', true)).toBe('invited')
    expect(firstStep(more, '?walk=alone', true)).toBe('invited')
  })
})
