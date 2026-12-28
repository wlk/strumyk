export type PartType<Owner, T extends object = object> = new (owner: Owner) => T

/** Parts that find each other by their class. There is one of each kind, made when somebody asks for it first. */
export class Parts<Owner> {
  private readonly made = new Map<PartType<Owner>, object>()
  private readonly making = new Set<PartType<Owner>>()

  constructor(private readonly owner: Owner) {}

  /** In a constructor, ask only for what this part cannot be made without: two that need each other there can never begin. */
  get<T extends object>(type: PartType<Owner, T>): T {
    const known = this.made.get(type)
    if (known) return known as T
    if (this.making.has(type)) throw new Error(`${type.name} cannot be made: it needs something that needs it as well`)
    this.making.add(type)
    const part = new type(this.owner)
    this.making.delete(type)
    this.made.set(type, part)
    return part
  }
}
