import { describe, expect, it } from 'vitest'
import { isBlocked } from '../src/net/reach'

const RELAY = 'wss://rooms.example.workers.dev'
const PAGE = 'https://walk.example/strumyk/?room=fast-spring-duck#key=slow-moon-frog'

/** A network in which only these computers answer. Remembers what was asked. */
const network = (...answering: readonly string[]) => {
  const asked: string[] = []
  const get = async (address: string): Promise<unknown> => {
    asked.push(address)
    if (!answering.includes(new URL(address).host)) throw new TypeError('Failed to fetch')
    return {}
  }
  return { asked, get }
}

describe('why the rooms cannot be reached', () => {
  it('is a blocker if the page answers and nothing comes from the address of the relay', async () => {
    expect(await isBlocked(RELAY, PAGE, network('walk.example').get)).toBe(true)
  })

  it('is no blocker if the relay answers something, or the player is offline', async () => {
    expect(await isBlocked(RELAY, PAGE, network('walk.example', 'rooms.example.workers.dev').get)).toBe(false)
    expect(await isBlocked(RELAY, PAGE, network().get)).toBe(false)
  })

  it('is no blocker where rooms go through the page itself, and not for an address that is none', async () => {
    const { asked, get } = network()
    expect(await isBlocked('/', PAGE, get)).toBe(false)
    expect(await isBlocked('wss://', PAGE, get)).toBe(false)
    expect(asked).toEqual([])
  })

  it('tells nobody the room or its password', async () => {
    const { asked, get } = network('walk.example')
    await isBlocked(RELAY, PAGE, get)
    expect(asked.toSorted()).toEqual(['https://rooms.example.workers.dev/', 'https://walk.example/strumyk/'])
  })
})
