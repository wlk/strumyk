/** Rows of numbers as text, for messages that carry many of them: four bytes become about five letters. */
const CHUNK = 0x8000

const toText = (bytes: Uint8Array): string => {
  let binary = ''
  for (let at = 0; at < bytes.length; at += CHUNK) binary += String.fromCharCode(...bytes.subarray(at, at + CHUNK))
  return btoa(binary)
}

const fromText = (text: string): Uint8Array<ArrayBuffer> | null => {
  try {
    const binary = atob(text)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

export const packFloats = (values: Float32Array): string => toText(new Uint8Array(values.buffer, values.byteOffset, values.byteLength))
export const packCells = (values: Uint32Array): string => toText(new Uint8Array(values.buffer, values.byteOffset, values.byteLength))

/** Null for text that is not a whole number of values. */
export const unpackFloats = (text: unknown): Float32Array | null => {
  const bytes = typeof text === 'string' ? fromText(text) : null
  return bytes && bytes.length % 4 === 0 ? new Float32Array(bytes.buffer) : null
}

export const unpackCells = (text: unknown): Uint32Array | null => {
  const bytes = typeof text === 'string' ? fromText(text) : null
  return bytes && bytes.length % 4 === 0 ? new Uint32Array(bytes.buffer) : null
}
