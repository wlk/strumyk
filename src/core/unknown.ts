/** Something from outside that has names in it, whose values nobody has looked at yet. */
export type Raw = Readonly<Record<string, unknown>>
export const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)
