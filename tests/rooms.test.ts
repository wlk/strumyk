import { describe, expect, it } from 'vitest'
import { admit, fullBucket, hostOf, lock, NEW_ROOM, newsFor, receivers, spend, type Kept, type Member } from '../src/net/relay'
import { control, fromPlayer, LIMITS, MOST_PLAYERS, PROTOCOL, readPlayerFrame, readRelayFrame, toAll, toOne, toOthers, TRIES, type Hello } from '../src/net/wire'
import { isName, nameFrom, randomName, WORD_LISTS } from '../src/net/words'

const hello = (patch: Partial<Hello> = {}): Hello => ({ type: 'hello', protocol: PROTOCOL, build: 'b1', key: null, create: false, ...patch })
const member = (id: number, since = id): Member => ({ id, since, build: 'b1' })
const locked: Kept = { ...NEW_ROOM, key: 'calm-river-otter' }

describe('names of rooms', () => {
  it('are four plain words that can be read out', () => {
    expect(nameFrom([0, 0, 0, 0])).toBe('fast-spring-duck-sings')
    for (let n = 0; n < 50; n++) {
      expect(isName(randomName())).toBe(true)
      expect(randomName().split('-')).toHaveLength(4)
    }
  })

  it('of three words are still names: links that were sent and walks that were saved have them', () => {
    expect(isName('fast-spring-duck')).toBe(true)
  })

  it('come from lists without doubles, so every byte gives another word', () => {
    for (const words of WORD_LISTS) {
      expect(words).toHaveLength(128)
      expect(new Set(words).size).toBe(128)
      expect(words.every((word) => /^[a-z]{2,12}$/.test(word))).toBe(true)
    }
    expect(new Set(WORD_LISTS.flat()).size).toBe(4 * 128)
  })

  it('are hard to guess', () => {
    const names = new Set(Array.from({ length: 300 }, randomName))
    expect(names.size).toBeGreaterThan(295)
  })

  it('are nothing else', () => {
    for (const text of ['', 'fast-spring', 'Fast-Spring-Duck', 'fast spring duck', 'a-b-c', 'fast-spring-duck-sings-otter', 'fast-spring-duck-', '../etc/passwd', 'fast-spring-duck\n', 7, null]) expect(isName(text)).toBe(false)
  })
})

describe('frames', () => {
  it('say who they are for', () => {
    expect(readPlayerFrame(toAll('x{1}'))).toEqual({ kind: 'all', body: 'x{1}' })
    expect(readPlayerFrame(toOthers(''))).toEqual({ kind: 'others', body: '' })
    expect(readPlayerFrame(toOne(3, 'hi'))).toEqual({ kind: 'to', to: 3, body: 'hi' })
    expect(readRelayFrame(fromPlayer(2, 'a1'))).toEqual({ kind: 'from', from: 2, body: 'a1' })
  })

  it('carry the words between player and relay', () => {
    expect(readPlayerFrame(control(hello({ key: 'calm-river-otter', create: true })))).toEqual({ kind: 'control', message: hello({ key: 'calm-river-otter', create: true }) })
    expect(readPlayerFrame(control({ type: 'lock', on: true }))).toEqual({ kind: 'control', message: { type: 'lock', on: true } })
    const welcome = { type: 'welcome', you: 1, players: [0], host: 0, locked: true, key: null } as const
    expect(readRelayFrame(control(welcome))).toEqual({ kind: 'control', message: welcome })
    const left = { type: 'left', player: 0, host: 1, locked: true, key: 'calm-river-otter' } as const
    expect(readRelayFrame(control(left))).toEqual({ kind: 'control', message: left })
    expect(readRelayFrame(control({ type: 'refused', why: 'full' }))).toEqual({ kind: 'control', message: { type: 'refused', why: 'full' } })
    expect(readRelayFrame(control({ type: 'joined', player: 3 }))).toEqual({ kind: 'control', message: { type: 'joined', player: 3 } })
  })

  it('are thrown away when they make no sense', () => {
    for (const frame of ['', 'x', 't9hello', 'tx', 'c', 'c{}', 'c[]', 'cnull', 'c{"type":"hello"}', 'c{"type":"hello","protocol":1,"build":"b","key":"no name","create":false}',
      'c{"type":"lock","on":"yes"}', `a${'x'.repeat(LIMITS.frame)}`]) expect(readPlayerFrame(frame)).toBeNull()
    for (const frame of ['', 'm', 'm7x', 'm-1', 'c{"type":"welcome","you":9,"players":[],"host":0,"locked":false,"key":null}', 'c{"type":"refused","why":"mood"}',
      'c{"type":"welcome","you":1,"players":[0,5],"host":0,"locked":false,"key":null}', 'c{"type":"joined","player":4}', 'c{"type":"room","host":0,"locked":1,"key":null}']) expect(readRelayFrame(frame)).toBeNull()
  })
})

describe('a room', () => {
  it('lets the first one in and makes them the host', () => {
    const result = admit([], null, hello({ create: true }), 1000)
    expect(result).toEqual({ ok: true, member: { id: 0, since: 1000, build: 'b1' }, kept: NEW_ROOM })
  })

  it('gives everybody the lowest free number', () => {
    const next = admit([member(0), member(2)], NEW_ROOM, hello(), 5)
    expect(next.ok && next.member.id).toBe(1)
  })

  it(`is full with ${MOST_PLAYERS} players`, () => {
    const members = Array.from({ length: MOST_PLAYERS }, (_, n) => member(n))
    expect(admit(members, NEW_ROOM, hello(), 9)).toMatchObject({ ok: false, why: 'full' })
  })

  it('does not hand out a name twice', () => {
    expect(admit([member(0)], NEW_ROOM, hello({ create: true }), 9)).toMatchObject({ ok: false, why: 'taken' })
    // Also an empty room is somebody's for a month.
    expect(admit([], NEW_ROOM, hello({ create: true }), 9)).toMatchObject({ ok: false, why: 'taken' })
  })

  it('takes nobody with another version of the game or of the protocol', () => {
    expect(admit([member(0)], NEW_ROOM, hello({ build: 'b2' }), 9)).toMatchObject({ ok: false, why: 'build' })
    expect(admit([], NEW_ROOM, hello({ build: 'b2' }), 9).ok).toBe(true)
    expect(admit([], null, hello({ protocol: PROTOCOL + 1 }), 9)).toMatchObject({ ok: false, why: 'protocol' })
    // Pages from before cannot read a password of four words: they would lock a room that nobody could enter.
    expect(admit([], null, hello({ protocol: 1 }), 9)).toMatchObject({ ok: false, why: 'protocol' })
  })

  it('asks for its password', () => {
    expect(admit([member(0)], locked, hello(), 9)).toMatchObject({ ok: false, why: 'password', kept: { fails: 1, failsSince: 9 } })
    expect(admit([member(0)], locked, hello({ key: 'calm-river-heron' }), 9)).toMatchObject({ ok: false, why: 'password' })
    expect(admit([member(0)], locked, hello({ key: 'calm-river-otter' }), 9).ok).toBe(true)
    // Nobody learns whether a locked room is full without knowing the password.
    const members = Array.from({ length: MOST_PLAYERS }, (_, n) => member(n))
    expect(admit(members, locked, hello(), 9)).toMatchObject({ ok: false, why: 'password' })
  })

  it('stops listening after too many wrong passwords, and listens again later', () => {
    let kept = locked
    for (let n = 0; n < TRIES.most; n++) {
      const result = admit([], kept, hello({ key: 'slow-moon-frog' }), 1000 + n)
      expect(result).toMatchObject({ ok: false, why: 'password' })
      kept = result.kept!
    }
    expect(admit([], kept, hello({ key: 'calm-river-otter' }), 2000)).toMatchObject({ ok: false, why: 'tries' })
    const later = admit([], kept, hello({ key: 'calm-river-otter' }), 1000 + TRIES.within + 1)
    expect(later).toMatchObject({ ok: true, kept: { fails: 0 } })
  })

  it('has the one who is there longest as its host', () => {
    expect(hostOf([member(2, 50), member(0, 70), member(1, 60)])).toBe(2)
    expect(hostOf([member(1, 5), member(0, 5)])).toBe(0)
    expect(hostOf([])).toBe(0)
  })

  it('tells its password to the host only', () => {
    const members = [member(0, 1), member(1, 2)]
    expect(newsFor(0, members, locked)).toEqual({ host: 0, locked: true, key: 'calm-river-otter' })
    expect(newsFor(1, members, locked)).toEqual({ host: 0, locked: true, key: null })
  })

  it('is locked and opened by the host alone', () => {
    const members = [member(0, 1), member(1, 2)]
    const made = lock(members, NEW_ROOM, 0, true, () => 'calm-river-otter')
    expect(made).toEqual({ key: 'calm-river-otter', fails: 0, failsSince: 0 })
    expect(lock(members, NEW_ROOM, 1, true, () => 'x')).toBeNull()
    // Locking twice keeps the password that the others already know.
    expect(lock(members, made!, 0, true, () => 'slow-moon-frog')).toBe(made)
    expect(lock(members, made!, 0, false, () => 'x')).toEqual(NEW_ROOM)
    expect(lock(members, made!, 3, false, () => 'x')).toBeNull()
  })

  it('passes frames on to the right players', () => {
    const members = [member(0), member(1), member(3)]
    expect(receivers(members, 1, { kind: 'all', body: '' })).toEqual([0, 1, 3])
    expect(receivers(members, 1, { kind: 'others', body: '' })).toEqual([0, 3])
    expect(receivers(members, 1, { kind: 'to', to: 3, body: '' })).toEqual([3])
    expect(receivers(members, 1, { kind: 'to', to: 2, body: '' })).toEqual([])
    expect(receivers(members, 1, { kind: 'to', to: 1, body: '' })).toEqual([])
  })

  it('lets nobody flood the others', () => {
    const allowance = { frames: 10, characters: 1000, burstSeconds: 2 }
    let bucket = fullBucket(allowance, 0)
    for (let n = 0; n < 20; n++) {
      const next = spend(bucket, allowance, 10, 0)
      expect(next).not.toBeNull()
      bucket = next!
    }
    expect(spend(bucket, allowance, 10, 0)).toBeNull()
    // Half a second later there is room for five more.
    expect(spend(bucket, allowance, 10, 500)).toMatchObject({ frames: 4 })
    expect(spend(fullBucket(allowance, 0), allowance, 2001, 0)).toBeNull()
  })
})
