/*
 * An audio context without a loudspeaker: it only writes down which nodes there are, what they are connected to, when they
 * play, and how their values move. So a test can ask what would be heard, and how many nodes a browser would have to keep.
 */

type Change =
  | { readonly kind: 'set' | 'linear' | 'exponential'; readonly value: number; readonly at: number }
  | { readonly kind: 'target'; readonly value: number; readonly at: number; readonly slow: number }

export class FakeParam {
  private changes: readonly Change[] = []
  constructor(private first: number, private readonly clock: () => number) {}

  get value(): number { return this.valueAt(this.clock()) }
  set value(value: number) { this.first = value; this.changes = [] }

  setValueAtTime(value: number, at: number): this { return this.add({ kind: 'set', value, at }) }
  linearRampToValueAtTime(value: number, at: number): this { return this.add({ kind: 'linear', value, at }) }
  exponentialRampToValueAtTime(value: number, at: number): this { return this.add({ kind: 'exponential', value, at }) }
  setTargetAtTime(value: number, at: number, slow: number): this { return this.add({ kind: 'target', value, at, slow }) }
  cancelScheduledValues(at: number): this { this.changes = this.changes.filter((change) => change.at < at); return this }
  cancelAndHoldAtTime(at: number): this { const value = this.valueAt(at); this.cancelScheduledValues(at); return this.setValueAtTime(value, at) }

  valueAt(time: number): number {
    let [value, since] = [this.first, 0]
    for (const [n, change] of this.changes.entries()) {
      const until = this.changes[n + 1]?.kind === 'linear' || this.changes[n + 1]?.kind === 'exponential' ? time : Math.min(time, this.changes[n + 1]?.at ?? time)
      if (change.kind === 'linear' || change.kind === 'exponential') {
        const t = change.at === since ? 1 : Math.max(0, Math.min(1, (time - since) / (change.at - since)))
        value = change.kind === 'linear' ? value + (change.value - value) * t : value * (change.value / value) ** t
        if (time < change.at) return value
      } else if (time < change.at) return value
      else value = change.kind === 'target' ? change.value + (value - change.value) * Math.exp(-(until - change.at) / change.slow) : change.value
      since = change.at
    }
    return value
  }

  private add(change: Change): this {
    if (!Number.isFinite(change.value) || !Number.isFinite(change.at)) throw new Error(`not a number: ${JSON.stringify(change)}`)
    if (change.kind === 'exponential' && change.value <= 0) throw new Error('an exponential ramp cannot reach zero')
    // Nobody asks for the past: without this, a value that is changed all the time would remember every change.
    const now = this.clock()
    if (this.changes.length > 0 && this.changes.every(({ at }) => at <= now)) {
      this.first = this.valueAt(now)
      this.changes = []
    }
    this.changes = [...this.changes, change].sort((a, b) => a.at - b.at)
    return this
  }
}

export class FakeNode {
  readonly outputs = new Set<FakeNode | FakeParam>()
  /** Also those that it was taken away from. */
  readonly everyOutput = new Set<FakeNode | FakeParam>()
  /** When a source plays, seconds. Other nodes have no time of their own. */
  begins = Infinity
  ends = Infinity
  isSource = false
  loop = false
  buffer: FakeBuffer | null = null
  type = ''
  readonly gain: FakeParam
  readonly frequency: FakeParam
  readonly detune: FakeParam
  readonly Q: FakeParam
  readonly pan: FakeParam
  readonly playbackRate: FakeParam
  readonly threshold: FakeParam
  readonly offset: FakeParam

  constructor(readonly kind: string, private readonly clock: () => number) {
    const param = (value: number) => new FakeParam(value, clock)
    ;[this.gain, this.frequency, this.detune, this.Q] = [param(1), param(440), param(0), param(1)]
    ;[this.pan, this.playbackRate, this.threshold, this.offset] = [param(0), param(1), param(-24), param(1)]
  }

  connect<T extends FakeNode | FakeParam>(to: T): T { this.outputs.add(to); this.everyOutput.add(to); return to }
  disconnect(from?: FakeNode | FakeParam): void { if (from) this.outputs.delete(from); else this.outputs.clear() }
  setPeriodicWave(): void { this.type = 'custom' }

  start(at = 0): void {
    if (this.begins !== Infinity) throw new Error('a source starts only once')
    this.begins = Math.max(at, this.clock())
    if (this.buffer && !this.loop) this.ends = this.begins + this.buffer.length / this.buffer.sampleRate / this.playbackRate.value
  }

  stop(at = 0): void {
    if (this.begins === Infinity) throw new Error('a source that never began cannot stop')
    this.ends = Math.min(this.buffer && !this.loop ? this.ends : Infinity, Math.max(at, this.clock()))
  }
}

export class FakeBuffer {
  private readonly channels: readonly Float32Array[]
  constructor(count: number, readonly length: number, readonly sampleRate: number) { this.channels = Array.from({ length: count }, () => new Float32Array(length)) }
  get numberOfChannels(): number { return this.channels.length }
  get duration(): number { return this.length / this.sampleRate }
  getChannelData(channel: number): Float32Array { return this.channels[channel]! }
  copyToChannel(samples: Float32Array, channel: number): void { this.channels[channel]!.set(samples) }
}

export class FakeAudio {
  currentTime = 0
  /** So low that nobody has to wait for the samples. */
  readonly sampleRate = 8000
  readonly state = 'running'
  readonly nodes: FakeNode[] = []
  /** Sources that may still play. */
  private sources: readonly FakeNode[] = []
  readonly destination = new FakeNode('destination', () => this.currentTime)

  createGain = () => this.node('gain')
  createConvolver = () => this.node('convolver')
  createBiquadFilter = () => this.node('filter')
  createStereoPanner = () => this.node('panner')
  createDynamicsCompressor = () => this.node('compressor')
  createOscillator = () => this.node('oscillator', true)
  createBufferSource = () => this.node('buffer', true)
  createBuffer = (channels: number, length: number, rate: number) => new FakeBuffer(channels, length, rate)
  createPeriodicWave = () => ({})

  /** For the code under test, which asks for the real thing. */
  get context(): AudioContext { return this as unknown as AudioContext }
  get output(): AudioNode { return this.destination as unknown as AudioNode }

  /** What starts at some time in this part of it and can reach the loudspeaker. */
  startedIn(from: number, to: number): readonly FakeNode[] {
    return this.nodes.filter((node) => node.isSource && node.begins >= from && node.begins < to && this.reaches(node))
  }

  /** Sources that have not ended, and everything that they play through. */
  alive(at = this.currentTime): number {
    const found = new Set<FakeNode>()
    const follow = (node: FakeNode): void => {
      if (found.has(node)) return
      found.add(node)
      for (const next of node.outputs) if (next instanceof FakeNode) follow(next)
    }
    this.sources = this.sources.filter(({ ends }) => ends > this.currentTime)
    for (const node of this.sources) if (node.begins !== Infinity && node.ends > at) follow(node)
    return found.size
  }

  private reaches(node: FakeNode, seen = new Set<FakeNode>()): boolean {
    if (node === this.destination) return true
    if (seen.has(node)) return false
    seen.add(node)
    return [...node.outputs].some((next) => next instanceof FakeNode && this.reaches(next, seen))
  }

  private node(kind: string, isSource = false): FakeNode {
    const node = new FakeNode(kind, () => this.currentTime)
    node.isSource = isSource
    this.nodes.push(node)
    if (isSource) this.sources = [...this.sources, node]
    return node
  }
}
