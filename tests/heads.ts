import { readFileSync } from 'node:fs'
import { readHeads, type Heads } from '../src/render/head/headData'
import { createSkins, type Skins } from '../src/render/head/skinGeometry'

/** The heads as every browser gets them. */
export const headsFile = (): ArrayBuffer => {
  const file = readFileSync(new URL('../public/heads.bin', import.meta.url))
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
}
export const testHeads = (): Promise<Heads> => readHeads(headsFile())
export const testSkins = async (): Promise<Skins> => createSkins(await testHeads())
