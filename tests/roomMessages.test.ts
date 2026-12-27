import { describe, expect, it } from 'vitest'
import type { WalkerPose } from '../src/game/companions'
import { applyOp, renumbered, UNTOUCHED, withoutPlayer, type Ledger, type ThingOp } from '../src/game/shared/ledger'
import { encode, FRAME_ROOM, MOST, parse, parseAll, together, type Message, type ThingState } from '../src/game/shared/messages'
import { inParts, PART, readSnapshot, writeSnapshot, type Snapshot } from '../src/game/shared/snapshot'
import { packCells, packFloats, unpackCells, unpackFloats } from '../src/net/pack'
import { dispatch, RoomSocket, type RoomEvents, type Wire } from '../src/net/room'
import { control, fromPlayer, LIMITS } from '../src/net/wire'

const pose: WalkerPose = {
  feet: { x: 12.5, y: 1.25, z: -3.5 }, yaw: 0.5, pitch: -0.25, eyes: 1.64, motion: { x: 1, y: 0, z: -0.5 }, grounded: true,
  stride: { count: 42, progress: 0.5, length: 0.78 }, pace: 'walk', held: null, drag: null, kick: null, shaking: null, thrown: false, soil: 0,
}
const thing: ThingState = {
  id: 7, position: { x: 3, y: 1.5, z: -2 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, velocity: { x: 0.5, y: -1, z: 0 }, spin: { x: 0, y: 2, z: 0 }, resting: false, fixed: false,
}
const there = (message: Message): Message | null => parse(encode(message))

describe('what players tell each other', () => {
  it('arrives as it was sent', () => {
    const busy: WalkerPose = {
      ...pose, grounded: false, pace: 'run', thrown: true, soil: 0.125,
      held: { id: 9, position: { x: 12.75, y: 2.5, z: -3.25 }, rotation: { x: 0, y: 1, z: 0, w: 0 } }, drag: { id: 11, anchor: { x: 0.5, y: 0, z: -1.5 } },
      kick: { stretch: 0.5, at: { x: 13, y: 1.5, z: -3.5 }, sweeps: true }, shaking: { point: { x: 13, y: 2.5, z: -4 }, push: 0.03125 },
    }
    const messages: readonly Message[] = [
      { type: 'pose', pose }, { type: 'pose', pose: busy },
      { type: 'things', things: [thing, { ...thing, id: 8, resting: true, fixed: true }] },
      { type: 'ground', count: 3, edits: { cells: Uint32Array.of(5, 70_000, 3_000_000), deltas: Float32Array.of(-0.125, 0.25, 0.5) } },
      { type: 'deed', count: 4, deed: { type: 'ice', x: 60, z: 2, radius: 0.5, force: 3 } },
      { type: 'deed', count: 5, deed: { type: 'shake', treeId: 17, strength: 0.5, x: 1, z: 0 } },
      { type: 'deed', count: 6, deed: { type: 'mark', footfall: { x: 60, z: 2, yaw: 1.5, side: 'left' }, print: { snow: 0.5, earth: 0.25, leaves: 0 } } },
      { type: 'told', event: { type: 'impact', surface: 'stone', position: { x: 1, y: 2, z: 3 }, strength: 4 } },
      { type: 'told', event: { type: 'splash', itemId: null, position: { x: 1, y: 2, z: 3 }, strength: 0.5, size: 0.25, velocity: { x: 0, y: -4, z: 0 } } },
      { type: 'told', event: { type: 'splash', itemId: 12, position: { x: 1, y: 2, z: 3 }, strength: 0.5, size: 0.25, velocity: { x: 1.5, y: -2, z: -0.5 } } },
      { type: 'told', event: { type: 'soil', action: 'heap', position: { x: 1, y: 2, z: 3 }, volume: 0.015 } },
      { type: 'told', event: { type: 'step', surface: 'water', pace: 'quiet', position: { x: 1, y: 2, z: 3 } } },
      { type: 'told', event: { type: 'leaves', position: { x: 1, y: 2, z: 3 } } },
      { type: 'op', op: { type: 'hold', id: 7 } }, { type: 'op', op: { type: 'unstow', id: 7, toHand: true } }, { type: 'op', op: { type: 'claim', id: 0 } },
      { type: 'climate', climate: { season: 'winter', weather: 'snow', intensity: 0.5, wind: 0.25, flow: 1 } },
      { type: 'ask', of: 2 }, { type: 'state', part: 0, of: 3, text: 'abc' }, { type: 'name', name: 'Zo\u00eb B.' }, { type: 'name', name: '\u738b\u4f1f' },
    ]
    for (const message of messages) expect(there(message), message.type).toEqual(message)
  })

  it('is as short as 15 messages a second need', () => {
    expect(encode({ type: 'pose', pose }).length).toBeLessThan(140)
    expect(encode({ type: 'things', things: Array.from({ length: 80 }, () => thing) }).length).toBeLessThan(LIMITS.frame / 4)
  })

  it('keeps what falls out of the world inside what the others take for a place', () => {
    const lost = there({ type: 'things', things: [{ ...thing, position: { x: 99_999, y: -8000, z: 500 }, velocity: { x: 0, y: -5000, z: 0 } }] })
    expect(lost).not.toBeNull()
    const [state] = (lost as Extract<Message, { type: 'things' }>).things
    expect(state!.position.y).toBeGreaterThan(-500)
    expect(Math.abs(state!.velocity.y)).toBeLessThanOrEqual(300)
  })

  it('turns of more than a whole circle arrive as the same direction', () => {
    const turned = there({ type: 'pose', pose: { ...pose, yaw: 0.5 + 40 * Math.PI } }) as Extract<Message, { type: 'pose' }>
    expect(turned.pose.yaw).toBeCloseTo(0.5, 4)
  })

  it('anything else is no message: other players are not trusted', () => {
    const nonsense = [
      '', 'x', '{}', 'null', '[]', '["?"]', '["p"]', '["p",1,2]', '{"type":"pose"}', '["o","steal",7,0]', '["o","hold",-1,0]', '["o","hold",1.5,0]', '["o","hold","7",0]',
      '["a",9.5]', '["a",-1]', '["a",null]', '["s",0,0,"x"]', '["s",5,401,"x"]', '["s",0,1,7]', '["w","monsoon","clear",0.5,0.5,1]', '["w","winter","snow",99,0.5,1]',
      '["g",1,"!!!","AAAA"]', '["g",1,"AAAAAA==","AAAA"]', '["g",-1,"AAAAAA==","AAAAAA=="]', '["d",1,"ice",1e99,0,1,1]', '["d",1,"shake",3,2,0,0]', '["e","impact",9,0,0,0,1]',
      '["i",[7,0,1,2,3]]', '["i",7]', '["i",[7,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]]', '["e","step",0,0,null,0,0]',
    ]
    for (const text of nonsense) expect(parse(text), text).toBeNull()
    // A name is shown on the screens of the others: it is believed only exactly as a player could have chosen it.
    const names = ['["n"]', '["n",7]', '["n",""]', '["n"," Anna"]', '["n","Anna  B"]', '["n","<b>Anna</b>"]', '["n","Anna\\u202eB"]', '["n","Anna\\u034f"]', '["n","\\u3164"]', `["n","${'a'.repeat(21)}"]`, '["n",["Anna"]]']
    for (const text of names) expect(parse(text), text).toBeNull()
    expect(parse('["n","Anna"]')).toEqual({ type: 'name', name: 'Anna' })
    // A splash of a thing without a size: the depth of the water is counted in sizes of the thing.
    const splash = { type: 'splash', itemId: 3, position: { x: 1, y: 2, z: 3 }, strength: 0.5, velocity: { x: 0, y: -4, z: 0 } } as const
    expect(there({ type: 'told', event: { ...splash, size: 0.05 } })).not.toBeNull()
    expect(there({ type: 'told', event: { ...splash, size: 0 } })).toBeNull()
    // Nothing goes into the water at the speed of a bullet: its drops would fly as far.
    const fast = there({ type: 'told', event: { ...splash, size: 0.05, velocity: { x: 250, y: -90, z: 3 } } }) as Extract<Message, { type: 'told' }>
    expect(fast.event).toMatchObject({ velocity: { x: 40, y: -40, z: 3 } })
    expect(parse('["e","splash",3,1,2,3,0.5,0.05,0,-4,0]')).not.toBeNull()
    expect(parse('["e","splash",3,1,2,3,0.5,0.05,250,-4,0]')).toBeNull()
    const bad = (change: (values: unknown[]) => void): string => {
      const values = JSON.parse(encode({ type: 'pose', pose })) as unknown[]
      change(values)
      return JSON.stringify(values)
    }
    expect(parse(bad((values) => { values[1] = 1e9 }))).toBeNull()
    expect(parse(bad((values) => { values[1] = 'NaN' }))).toBeNull()
    expect(parse(bad((values) => { values[17] = [1, 2] }))).toBeNull()
    expect(parse(bad((values) => { values[17] = 'rock' }))).toBeNull()
    expect(parse(JSON.stringify(['i', ...Array.from({ length: MOST.things + 1 }, () => JSON.parse(encode({ type: 'things', things: [thing] }))[1])]))).toBeNull()
    expect(parse(encode({ type: 'ground', count: 1, edits: { cells: new Uint32Array(MOST.cells + 1), deltas: new Float32Array(MOST.cells + 1) } }))).toBeNull()
  })

  it('travels together in one frame, as long as it fits', () => {
    const messages: readonly Message[] = [{ type: 'pose', pose }, { type: 'things', things: [thing] }, { type: 'deed', count: 1, deed: { type: 'ice', x: 60, z: 2, radius: 0.5, force: 3 } }]
    const frames = together(messages.map(encode))
    expect(frames).toHaveLength(1)
    expect(parseAll(frames[0]!)).toEqual(messages)
    expect(parseAll(encode(messages[0]!))).toEqual([messages[0]])
    expect(together([])).toEqual([])
    // The ground of a busy moment needs more than one frame, and none is longer than the relay takes.
    const ground = encode({ type: 'ground', count: 1, edits: { cells: new Uint32Array(MOST.cells), deltas: new Float32Array(MOST.cells) } })
    const many = together([ground, ground, ground, encode(messages[0]!)])
    expect(many.length).toBeGreaterThan(1)
    expect(many.every((frame) => frame.length <= FRAME_ROOM + 2 && frame.length < LIMITS.frame)).toBe(true)
    expect(many.flatMap((frame) => parseAll(frame)!)).toHaveLength(4)
    expect(together(Array.from({ length: MOST.together + 1 }, () => encode({ type: 'ask', of: 1 })))).toHaveLength(2)
  })

  it('a frame with one wrong message in it is not believed at all', () => {
    expect(parseAll(`[${encode({ type: 'pose', pose })},["o","steal",7,0]]`)).toBeNull()
    expect(parseAll('[[]]')).toBeNull()
    expect(parseAll('nonsense')).toBeNull()
    expect(parseAll(`[${Array.from({ length: MOST.together + 1 }, () => encode({ type: 'ask', of: 1 })).join(',')}]`)).toBeNull()
  })

  it('rows of numbers travel as text and come back the same', () => {
    const [cells, deltas] = [Uint32Array.of(0, 1, 4_000_000_000), Float32Array.of(-0.5, 0, 1e-6)]
    expect(unpackCells(packCells(cells))).toEqual(cells)
    expect(unpackFloats(packFloats(deltas))).toEqual(deltas)
    expect(unpackFloats(packFloats(new Float32Array(100_000)))!.length).toBe(100_000)
    expect(unpackFloats('AAA=')).toBeNull()
    expect(unpackCells('not base64 at all!')).toBeNull()
    expect(unpackCells(7)).toBeNull()
  })
})

describe('the book of who has which thing', () => {
  const after = (ops: readonly (readonly [number, ThingOp])[], from: Ledger = new Map()): Ledger => ops.reduce((ledger, [by, op]) => applyOp(ledger, by, op).ledger, from)

  it('whoever takes a thing has it and looks after it', () => {
    const ledger = after([[1, { type: 'hold', id: 7 }]])
    expect(ledger.get(7)).toEqual({ owner: 1, holder: 1, packedBy: null })
    expect(after([[1, { type: 'free', id: 7 }]], ledger).get(7)).toEqual({ owner: 1, holder: null, packedBy: null })
  })

  it('the second one to reach for a thing comes too late, also for the backpack', () => {
    const ledger = after([[1, { type: 'hold', id: 7 }]])
    for (const op of [{ type: 'hold', id: 7 }, { type: 'stow', id: 7 }, { type: 'claim', id: 7 }, { type: 'free', id: 7 }, { type: 'unstow', id: 7, toHand: true }] as const) {
      const result = applyOp(ledger, 2, op)
      expect(result.accepted, op.type).toBe(false)
      expect(result.ledger).toBe(ledger)
    }
  })

  it('what is in a backpack is nobody else\'s to take, and comes out into the hand or the world', () => {
    const packed = after([[1, { type: 'hold', id: 7 }], [1, { type: 'stow', id: 7 }]])
    expect(packed.get(7)).toEqual({ owner: 1, holder: null, packedBy: 1 })
    expect(applyOp(packed, 2, { type: 'hold', id: 7 }).accepted).toBe(false)
    expect(applyOp(packed, 2, { type: 'unstow', id: 7, toHand: false }).accepted).toBe(false)
    expect(after([[1, { type: 'unstow', id: 7, toHand: true }]], packed).get(7)).toEqual({ owner: 1, holder: 1, packedBy: null })
    expect(after([[1, { type: 'unstow', id: 7, toHand: false }]], packed).get(7)).toEqual({ owner: 1, holder: null, packedBy: null })
  })

  it('a thing that lies around is looked after by whoever saw it move last', () => {
    const ledger = after([[1, { type: 'claim', id: 7 }], [2, { type: 'claim', id: 7 }]])
    expect(ledger.get(7)).toEqual({ owner: 2, holder: null, packedBy: null })
  })

  it('a player who leaves has nothing any more, and what they had is named', () => {
    const ledger = after([[1, { type: 'hold', id: 7 }], [1, { type: 'stow', id: 8 }], [1, { type: 'claim', id: 9 }], [2, { type: 'hold', id: 10 }]])
    const { ledger: left, freed, unpacked } = withoutPlayer(ledger, 1)
    expect(freed).toEqual([7])
    expect(unpacked).toEqual([8])
    for (const id of [7, 8, 9]) expect(left.get(id)).toEqual(UNTOUCHED)
    expect(left.get(10)).toEqual({ owner: 2, holder: 2, packedBy: null })
  })

  it('a player can get another number', () => {
    const ledger = after([[0, { type: 'hold', id: 7 }], [0, { type: 'stow', id: 8 }]])
    expect(renumbered(ledger, 0, 0)).toBe(ledger)
    const moved = renumbered(ledger, 0, 3)
    expect(moved.get(7)).toEqual({ owner: 3, holder: 3, packedBy: null })
    expect(moved.get(8)).toEqual({ owner: 3, holder: null, packedBy: 3 })
  })
})

describe('what a late player is told about the forest', () => {
  const snapshot: Snapshot = {
    climate: { season: 'autumn', weather: 'rain', intensity: 0.5, wind: 0.25, flow: 1.5 }, seen: new Map([[0, 12], [2, 3]]),
    ledger: new Map([[7, { owner: 0, holder: null, packedBy: null }], [8, { owner: 2, holder: 2, packedBy: null }], [9, { owner: null, holder: null, packedBy: null }], [10, { owner: 0, holder: null, packedBy: 0 }]]),
    things: [thing, { ...thing, id: 8, resting: true }], ground: { cells: Uint32Array.of(1, 2, 3), deltas: Float32Array.of(0.5, -0.25, 0.125) }, birdsUp: 12.5, spot: { x: 60, z: -2 },
  }

  it('arrives whole, in pieces that fit into frames', () => {
    const text = writeSnapshot(snapshot)
    expect(readSnapshot(text)).toEqual(snapshot)
    expect(readSnapshot(writeSnapshot({ ...snapshot, birdsUp: null }))!.birdsUp).toBeNull()
    const big = writeSnapshot({ ...snapshot, ground: { cells: new Uint32Array(60_000), deltas: new Float32Array(60_000) } })
    const parts = inParts(big)
    expect(parts.length).toBeGreaterThan(5)
    expect(parts.every((part) => part.length <= PART)).toBe(true)
    expect(parts.join('')).toBe(big)
    expect(parts.every((part, n) => encode({ type: 'state', part: n, of: parts.length, text: part }).length < LIMITS.frame)).toBe(true)
    expect(inParts('')).toEqual([''])
  })

  it('is not believed if any of it makes no sense', () => {
    const broken = (change: (values: unknown[]) => void): string => {
      const values = JSON.parse(writeSnapshot(snapshot)) as unknown[]
      change(values)
      return JSON.stringify(values)
    }
    expect(readSnapshot('')).toBeNull()
    expect(readSnapshot('{}')).toBeNull()
    expect(readSnapshot(writeSnapshot(snapshot).slice(0, -20))).toBeNull()
    expect(readSnapshot(broken((values) => { values[0] = ['monsoon', 'rain', 0.5, 0.25, 1.5] }))).toBeNull()
    expect(readSnapshot(broken((values) => { values[1] = [0, 12, 9, 1] }))).toBeNull()
    expect(readSnapshot(broken((values) => { values[2] = [7, 0, -1] }))).toBeNull()
    expect(readSnapshot(broken((values) => { values[2] = [7, 4, -1, -1] }))).toBeNull()
    expect(readSnapshot(broken((values) => { values[3] = [[7, 0, 'x']] }))).toBeNull()
    expect(readSnapshot(broken((values) => { values[3] = 'things' }))).toBeNull()
    expect(readSnapshot(broken((values) => { values[4] = packCells(Uint32Array.of(1)) }))).toBeNull()
    expect(readSnapshot(broken((values) => { values[7] = 1e9 }))).toBeNull()
    expect(readSnapshot(broken((values) => { values[8] = null }))).toBeNull()
  })
})

describe('the way to a room', () => {
  const fakeWire = () => {
    const sent: string[] = []
    const wire: Wire & { closed: boolean; refuse: boolean } = {
      closed: false, refuse: false, onopen: null, onmessage: null, onclose: null, onerror: null,
      send: (frame) => { if (wire.refuse) throw new Error('closed'); sent.push(frame) }, close: () => { wire.closed = true },
    }
    return { wire, sent }
  }
  const listen = () => {
    const heard: unknown[][] = []
    const note = (name: string) => (...args: unknown[]): void => { heard.push([name, ...args]) }
    const events: RoomEvents = { welcome: note('welcome'), refused: note('refused'), joined: note('joined'), left: note('left'), news: note('news'), message: note('message'), closed: note('closed') }
    return { heard, events }
  }

  it('says hello first, and passes on what the relay tells', () => {
    const { wire, sent } = fakeWire()
    const { heard, events } = listen()
    const socket = new RoomSocket(wire, { build: 'b', key: 'slow-moon-frog', create: false }, events)
    socket.toAll('too early')
    expect(sent).toEqual([])
    wire.onopen!()
    expect(JSON.parse(sent[0]!.slice(1))).toEqual({ type: 'hello', protocol: 1, build: 'b', key: 'slow-moon-frog', create: false })
    wire.onmessage!({ data: control({ type: 'welcome', you: 1, players: [0], host: 0, locked: true, key: null }) })
    wire.onmessage!({ data: control({ type: 'joined', player: 2 }) })
    wire.onmessage!({ data: control({ type: 'left', player: 0, host: 1, locked: true, key: 'slow-moon-frog' }) })
    wire.onmessage!({ data: control({ type: 'room', host: 1, locked: false, key: null }) })
    wire.onmessage!({ data: fromPlayer(2, 'hello') })
    wire.onmessage!({ data: new ArrayBuffer(4) })
    wire.onmessage!({ data: 'c{"type":"welcome","you":9}' })
    wire.onmessage!({ data: 'm9x' })
    expect(heard).toEqual([
      ['welcome', 1, [0], { host: 0, locked: true, key: null }], ['joined', 2], ['left', 0, { host: 1, locked: true, key: 'slow-moon-frog' }],
      ['news', { host: 1, locked: false, key: null }], ['message', 2, 'hello'],
    ])
    socket.toAll('a')
    socket.toOthers('b')
    socket.toOne(2, 'c')
    socket.lock(true)
    expect(sent.slice(1)).toEqual(['aa', 'ob', 't2c', 'c{"type":"lock","on":true}'])
  })

  it('tells once when the way is gone, and never after leaving', () => {
    const { wire } = fakeWire()
    const { heard, events } = listen()
    const socket = new RoomSocket(wire, { build: 'b', key: null, create: true }, events)
    wire.onopen!()
    wire.refuse = true
    socket.toAll('x')
    wire.onclose!()
    wire.onerror!()
    expect(heard).toEqual([['closed']])

    const second = fakeWire()
    const quiet = listen()
    const left = new RoomSocket(second.wire, { build: 'b', key: null, create: true }, quiet.events)
    second.wire.onopen!()
    left.close()
    second.wire.onclose!()
    second.wire.onmessage!({ data: control({ type: 'joined', player: 2 }) })
    expect(second.wire.closed).toBe(true)
    expect(quiet.heard).toEqual([])
  })

  it('knocks before anybody listens, says who is there, and tells the listener all that happened since', async () => {
    const { wire, sent } = fakeWire()
    const socket = new RoomSocket(wire, { build: 'b', key: null, create: false })
    wire.onopen!()
    expect(sent).toHaveLength(1)
    const news = { host: 0, locked: false, key: null }
    wire.onmessage!({ data: control({ type: 'welcome', you: 2, players: [0, 1], ...news }) })
    wire.onmessage!({ data: control({ type: 'left', player: 1, ...news }) })
    wire.onmessage!({ data: fromPlayer(0, 'hello') })
    expect(await socket.others).toBe(2)
    const { heard, events } = listen()
    socket.listen(events)
    expect(heard).toEqual([['welcome', 2, [0, 1], news], ['left', 1, news], ['message', 0, 'hello']])
    wire.onmessage!({ data: control({ type: 'joined', player: 3 }) })
    expect(heard.at(-1)).toEqual(['joined', 3])
  })

  it('a room that does not let the player in has nobody for them, and whoever listens hears why', async () => {
    const { wire } = fakeWire()
    const socket = new RoomSocket(wire, { build: 'b', key: null, create: false })
    wire.onopen!()
    wire.onmessage!({ data: control({ type: 'refused', why: 'full' }) })
    wire.onclose!()
    expect(await socket.others).toBeNull()
    const { heard, events } = listen()
    socket.listen(events)
    expect(heard).toEqual([['refused', 'full'], ['closed']])
  })

  it('a way that was given up is closed for whoever listens later, and nobody says hello on it', async () => {
    const { wire, sent } = fakeWire()
    const socket = new RoomSocket(wire, { build: 'b', key: null, create: false })
    socket.giveUp()
    expect(wire.closed).toBe(true)
    expect(await socket.others).toBeNull()
    wire.onopen!()
    wire.onmessage!({ data: control({ type: 'welcome', you: 0, players: [], host: 0, locked: false, key: null }) })
    expect(sent).toEqual([])
    const { heard, events } = listen()
    socket.listen(events)
    expect(heard).toEqual([['closed']])
  })

  it('whoever leaves while hearing what happened hears no more of it', () => {
    const { wire } = fakeWire()
    const socket = new RoomSocket(wire, { build: 'b', key: null, create: false })
    wire.onopen!()
    wire.onmessage!({ data: control({ type: 'refused', why: 'password' }) })
    wire.onmessage!({ data: control({ type: 'joined', player: 3 }) })
    wire.onclose!()
    const { heard, events } = listen()
    socket.listen({ ...events, refused: (why) => { events.refused(why); socket.close() } })
    expect(heard).toEqual([['refused', 'password']])
  })

  it('a room that says more than can be kept before anybody listens is given up', async () => {
    const { wire } = fakeWire()
    const socket = new RoomSocket(wire, { build: 'b', key: null, create: false })
    wire.onopen!()
    wire.onmessage!({ data: control({ type: 'welcome', you: 1, players: [0], host: 0, locked: false, key: null }) })
    for (let n = 0; n < 5000 && !wire.closed; n++) wire.onmessage!({ data: fromPlayer(0, 'again') })
    expect(wire.closed).toBe(true)
    expect(await socket.others).toBe(1)
    const { heard, events } = listen()
    socket.listen(events)
    expect(heard.length).toBeLessThan(5000)
    expect(heard.at(-1)).toEqual(['closed'])
  })

  it('a refusal is passed on', () => {
    const { heard, events } = listen()
    dispatch(control({ type: 'refused', why: 'full' }), events)
    dispatch('nonsense', events)
    expect(heard).toEqual([['refused', 'full']])
  })
})
