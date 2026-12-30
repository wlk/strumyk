import { levelDistance } from '../core/math'
import type { Landmark } from '../world/landmarks'
import { facing, onDial, placeMark, placeMarks, type Walker } from './dial'
import { el, show } from './dom'
import { drawSign } from './mapSigns'
import { ReliefTiles } from './reliefTiles'

/** Metres from the middle of the map to its edge. */
const RADIUS = 30
/** Signs at the edge stay whole; those of places further away than `far` are left out. */
const RANGE = { radius: RADIUS * 0.9, far: 90 } as const
/** Shares of half the width: land, letters around it. */
const LAND = 0.83
const LETTERS = 0.915
const SIGN = { size: 0.21, onRim: 0.15 } as const
/** The arrows of the player and of the others in the room, in shares of half the width. */
const ARROW = { own: 0.075, other: 0.062, onRim: 0.048 } as const
const NEWS_SECONDS = 5
/** Longest time between two frames that counts: news wait while the map is hidden. */
const LONGEST_FRAME = 0.1
/** Names that fit below the map. */
const MOST_NEWS = 2
/** Smaller movements cannot be seen on the map. */
const STILL = { metres: 0.03, radians: 0.003 } as const
const COLOURS = { back: '#2b2822', rim: 'rgb(20 18 16 / 0.72)', line: 'rgb(236 232 225 / 0.35)', ink: '#ece8e1', leaf: '#f0a05a', dark: '#1d1914' } as const
const WINDS = [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]] as const

const sameMarks = (a: readonly Landmark[], b: readonly Landmark[]): boolean =>
  a.length === b.length && a.every((mark, n) => mark.id === b[n]!.id && Math.hypot(mark.x - b[n]!.x, mark.z - b[n]!.z) < STILL.metres)
const isStill = (before: Walker, now: Walker): boolean =>
  levelDistance(before, now) < STILL.metres && Math.abs(before.yaw - now.yaw) < STILL.radians
const NOBODY: readonly Walker[] = []

/** Compass and map in one: the land around the player, turned so that the way ahead is up, and the places already found. */
export class Minimap {
  private readonly canvas = el('canvas', { role: 'img', 'data-testid': 'map' })
  private readonly caption = el('p', { role: 'status', 'data-testid': 'map-caption' })
  readonly root = el('div', { class: 'minimap' }, this.canvas, this.caption)
  private readonly context = this.canvas.getContext('2d')!
  private readonly tiles = new ReliefTiles()
  /** CSS pixels; 0 while the map is hidden. */
  private width = 0
  private drawn: { readonly walker: Walker; readonly marks: readonly Landmark[]; readonly others: readonly Walker[] } | null = null
  private news: readonly string[] = []
  /** Seconds for which the news are still shown. */
  private newsLeft = 0
  private lastUpdate = 0

  constructor() {
    new ResizeObserver(([entry]) => { this.width = entry!.contentRect.width }).observe(this.canvas)
  }

  /** News do not wait for a map that is switched off: they would be old when it comes back. */
  switchOn(on: boolean): void {
    show(this.root, on)
    if (!on) this.news = []
  }

  announce(name: string): void {
    if (this.root.hidden) return
    this.news = [...this.news, name].slice(-MOST_NEWS)
    this.newsLeft = NEWS_SECONDS
  }

  /** `others` are the players who walk in the same room. */
  update(walker: Walker, marks: readonly Landmark[], others: readonly Walker[] = NOBODY): void {
    if (this.root.hidden) return
    this.describe(walker, marks, others.length)
    const size = Math.round(this.width * devicePixelRatio)
    if (size === 0) return
    if (this.canvas.width !== size) {
      this.canvas.width = this.canvas.height = size
      this.drawn = null
    }
    const { drawn } = this
    const same = drawn && isStill(drawn.walker, walker) && sameMarks(drawn.marks, marks) && drawn.others.length === others.length && drawn.others.every((other, n) => isStill(other, others[n]!))
    if (same) return
    this.drawn = this.draw(walker, marks, others, size / 2) ? { walker, marks, others } : null
  }

  /** The line below the map: what was just found, or the name of the known place the player is at. */
  private describe({ x, z, yaw }: Walker, marks: readonly Landmark[], others: number): void {
    const now = performance.now()
    this.newsLeft -= Math.min(LONGEST_FRAME, (now - this.lastUpdate) / 1000)
    this.lastUpdate = now
    if (this.newsLeft <= 0) this.news = []
    const isNew = this.news.length > 0
    const away = (mark: Landmark): number => Math.hypot(mark.x - x, mark.z - z)
    const here = marks.filter((mark) => away(mark) <= mark.reach).sort((a, b) => away(a) - away(b))[0]
    const text = isNew ? `Found: ${this.news.join(', ')}` : here?.name ?? ''
    if (this.caption.textContent !== text) this.caption.textContent = text
    this.caption.classList.toggle('new', isNew)
    const company = others === 0 ? '' : others === 1 ? '. One other walker' : `. ${others} other walkers`
    const label = `Map, facing ${facing(yaw)}. Places found: ${marks.map(({ name }) => name).join(', ') || 'none'}${company}`
    if (this.canvas.getAttribute('aria-label') !== label) this.canvas.setAttribute('aria-label', label)
  }

  /** Returns whether all of the land could be drawn. */
  private draw(walker: Walker, marks: readonly Landmark[], others: readonly Walker[], half: number): boolean {
    const { context } = this
    context.setTransform(1, 0, 0, 1, half, half)
    context.clearRect(-half, -half, half * 2, half * 2)
    const complete = this.drawLand(walker, half * LAND)
    this.drawCompass(walker.yaw, half)
    const scale = (half * LAND) / RADIUS
    for (const { place, at } of placeMarks(marks, walker, RANGE, (half * SIGN.onRim) / scale)) {
      drawSign(context, place.kind, at.x * scale, at.y * scale, half * (at.onRim ? SIGN.onRim : SIGN.size), at.strength)
    }
    for (const other of others) {
      const at = placeMark(other.x - walker.x, other.z - walker.z, walker.yaw, RANGE)
      if (at) this.drawWalker(half * (at.onRim ? ARROW.onRim : ARROW.other), COLOURS.ink, at.x * scale, at.y * scale, walker.yaw - other.yaw, at.strength)
    }
    this.drawWalker(half * ARROW.own, COLOURS.leaf)
    return complete
  }

  private drawLand({ x, z, yaw }: Walker, radius: number): boolean {
    const { context } = this
    context.save()
    context.beginPath()
    context.arc(0, 0, radius, 0, Math.PI * 2)
    context.fillStyle = COLOURS.back
    context.fill()
    context.clip()
    context.rotate(yaw)
    context.scale(radius / RADIUS, radius / RADIUS)
    context.translate(-x, -z)
    const complete = this.tiles.draw(context, x, z, RADIUS)
    context.restore()
    return complete
  }

  private drawCompass(yaw: number, half: number): void {
    const { context } = this
    const band = half * (1 - LAND)
    context.beginPath()
    context.arc(0, 0, half - band / 2, 0, Math.PI * 2)
    context.lineWidth = band
    context.strokeStyle = COLOURS.rim
    context.stroke()
    context.beginPath()
    context.arc(0, 0, half * LAND, 0, Math.PI * 2)
    context.lineWidth = Math.max(1, half * 0.012)
    context.strokeStyle = COLOURS.line
    context.stroke()
    context.font = `600 ${half * 0.15}px ui-sans-serif, system-ui, sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    for (const [letter, east, south] of WINDS) {
      const at = onDial(east * half * LETTERS, south * half * LETTERS, yaw)
      context.fillStyle = letter === 'N' ? COLOURS.leaf : COLOURS.ink
      context.fillText(letter, at.x, at.y)
    }
  }

  /** An arrow that points where a walker looks: up for the player, turned for others who look elsewhere. */
  private drawWalker(size: number, colour: string, x = 0, y = 0, turn = 0, strength = 1): void {
    const { context } = this
    context.save()
    context.translate(x, y)
    context.rotate(turn)
    context.globalAlpha = strength
    context.beginPath()
    context.moveTo(0, -size * 1.25)
    context.lineTo(size * 0.85, size)
    context.lineTo(0, size * 0.5)
    context.lineTo(-size * 0.85, size)
    context.closePath()
    context.lineJoin = 'round'
    context.lineWidth = size * 0.55
    context.strokeStyle = COLOURS.dark
    context.stroke()
    context.fillStyle = colour
    context.fill()
    context.restore()
  }
}
