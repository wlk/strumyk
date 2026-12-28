import { describe, expect, it } from 'vitest'
import type { WalkerPose } from '../src/game/walkerPose'
import { applyOp, renumbered, UNTOUCHED, withoutPlayer, type Ledger, type ThingOp } from '../src/game/shared/ledger'
import { encode, FRAME_ROOM, MOST, parse, parseAll, together, type Message, type ThingState } from '../src/game/shared/messages'
import { inParts, PART, readSnapshot, writeSnapshot, type Snapshot } from '../src/game/shared/snapshot'
import { packCells, packFloats, unpackCells, unpackFloats } from '../src/net/pack'
import { dispatch, RoomSocket, type RoomEvents, type Wire } from '../src/net/room'
import { control, fromPlayer, LIMITS } from '../src/net/wire'
import type { FingerBends } from '../src/player/handPose'

const pose: WalkerPose = {
  feet: { x: 12.5, y: 1.25, z: -3.5 }, yaw: 0.5, pitch: -0.25, eyes: { x: 0, y: 1.64, z: 0 }, motion: { x: 1, y: 0, z: -0.5 }, grounded: true,
  stride: { count: 42, progress: 0.5, length: 0.78, backwards: false }, pace: 'walk', body: { crouch: 0, twist: 0, drawn: 0, stoop: 0, load: 0, onBlade: 0 }, lunge: null, climb: null, kick: null,
  hands: { left: null, right: null }, held: [], soil: 0, dirt: { boots: 0.35, trousers: 0.35, soaked: 0 }, seat: null,
}
const fingers: FingerBends = [[0.25, 0.5, 0.75], [0, 1, 1.25], [-0.5, 1, 1.25], [0, 1.5, 1], [0, 1, 2]]
/** Everything at once, more than anybody can do. */
const busy: WalkerPose = {
  ...pose, grounded: false, stride: { ...pose.stride, backwards: true }, pace: 'run', soil: 0.125, eyes: { x: 0.25, y: 0.875, z: -0.5 }, body: { crouch: 0.5, twist: -0.25, drawn: 0.75, stoop: 1, load: 12.5, onBlade: 0.625 },
  lunge: { side: 'right', by: { x: 0.25, y: 0, z: -0.5 }, both: { x: 0, y: 0, z: -0.125 } },
  climb: { from: { x: 12.5, y: 1.25, z: -3.5 }, to: { x: 13, y: 2, z: -3.5 }, yaw: -1.5, time: 0.25, wood: { a: { x: 13, y: 1.75, z: -6 }, b: { x: 13, y: 1.75, z: 1 }, radius: 0.25 } },
  kick: { side: 'left', onto: { x: 12, y: 1.25, z: -3.5 }, walking: true, time: 0.25, at: { x: 13, y: 1.5, z: -3.5 }, over: 0.25, from: 'along', goesOn: 0.5, share: 1 },
  hands: {
    left: { on: 9, what: 4, grip: { position: { x: 0.125, y: 0, z: -0.125 }, rotation: { x: 0, y: 1, z: 0, w: 0 }, fingers, elbow: { x: 0, y: -1, z: 0 } }, reach: null },
    right: { on: null, what: 5, grip: { position: { x: 13, y: 2.5, z: -4 }, rotation: { x: 1, y: 0, z: 0, w: 0 }, fingers }, reach: { hand: 0.5, body: 0.25 } },
  },
  dirt: { boots: 1, trousers: 0.64, soaked: 0.41 },
  held: [{ id: 9, position: { x: 12.75, y: 2.5, z: -3.25 }, rotation: { x: 0, y: 1, z: 0, w: 0 } }, { id: 10, position: { x: 12, y: 2, z: -3 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }],
  seat: { yaw: -1.25, share: 0.5, hangs: true },
}
const thing: ThingState = {
  id: 7, position: { x: 3, y: 1.5, z: -2 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, velocity: { x: 0.5, y: -1, z: 0 }, spin: { x: 0, y: 2, z: 0 }, resting: false, fixed: false,
}
const there = (message: Message): Message | null => parse(encode(message))

describe('what players tell each other', () => {
  it('arrives as it was sent', () => {
    const messages: readonly Message[] = [
      { type: 'pose', pose, ago: 0 }, { type: 'pose', pose: busy, ago: 1 },
      { type: 'things', things: [thing, { ...thing, id: 8, resting: true, fixed: true }] },
      { type: 'ground', count: 3, edits: { cells: Uint32Array.of(5, 70_000, 3_000_000), deltas: Float32Array.of(-0.125, 0.25, 0.5) } },
      { type: 'deed', count: 4, deed: { type: 'ice', x: 60, z: 2, radius: 0.5, force: 3, load: 'weight' } },
      { type: 'deed', count: 5, deed: { type: 'shake', treeId: 17, strength: 0.5, x: 1, z: 0 } },
      { type: 'deed', count: 6, deed: { type: 'mark', footfall: { x: 60, z: 2, yaw: 1.5, side: 'left', on: null }, print: { snow: 0.5, earth: 0.25, leaves: 0, mud: 0.125 } } },
      { type: 'deed', count: 7, deed: { type: 'mark', footfall: { x: 60, z: 2, yaw: 1.5, side: 'right', on: 1.25 }, print: { snow: 0, earth: 0, leaves: 0, mud: 0.75 } } },
      { type: 'told', event: { type: 'impact', surface: 'stone', position: { x: 1, y: 2, z: 3 }, strength: 4 } },
      { type: 'told', event: { type: 'splash', itemId: null, position: { x: 1, y: 2, z: 3 }, strength: 0.5, size: 0.25, velocity: { x: 0, y: -4, z: 0 } } },
      { type: 'told', event: { type: 'splash', itemId: 12, position: { x: 1, y: 2, z: 3 }, strength: 0.5, size: 0.25, velocity: { x: 1.5, y: -2, z: -0.5 } } },
      { type: 'told', event: { type: 'soil', action: 'heap', position: { x: 1, y: 2, z: 3 }, volume: 0.015 } },
      { type: 'told', event: { type: 'step', surface: 'water', pace: 'quiet', position: { x: 1, y: 2, z: 3 } } },
      { type: 'told', event: { type: 'step', surface: 'mud', pace: 'walk', position: { x: 1, y: 2, z: 3 } } },
      { type: 'told', event: { type: 'leaves', position: { x: 1, y: 2, z: 3 } } },
      { type: 'told', event: { type: 'scrape', position: { x: 1, y: 2, z: 3 }, strength: 0.75 } },
      { type: 'op', op: { type: 'hold', id: 7 } }, { type: 'op', op: { type: 'unstow', id: 7, toHand: true } }, { type: 'op', op: { type: 'claim', id: 0 } },
      { type: 'climate', climate: { season: 'winter', weather: 'snow', intensity: 0.5, wind: 0.25, flow: 1, weatherChanges: true }, byItself: true, begins: false },
      { type: 'climate', climate: { season: 'spring', weather: 'rain', intensity: 1, wind: 0, flow: 2, weatherChanges: false }, byItself: false, begins: true },
      { type: 'ask', of: 2 }, { type: 'state', part: 0, of: 3, text: 'abc' }, { type: 'name', name: 'Zo\u00eb B.' }, { type: 'name', name: '\u738b\u4f1f' },
    ]
    for (const message of messages) expect(there(message), message.type).toEqual(message)
  })

  it('is as short as 15 messages a second need', () => {
    expect(encode({ type: 'pose', pose, ago: 0 }).length).toBeLessThan(140)
    expect(encode({ type: 'pose', pose: busy, ago: 1 }).length).toBeLessThan(1000)
    expect(encode({ type: 'things', things: Array.from({ length: 80 }, () => thing) }).length).toBeLessThan(LIMITS.frame / 4)
  })

  it('keeps what falls out of the world inside what the others take for a place', () => {
    const lost = there({ type: 'things', things: [{ ...thing, position: { x: 99_999, y: -8000, z: 500 }, velocity: { x: 0, y: -5000, z: 0 } }] })
    expect(lost).not.toBeNull()
    const [state] = (lost as Extract<Message, { type: 'things' }>).things
    expect(state!.position.y).toBeGreaterThan(-500)
    expect(Math.abs(state!.velocity.y)).toBeLessThanOrEqual(300)
  })

  it('no pose of a walker is taken for nonsense, however far they bend, climb or fall', () => {
    const wild: WalkerPose = {
      ...busy, feet: { x: -9999, y: -9999, z: 9999 }, pitch: 2, eyes: { x: 9, y: -9, z: -9 }, motion: { x: 0, y: -1e6, z: 0 }, stride: { count: 12_345_678, progress: 1.0000001, length: 99 }, soil: 9,
      body: { crouch: 1.5, twist: 9, drawn: -0.5, stoop: 2, load: 1e6, onBlade: 3 }, lunge: { side: 'left', by: { x: 99, y: 0, z: 0 }, both: { x: 0, y: 0, z: -99 } },
      kick: { ...busy.kick!, time: 99, over: -1, goesOn: 1.5, share: -0.1 }, climb: { ...busy.climb!, time: 99, wood: { ...busy.climb!.wood!, radius: 1e-9 } },
      hands: { left: { ...busy.hands.left!, grip: { ...busy.hands.left!.grip, position: { x: 99, y: 0, z: 0 }, elbow: { x: 0, y: 0, z: 0 } }, reach: { hand: 1.1, body: -0.1 } }, right: { ...busy.hands.right!, grip: { ...busy.hands.right!.grip, elbow: { x: 0.42, y: -1, z: 0.3 } } } },
      held: Array.from({ length: 40 }, () => busy.held[0]!),
    }
    const told = there({ type: 'pose', pose: wild, ago: 0 }) as Extract<Message, { type: 'pose' }>
    expect(told).not.toBeNull()
    expect(told.pose.hands.left!.grip.elbow).toBeUndefined()
    // A trunk that lies no higher than the feet is none to climb onto, and one without a length has no direction.
    const { from, to, wood } = busy.climb!
    for (const climb of [{ ...busy.climb!, to: { ...to, y: from.y } }, { ...busy.climb!, to: { ...to, x: from.x + 9 } }, { ...busy.climb!, wood: { ...wood!, b: wood!.a } }]) {
      expect((there({ type: 'pose', pose: { ...busy, climb }, ago: 0 }) as Extract<Message, { type: 'pose' }>).pose).toEqual({ ...busy, climb: null })
    }
    // Whoever is somewhere else all of a sudden does not kick there and stand here, and nobody is told to run faster than anybody could.
    for (const kick of [{ ...busy.kick!, at: { x: 40, y: 1.5, z: -3.5 } }, { ...busy.kick!, onto: { x: 12, y: 1.25, z: 9 } }]) {
      expect((there({ type: 'pose', pose: { ...busy, kick }, ago: 0 }) as Extract<Message, { type: 'pose' }>).pose).toEqual({ ...busy, kick: null })
    }
    const { motion } = (there({ type: 'pose', pose: { ...busy, motion: { x: 80, y: -20, z: -80 } }, ago: 0 }) as Extract<Message, { type: 'pose' }>).pose
    expect(Math.hypot(motion.x, motion.z)).toBeLessThan(15)
    expect(motion.y).toBe(-20)
  })

  it('a hand, a climb or a kick that makes no sense is no message', () => {
    const broken = (n: number, change: (row: unknown[]) => void): Message | null => {
      const values = JSON.parse(encode({ type: 'pose', pose: busy, ago: 1 })) as unknown[]
      change(values[n] as unknown[])
      return parse(JSON.stringify(values))
    }
    expect(broken(22, () => {})).not.toBeNull()
    // A finger bent backwards, a turn that is none, an elbow that points nowhere, a thing that has no number, and too many things.
    expect(broken(22, (hand) => { hand[12] = -2 })).toBeNull()
    expect(broken(22, (hand) => { hand.splice(5, 4, 0, 0, 0, 0) })).toBeNull()
    expect(broken(22, (hand) => { hand[24] = [0, 0.1, 0] })).toBeNull()
    expect(broken(22, (hand) => { hand[0] = 0.5 })).toBeNull()
    expect(broken(24, (held) => { held.push(...Array.from({ length: 12 }, () => held[0])) })).toBeNull()
    // Onto a trunk that lies below the feet, or that is nothing but a point.
    expect(broken(20, (climb) => { climb[4] = 1 })).toBeNull()
    expect(broken(20, (climb) => { climb[8] = [13, 1.75, -6, 13, 1.75, -6, 0.25] })).toBeNull()
    // A boot far away from the feet: the ground is looked at every few centimetres along its way.
    expect(broken(21, (kick) => { (kick[1] as number[])[0] = 112 })).toBeNull()
    expect(broken(21, (kick) => { kick[4] = 112 })).toBeNull()
  })

  it('a seat that nobody can sit on like that is no message', () => {
    const values = JSON.parse(encode({ type: 'pose', pose: busy, ago: 1 })) as unknown[]
    const place = values.findIndex((value) => JSON.stringify(value) === '[-1.25,0.5,1]')
    const told = (seat: unknown): Message | null => parse(JSON.stringify(values.with(place, seat)))
    expect(place).toBeGreaterThan(0)
    expect(told([-1.25, 0.5, 1])).not.toBeNull()
    for (const seat of [[9, 0.5, 1], [null, 0.5, 1], [0, 1.5, 1], [0, -0.5, 0], [0, 'deep', 0], [0, 0.5, 2], [0, 0.5], 1, 'log', {}]) expect(told(seat), JSON.stringify(seat)).toBeNull()
    // On the way there somebody may be a little beyond it, and the direction may have gone around many times.
    const sent = there({ type: 'pose', pose: { ...pose, seat: { yaw: 0.5 + 20 * Math.PI, share: 1.0004, hangs: false } }, ago: 0 }) as Extract<Message, { type: 'pose' }>
    expect(sent.pose.seat).toEqual({ yaw: 0.5, share: 1, hangs: false })
  })

  it('a way round that is neither forward nor backward is no message', () => {
    const values = (walker: WalkerPose): unknown[] => JSON.parse(encode({ type: 'pose', pose: walker, ago: 0 })) as unknown[]
    const [forward, backward] = [values(pose), values({ ...pose, stride: { ...pose.stride, backwards: true } })]
    const place = forward.findIndex((value, n) => value !== backward[n])
    expect(parse(JSON.stringify(backward))).not.toBeNull()
    expect(parse(JSON.stringify(backward.with(place, 2)))).toBeNull()
    expect(parse(JSON.stringify(backward.with(place, 'yes')))).toBeNull()
  })

  it('mud beyond measure is no message, neither on the boots nor below them', () => {
    const values = JSON.parse(encode({ type: 'pose', pose, ago: 0 })) as unknown[]
    // The last one is how long ago it was, before it come the boots, the trousers and the water in them.
    for (const wrong of [-1, 101, 0.5, null, '35']) for (const back of [2, 3, 4]) expect(parse(JSON.stringify(values.with(values.length - back, wrong)))).toBeNull()
    const print = JSON.parse(encode({ type: 'deed', count: 7, deed: { type: 'mark', footfall: { x: 60, z: 2, yaw: 1.5, side: 'right', on: 1.25 }, print: { snow: 0, earth: 0, leaves: 0, mud: 0.75 } } })) as unknown[]
    expect(parse(JSON.stringify(print))).not.toBeNull()
    const on = print.findIndex(Array.isArray)
    for (const wrong of [[1e6], [null], [], 7, 'high']) expect(parse(JSON.stringify(print.with(on, wrong)))).toBeNull()
    for (const wrong of [-0.1, 1.5, null]) expect(parse(JSON.stringify(print.with(-1, wrong)))).toBeNull()
  })

  it('turns of more than a whole circle arrive as the same direction', () => {
    const turned = there({ type: 'pose', pose: { ...pose, yaw: 0.5 + 40 * Math.PI }, ago: 0 }) as Extract<Message, { type: 'pose' }>
    expect(turned.pose.yaw).toBeCloseTo(0.5, 4)
  })

  it('anything else is no message: other players are not trusted', () => {
    const nonsense = [
      '', 'x', '{}', 'null', '[]', '["?"]', '["p"]', '["p",1,2]', '{"type":"pose"}', '["o","steal",7,0]', '["o","hold",-1,0]', '["o","hold",1.5,0]', '["o","hold","7",0]',
      '["a",9.5]', '["a",-1]', '["a",null]', '["s",0,0,"x"]', '["s",5,401,"x"]', '["s",0,1,7]', '["w","monsoon","clear",0.5,0.5,1]', '["w","winter","snow",99,0.5,1]',
      '["g",1,"!!!","AAAA"]', '["g",1,"AAAAAA==","AAAA"]', '["g",-1,"AAAAAA==","AAAAAA=="]', '["d",1,"ice",1e99,0,1,1,0]', '["d",1,"ice",60000,2000,500,3000,2]', '["d",1,"ice",60000,2000,500,3000]', '["d",1,"shake",3,2,0,0]', '["e","impact",9,0,0,0,1]',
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
      const values = JSON.parse(encode({ type: 'pose', pose, ago: 0 })) as unknown[]
      change(values)
      return JSON.stringify(values)
    }
    expect(parse(bad((values) => { values[1] = 1e9 }))).toBeNull()
    expect(parse(bad((values) => { values[1] = 'NaN' }))).toBeNull()
    expect(parse(bad((values) => { values[25] = 2 }))).toBeNull()
    expect(parse(bad((values) => { values[9] = 80 }))).toBeNull()
    for (let n = 18; n <= 24; n++) {
      expect(parse(bad((values) => { values[n] = [1, 2] })), `value ${n}`).toBeNull()
      expect(parse(bad((values) => { values[n] = 'rock' })), `value ${n}`).toBeNull()
    }
    expect(parse(JSON.stringify(['i', ...Array.from({ length: MOST.things + 1 }, () => JSON.parse(encode({ type: 'things', things: [thing] }))[1])]))).toBeNull()
    expect(parse(encode({ type: 'ground', count: 1, edits: { cells: new Uint32Array(MOST.cells + 1), deltas: new Float32Array(MOST.cells + 1) } }))).toBeNull()
  })

  it('travels together in one frame, as long as it fits', () => {
    const messages: readonly Message[] = [{ type: 'pose', pose, ago: 0 }, { type: 'things', things: [thing] }, { type: 'deed', count: 1, deed: { type: 'ice', x: 60, z: 2, radius: 0.5, force: 3, load: 'blow' } }]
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
    expect(parseAll(`[${encode({ type: 'pose', pose, ago: 0 })},["o","steal",7,0]]`)).toBeNull()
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
    climate: { season: 'autumn', weather: 'rain', intensity: 0.5, wind: 0.25, flow: 1.5, weatherChanges: false }, byItself: true, seen: new Map([[0, 12], [2, 3]]),
    ledger: new Map([[7, { owner: 0, holder: null, packedBy: null }], [8, { owner: 2, holder: 2, packedBy: null }], [9, { owner: null, holder: null, packedBy: null }], [10, { owner: 0, holder: null, packedBy: 0 }]]),
    things: [thing, { ...thing, id: 8, resting: true }], ground: { cells: Uint32Array.of(1, 2, 3), deltas: Float32Array.of(0.5, -0.25, 0.125) }, mud: [{ at: { x: 60, y: 1.25, z: -2 }, out: { x: 0, y: 0, z: 1 }, volume: 0.012 }],
    birdsUp: 12.5, rain: 0.125, spot: { x: 60, z: -2 },
  }

  it('arrives whole, in pieces that fit into frames', () => {
    const text = writeSnapshot(snapshot)
    expect(readSnapshot(text)).toEqual(snapshot)
    expect(readSnapshot(writeSnapshot({ ...snapshot, birdsUp: null }))!.birdsUp).toBeNull()
    expect(readSnapshot(writeSnapshot({ ...snapshot, byItself: false }))!.byItself).toBe(false)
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
    for (const rain of [undefined, null, -0.1, 5, 'much']) expect(readSnapshot(broken((values) => { values[9] = rain }))).toBeNull()
    for (const flag of [undefined, null, 2, true, 'yes']) expect(readSnapshot(broken((values) => { values[10] = flag }))).toBeNull()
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
    expect(JSON.parse(sent[0]!.slice(1))).toEqual({ type: 'hello', protocol: 2, build: 'b', key: 'slow-moon-frog', create: false })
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
