/** Puts a thing into the list of its cell. Only for tables that are filled once, while they are made. */
export const collect = <T>(cells: Map<number, T[]>, cell: number, thing: T): void => {
  const known = cells.get(cell)
  if (known) known.push(thing)
  else cells.set(cell, [thing])
}

/** What lies near a place along the stream: everything that is less than `cell` metres further up or down, and some of what is not. */
export const nearAlong = <T>(things: readonly T[], cell: number, xOf: (thing: T) => number): ((x: number) => readonly T[]) => {
  const cells = new Map<number, T[]>()
  for (const thing of things) {
    const own = Math.floor(xOf(thing) / cell)
    for (const near of [own - 1, own, own + 1]) collect(cells, near, thing)
  }
  return (x) => cells.get(Math.floor(x / cell)) ?? []
}
