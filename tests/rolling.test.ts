import { describe, expect, it } from 'vitest'
import { Rolling } from '../src/core/rolling'

const never = () => false
const make = (log: string[] = [], keep = 40) => new Rolling<string>({
  from: 100, size: 10, count: 50, reach: 25, keep,
  *make(n) { log.push(`start ${n}`); yield; log.push(`end ${n}`); return `piece ${n}` },
  drop: (piece) => { log.push(`drop ${piece}`) },
})
const numbers = (rolling: Rolling<string>) => [...rolling.pieces.keys()].toSorted((a, b) => a - b)

describe('pieces of the world around the player', () => {
  it('makes those within reach, nearest first', () => {
    const log: string[] = []
    const row = make(log)
    row.follow(305)
    expect(row.isComplete).toBe(false)
    row.work(never)
    expect(row.isComplete).toBe(true)
    expect(numbers(row)).toEqual([18, 19, 20, 21, 22])
    expect(log[0]).toBe('start 20')
    expect(log.filter((line) => line.startsWith('start')).slice(1, 3).toSorted()).toEqual(['start 19', 'start 21'])
  })

  it('stops for a break in the middle of a piece and goes on from there', () => {
    const log: string[] = []
    const row = make(log)
    row.follow(305)
    row.work(() => true)
    expect(log).toEqual(['start 20'])
    expect(row.pieces.size).toBe(0)
    row.work(() => true)
    expect(log).toEqual(['start 20', 'end 20'])
    expect(row.pieces.get(20)).toBe('piece 20')
  })

  it('gives up what is far away, and only that', () => {
    const log: string[] = []
    const row = make(log)
    row.follow(305)
    row.work(never)
    row.follow(335)
    row.work(never)
    expect(numbers(row)).toEqual([19, 20, 21, 22, 23, 24, 25])
    expect(log.filter((line) => line.startsWith('drop'))).toEqual(['drop piece 18'])
  })

  it('forgets a half-made piece the player has left behind', () => {
    const row = make()
    row.follow(305)
    row.work(() => true)
    row.follow(500)
    row.work(never)
    expect(numbers(row)).toEqual([37, 38, 39, 40, 41, 42])
  })

  it('finishes a half-made piece where nothing is ever given up', () => {
    const log: string[] = []
    const row = make(log, Infinity)
    row.follow(305)
    row.work(() => true)
    row.follow(500)
    row.work(never)
    expect(log.slice(0, 2)).toEqual(['start 20', 'end 20'])
    expect(row.pieces.has(20)).toBe(true)
  })

  it('ends at both ends of the row', () => {
    const row = make()
    row.follow(90)
    row.work(never)
    expect(numbers(row)).toEqual([0, 1])
    row.follow(599)
    row.work(never)
    expect(numbers(row)).toEqual([47, 48, 49])
  })

  it('drops everything when it is cleared', () => {
    const log: string[] = []
    const row = make(log)
    row.follow(305)
    row.work(never)
    row.clear()
    expect(row.pieces.size).toBe(0)
    expect(log.filter((line) => line.startsWith('drop')).length).toBe(5)
  })
})
