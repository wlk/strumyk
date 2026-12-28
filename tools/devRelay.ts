import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv, type Plugin } from 'vite'

const HOST = '127.0.0.1'
const SERVER = fileURLToPath(new URL('../server/', import.meta.url))
const WRANGLER = join(SERVER, 'node_modules/wrangler/bin/wrangler.js')
/** Milliseconds: a relay is there after about one second. It is asked this often whether it is, and each time has this long to answer. */
const PATIENCE = { start: 20_000, between: 100, answer: 1000 } as const
/** Ctrl+C, and a terminal that is closed. Vite leaves both to the system, which ends it without a word to anybody. */
const ENDS = ['SIGINT', 'SIGHUP'] as const
/** Characters of what the relay has written that are shown if it does not start. */
const LAST_WORDS = 2000

/** Ports that nobody uses. All are held until the last one is known, so no two are the same. */
const freePorts = async (count: number): Promise<readonly number[]> => {
  const held = await Promise.all(Array.from({ length: count }, () => new Promise<ReturnType<typeof createServer>>((done, fail) => {
    const server = createServer().once('error', fail).listen(0, HOST, () => done(server))
  })))
  const ports = held.map((server) => (server.address() as AddressInfo).port)
  await Promise.all(held.map((server) => new Promise((done) => server.close(done))))
  return ports
}

const answers = (address: string): Promise<boolean> => fetch(address, { signal: AbortSignal.timeout(PATIENCE.answer) }).then(({ ok }) => ok, () => false)

interface Relay { readonly stop: () => void }

/** Starts the relay as it runs at Cloudflare. Resolves once it answers. */
const startRelay = async (port: number, inspector: number, onEnded: () => void): Promise<Relay> => {
  if (!existsSync(WRANGLER)) throw new Error('It is not installed yet. Run this once: npm install --prefix server')
  // What it remembers of its rooms is worth nothing later, and two relays in one folder would get in each other's way.
  const memory = mkdtempSync(join(tmpdir(), 'strumyk-relay-'))
  const relay = spawn(process.execPath, [
    WRANGLER, 'dev', '--ip', HOST, '--port', String(port), '--inspector-port', String(inspector), '--var', 'ORIGINS:*', '--persist-to', memory,
  ], { cwd: SERVER, stdio: ['ignore', 'pipe', 'pipe'] })
  let words = ''
  let state: 'starting' | 'running' | 'over' = 'starting'
  for (const stream of [relay.stdout, relay.stderr]) stream.on('data', (chunk) => { words = `${words}${chunk}`.slice(-LAST_WORDS) })
  const forget = (): void => rmSync(memory, { recursive: true, force: true })
  const over = (): void => {
    if (state === 'running') onEnded()
    state = 'over'
    process.off('exit', stop)
    for (const signal of ENDS) process.off(signal, stopAndEnd)
    process.off('SIGTERM', stop)
    forget()
  }
  const stop = (): void => {
    state = 'over'
    relay.kill()
    // Here too: when Vite ends, nobody is left to hear that the relay has ended.
    forget()
  }
  /** The second time nobody listens to the signal any more, and it ends the process as it would have without this. */
  const stopAndEnd = (signal: NodeJS.Signals): void => {
    stop()
    process.off(signal, stopAndEnd)
    process.kill(process.pid, signal)
  }
  relay.once('error', over).once('exit', over)
  // Vite ends the process as soon as it is told to: nothing that takes time would still happen.
  process.once('exit', stop)
  for (const signal of ENDS) process.on(signal, stopAndEnd)
  // Vite closes by itself after this one, but hears it only once. npm passes it on, so it often comes twice, and the second would end
  // the process before anything is cleared away.
  process.on('SIGTERM', stop)
  const isOver = (): boolean => state === 'over'
  for (const until = Date.now() + PATIENCE.start; !isOver() && Date.now() < until;) {
    if (await answers(`http://${HOST}:${port}/`)) {
      state = 'running'
      return { stop }
    }
    await new Promise((done) => setTimeout(done, PATIENCE.between))
  }
  stop()
  throw new Error(`It did not start.\n${words}`)
}

/**
 * Rooms on the development server. Without a relay the game says that they cannot be reached, so each server starts
 * one of its own and passes on what the page asks of it. The page only knows the address that it came from: that also
 * works for a phone in the same network, and several checkouts do not share a relay that ends with one of them.
 * With VITE_ROOMS set, the game uses the relay at that address instead.
 */
export const devRelay = (): Plugin => {
  let ports: readonly number[] = []
  return {
    name: 'strumyk-dev-relay',
    apply: ({ root }, { command, mode, isPreview }) =>
      command === 'serve' && !isPreview && mode !== 'test' && !loadEnv(mode, root ?? process.cwd(), 'VITE_ROOMS').VITE_ROOMS,
    async config() {
      ports = await freePorts(2)
      return { server: { proxy: { '/rooms/': { target: `ws://${HOST}:${ports[0]}`, ws: true } } } }
    },
    async configureServer({ httpServer, config: { logger } }) {
      try {
        const relay = await startRelay(ports[0]!, ports[1]!, () => logger.error('The relay for rooms has ended. Start the server again to walk together.'))
        httpServer?.once('close', relay.stop)
      } catch (error) {
        // Everything but rooms works without it.
        logger.error(`The relay for rooms is missing: nobody can walk together. ${error instanceof Error ? error.message : String(error)}`)
      }
    },
  }
}
