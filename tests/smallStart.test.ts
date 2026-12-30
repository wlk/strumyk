import { readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))
/** What a file brings in when it runs: types are gone by then, and what is loaded later does not count. */
const importsOf = (file: string): readonly string[] =>
  [...readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?'([^']+)'/gm)].map(([, name]) => name!)

/** All files that come along with one, and all packages. */
const comingWith = (first: string): { readonly files: readonly string[]; readonly packages: readonly string[] } => {
  const files = new Set([SRC + first])
  const packages = new Set<string>()
  // More of them are found while the set is gone through.
  for (const file of files) for (const name of importsOf(file)) {
    if (!name.startsWith('.')) packages.add(name)
    else if (!name.endsWith('.css')) files.add(`${resolve(dirname(file), name)}.ts`)
  }
  return { files: [...files].map((file) => file.slice(SRC.length)), packages: [...packages] }
}
const sizeOf = (files: readonly string[]): number => files.reduce((sum, file) => sum + statSync(SRC + file).size, 0)

describe('what has to be small', () => {
  it('the start of the page: it brings neither the game nor any package, or the loading screen would come late', () => {
    const { files, packages } = comingWith('opening.ts')
    expect(files).toContain('ui/loading.ts')
    expect(packages).toEqual([])
    expect(files.filter((file) => /^(game|audio|sim|physics|world)\//.test(file))).toEqual([])
    expect(sizeOf(files)).toBeLessThan(60_000)
  })

  it.each(['render/surfaceWorker.ts', 'render/tailorWorker.ts'])('%s: a worker has no page, and loads its files a second time', (worker) => {
    const { files, packages } = comingWith(worker)
    expect(files.length).toBeGreaterThan(2)
    expect(packages).toEqual([])
    expect(files.filter((file) => /^(ui|game|audio)\//.test(file))).toEqual([])
  })
})
