import { execFile } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const run = promisify(execFile)
/** Stands in for npm: `check` bundles what lies in `code`, `deploy` only writes down how it was called. */
const NPM = `#!/usr/bin/env bash
set -euo pipefail
case "$2" in
  check) mkdir -p dist && cp ../code dist/index.js ;;
  deploy) echo "$*" >> ../deployed ;;
esac
`

/** Publishing the relay ends all rooms that are open: it must not happen without need. */
describe('publishing the relay', () => {
  let folder: string
  let relay: Server
  /** What the relay that runs already says about itself. Null: it answers with an error. */
  let says: string | null
  /** So many times it answers with an error first. */
  let hiccups: number

  const publish = () => run('bash', [join(folder, 'tools/publish_relay.sh')], {
    cwd: folder, env: { ...process.env, PATH: `${folder}/bin:${process.env.PATH}`, ROOMS_ADDRESS: `ws://127.0.0.1:${(relay.address() as AddressInfo).port}` },
  })
  const deployed = (): readonly string[] => (existsSync(join(folder, 'deployed')) ? readFileSync(join(folder, 'deployed'), 'utf8').trim().split('\n') : [])
  /** The relay runs what was published last. */
  const arrive = (): void => { says = `Strumyk: rooms for walking together.\nSource: ${/SOURCE:(\w+)/.exec(deployed().at(-1)!)![1]}\n` }

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'publish-relay-'))
    for (const name of ['tools', 'server', 'bin']) mkdirSync(join(folder, name))
    copyFileSync('tools/publish_relay.sh', join(folder, 'tools/publish_relay.sh'))
    writeFileSync(join(folder, 'bin/npm'), NPM)
    chmodSync(join(folder, 'bin/npm'), 0o755)
    writeFileSync(join(folder, 'server/wrangler.jsonc'), '{}')
    writeFileSync(join(folder, 'code'), 'first')
    await run('git', ['init', '--quiet', folder])
    says = 'Strumyk: rooms for walking together.\n'
    hiccups = 0
    relay = createServer((_, answer) => { answer.writeHead(says === null || hiccups-- > 0 ? 503 : 200).end(says ?? '') })
    await new Promise<void>((done) => { relay.listen(0, '127.0.0.1', done) })
  })
  afterEach(async () => {
    await new Promise((done) => { relay.close(done) })
    rmSync(folder, { recursive: true })
  })

  it('happens once for the same code', async () => {
    await publish()
    expect(deployed()).toHaveLength(1)
    arrive()
    await publish()
    expect(deployed()).toHaveLength(1)
  })

  it('happens again when the code or the configuration has changed', async () => {
    await publish()
    arrive()
    writeFileSync(join(folder, 'code'), 'second')
    await publish()
    expect(deployed()).toHaveLength(2)
    arrive()
    writeFileSync(join(folder, 'server/wrangler.jsonc'), '{ "vars": {} }')
    await publish()
    expect(deployed()).toHaveLength(3)
  })

  it('does not happen because of a short trouble on the way', async () => {
    await publish()
    arrive()
    hiccups = 1
    await publish()
    expect(deployed()).toHaveLength(1)
  })

  it('happens when nobody can say what runs there', async () => {
    says = null
    await publish()
    expect(deployed()).toHaveLength(1)
  })
})
