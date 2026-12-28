/** Hands out each item once, whoever asks. It ends for all lanes as soon as one of them leaves its loop with an error. */
function* handOut<T>(items: readonly T[]): Generator<readonly [index: number, item: T]> {
  yield* items.entries()
}

/** Does `work` for all items, begun in their order, but only for so many at a time as there are `lanes`. */
export const inLanes = async <T>(items: readonly T[], lanes: number, work: (item: T, index: number) => Promise<void>): Promise<void> => {
  const waiting = handOut(items)
  const lane = async (): Promise<void> => {
    for (const [index, item] of waiting) await work(item, index)
  }
  await Promise.all(Array.from({ length: lanes }, lane))
}
