/** Nobody waits longer than this to be told why the rooms are out of reach, milliseconds. */
const PATIENCE = 4000

type Get = (address: string, how: RequestInit) => Promise<unknown>

/** Whether anything at all answers at this address. What it says does not matter, and nothing about the player is sent along. */
const answers = async (address: string, get: Get): Promise<boolean> => {
  try {
    await get(address, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(PATIENCE) })
    return true
  } catch {
    return false
  }
}

/**
 * Whether something near the player keeps the game from the relay: a blocker of scripts or ads, a setting of the browser, or
 * the network. No browser says so. But even a relay that is out of order gets some answer from the computers it runs on. So
 * where nothing at all comes from its address while the page itself still answers, the question never got there.
 */
export const isBlocked = async (relay: string, page: string, get: Get = (address, how) => fetch(address, how)): Promise<boolean> => {
  const [address, own] = [URL.parse(relay, page), URL.parse(page)]
  if (!address || !own || address.host === own.host) return false
  const [relayAnswers, pageAnswers] = await Promise.all([
    answers(`${address.protocol === 'ws:' ? 'http:' : 'https:'}//${address.host}/`, get),
    // Without what stands behind ? and #: the name of a room is nobody's business.
    answers(own.origin + own.pathname, get),
  ])
  return pageAnswers && !relayAnswers
}
