import { length, sub, type Vec3 } from '../core/math'
import { lumpKey, type Lump } from '../world/daub'
import type { Item, PhysicsWorld } from './physicsWorld'
import { unsupported, type Built } from './support'
import { mudName, thingName, touchedByMud, touchedByThing, type GroundHeight, type LumpAt, type Touch } from './touching'

/** So much is looked up in one step: a lump of mud counts once, wood with its many limbs `wood` times. */
const PROBES = { most: 12, wood: 4 } as const
/** Something new or gone is felt by mud and by wood with its middle this far from it, metres. */
const FELT = { mud: 1, thing: 3.2 } as const

/** What something leans on has moved away when it is this far from where it was, metres. */
const MOVED = 0.02

/** `leansOn`: loose things that only lie there, and where they lay when they were found. */
type Known = Built & { readonly contacts: readonly Touch[]; readonly leansOn: ReadonlyMap<number, Vec3> }
const ON_NOTHING: ReadonlyMap<number, Vec3> = new Map()

const outside = (at: number, low: number, high: number): number => Math.max(low - at, 0, at - high)

/**
 * What touches what among all that was built. To find out takes a while, so it is done a little in every step, and remembered until
 * something beside it changes.
 */
export class Holds {
  private readonly known = new Map<string, Known>()
  private left = 0

  constructor(
    private readonly world: PhysicsWorld, private readonly groundAt: GroundHeight, private readonly lumpAt: LumpAt,
    /** Whether wood was pushed upright into the soil. */
    private readonly isPlanted: (item: Item) => boolean,
  ) {}

  /** A new step has begun: there is time again to look something up. */
  refill(): void { this.left = PROBES.most }

  /** What this mud touches, or null if there is no time left for that. */
  touchesOfMud(lump: Lump): readonly Touch[] | null { return this.mud(lump)?.contacts ?? null }

  /** Something came or changed between two corners of a box: what is close to it has to be looked up again. */
  forgetAround(low: Vec3, high = low): void {
    for (const [name, { type, middle: { x, y, z } }] of this.known) {
      if (Math.hypot(outside(x, low.x, high.x), outside(y, low.y, high.y), outside(z, low.z, high.z)) < FELT[type]) this.known.delete(name)
    }
  }

  /** Something is gone, and whatever touched it has to be looked up again. */
  forget(gone: string): void {
    this.known.delete(gone)
    for (const [name, { contacts }] of this.known) if (contacts.some(({ by }) => by === gone)) this.known.delete(name)
  }

  /** Look up what is not known yet. Returns whether that is all of it now. Only what is known can be missed when it goes. */
  learn(things: readonly Item[], lumps: readonly Lump[]): boolean {
    return things.every((item) => this.thing(item)) && lumps.every((lump) => this.mud(lump))
  }

  /** Places along the stream where wood leaned on something loose that does not lie there any more. It has to be looked up again. */
  slipped(): readonly number[] {
    const gone = [...this.known.values()].filter(({ leansOn }) => [...leansOn].some(([id, was]) => !this.liesThere(id, was)))
    for (const { name } of gone) this.known.delete(name)
    return gone.map(({ middle }) => middle.x)
  }

  /** The names of what has lost its hold, or null as long as not everything is known. What reaches out of the group holds as it did. */
  falling(things: readonly Item[], lumps: readonly Lump[]): ReadonlySet<string> | null {
    const built = [...things.map((item) => this.thing(item)), ...lumps.map((lump) => this.mud(lump))].filter((one) => one !== null)
    if (built.length < things.length + lumps.length) return null
    const names = new Set(built.map(({ name }) => name))
    return unsupported(built.map((one) => ({ ...one, contacts: one.contacts.map((contact) => (contact.by === null || names.has(contact.by) ? contact : { ...contact, by: null })) })))
  }

  private thing(item: Item): Known | null {
    const name = thingName(item.id)
    return this.known.get(name) ?? this.lookUp(PROBES.wood, () => {
      const contacts = touchedByThing(this.world, item, this.groundAt, this.lumpAt)
      return {
        type: 'thing', name, middle: item.body.worldCom(), contacts, leansOn: this.looseIn(contacts),
        isLight: item.kind !== 'branch' && item.kind !== 'log', isPlanted: this.isPlanted(item),
      }
    })
  }

  private mud(lump: Lump): Known | null {
    const name = mudName(lumpKey(lump))
    // Mud makes fast what it holds on to. Whatever else touches it came later and lies on it: the two would keep each other in the air.
    const contacts = (): readonly Touch[] => touchedByMud(this.world, lump, this.groundAt, this.lumpAt).filter(({ loose }) => loose === null)
    return this.known.get(name) ?? this.lookUp(1, () => ({ type: 'mud', name, middle: lump.at, contacts: contacts(), leansOn: ON_NOTHING }))
  }

  private looseIn(contacts: readonly Touch[]): ReadonlyMap<number, Vec3> {
    const { items } = this.world
    return new Map(contacts.flatMap(({ loose: id }) => (id === null || !items.has(id) ? [] : [[id, items.get(id)!.body.translation()] as const])))
  }

  private liesThere(id: number, was: Vec3): boolean {
    const item = this.world.items.get(id)
    return item !== undefined && item.body.isEnabled() && !item.body.isKinematic() && length(sub(item.body.translation(), was)) < MOVED
  }

  private lookUp(costs: number, look: () => Known): Known | null {
    if (this.left <= 0) return null
    this.left -= costs
    const found = look()
    this.known.set(found.name, found)
    return found
  }
}
