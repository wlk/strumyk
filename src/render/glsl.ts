/** A number as shaders need it: with a point in it, or they take it for a whole number. Exactly as it is in the code, not rounded. */
export const float = (value: number): string => (Number.isInteger(value) ? `${value}.0` : String(value))
/** Two, three or four of them in one. */
export const vec = (...values: readonly number[]): string => `vec${values.length}(${values.map(float).join(', ')})`
