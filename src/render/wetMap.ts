import * as THREE from 'three'
import type { WetMark, WetMarks } from '../sim/wetMarks'
import { shared } from './shaderKit'

/**
 * The map covers `texels` × `texels` cells of `texel` metres around the player. A cell holds the reading of
 * `WetMarks.dried` at which it is dry again, counted from the last time everything was drawn, in steps of
 * `span` / 255 millimetres.
 */
export const WET_MAP = { texels: 1024, texel: 0.02, span: 4 } as const
const { texels: TEXELS, texel: TEXEL, span: SPAN } = WET_MAP
const SIZE = TEXELS * TEXEL
/** The middle of the map lies on a grid of this many metres, and moves when the player is further than `far` from it. */
const CENTRE = { grid: 2.56, far: 3.2 } as const
/** No film is thicker than this, millimetres: room that is kept free at the upper end of the span. */
const THICKEST = 1
/** Seconds between two uploads while drops are landing. */
const UPLOAD_SECONDS = 1 / 15
/** Told to the shaders while nothing is wet: more than any cell can hold. */
const NOTHING = SPAN + 1

/**
 * How a film shows on the ground: from `soaked` millimetres on the ground is as dark as it gets, `ragged` millimetres
 * of it are swallowed by the grain of the ground, and `grain` is how fine that grain is, per metre.
 */
export const SOAK = { soaked: 0.08, ragged: 0.07, grain: 47 } as const

/**
 * spilledAt(p): millimetres of water that splashed onto the ground at world position p and still lie there.
 * soakedBy(spill, p): how wet that makes the ground at p, 0..1, with a ragged rim. It needs `vnoise`.
 * The four cells around p are dried one by one and blended afterwards: blending the readings themselves would
 * make every mark end in a sharp edge at the first dry cell.
 */
export const GLSL_SPILLED = /* glsl */ `
uniform sampler2D uWetMap;
uniform vec2 uWetCorner;
uniform float uWetDried;
float spilledAt(vec2 p){
  if (uWetDried > ${SPAN.toFixed(1)}) return 0.0;
  vec2 at = vec2(p.y - uWetCorner.y, p.x - uWetCorner.x) * ${(1 / TEXEL).toFixed(1)} - 0.5;
  ivec2 cell = ivec2(floor(at));
  if (min(cell.x, cell.y) < 0 || max(cell.x, cell.y) > ${TEXELS - 2}) return 0.0;
  vec2 f = at - vec2(cell);
  vec4 until = vec4(texelFetch(uWetMap, cell, 0).r, texelFetch(uWetMap, cell + ivec2(1, 0), 0).r, texelFetch(uWetMap, cell + ivec2(0, 1), 0).r, texelFetch(uWetMap, cell + ivec2(1, 1), 0).r);
  vec4 film = max(until * ${SPAN.toFixed(1)} - uWetDried, 0.0);
  return mix(mix(film.x, film.y, f.x), mix(film.z, film.w, f.x), f.y);
}
#define soakedBy(spill, p) smoothstep(0.0, ${SOAK.soaked.toFixed(3)}, (spill) - ${SOAK.ragged.toFixed(3)} * vnoise((p) * ${SOAK.grain.toFixed(1)}))
`

/**
 * The wet marks as a texture for the ground and what lies on it. Drying costs nothing: the shaders take one number,
 * how much has dried, from what each cell holds. Only new marks change the map.
 */
export class WetMap {
  private readonly data = new Uint8Array(TEXELS * TEXELS)
  private readonly texture: THREE.DataTexture
  /** World position of the first cell, and the reading of `dried` that the cells count from. */
  private corner = { x: 0, z: 0 }
  private base = 0
  /** Marks with a lower number are in the map. */
  private drawn = 0
  private erasures = -1
  private centre: { readonly x: number; readonly z: number } | null = null
  private sinceUpload = Infinity
  private changed = false

  constructor(private readonly marks: WetMarks) {
    this.texture = new THREE.DataTexture(this.data, TEXELS, TEXELS, THREE.RedFormat, THREE.UnsignedByteType)
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter
    this.texture.unpackAlignment = 1
    this.texture.needsUpdate = true
    shared.uWetMap.value = this.texture
    shared.uWetDried.value = NOTHING
  }

  /** `x`, `z`: where the player is. */
  update(x: number, z: number, dt: number): void {
    const { marks } = this
    if (marks.all.length === 0) {
      // Nothing to look up. What is in the map is dry and will be wiped before the next mark is drawn.
      shared.uWetDried.value = NOTHING
      this.centre = null
      this.drawn = marks.landed
      return
    }
    const moved = !this.centre || Math.max(Math.abs(x - this.centre.x), Math.abs(z - this.centre.z)) > CENTRE.far
    if (moved || marks.erasures !== this.erasures || marks.dried - this.base > SPAN - THICKEST) this.drawAll(moved ? { x, z } : null)
    else for (let n = marks.all.length - 1; n >= 0 && marks.all[n]!.n >= this.drawn; n--) this.draw(marks.all[n]!)
    this.drawn = marks.landed
    shared.uWetDried.value = marks.dried - this.base
    this.sinceUpload += dt
    if (!this.changed || this.sinceUpload < UPLOAD_SECONDS) return
    this.changed = false
    this.sinceUpload = 0
    this.texture.needsUpdate = true
  }

  /** Everything again, around a new middle if there is one, and with all cells counting from now. */
  private drawAll(around: { readonly x: number; readonly z: number } | null): void {
    const { marks } = this
    if (around) {
      this.centre = { x: Math.round(around.x / CENTRE.grid) * CENTRE.grid, z: Math.round(around.z / CENTRE.grid) * CENTRE.grid }
      this.corner = { x: this.centre.x - SIZE / 2, z: this.centre.z - SIZE / 2 }
      shared.uWetCorner.value.set(this.corner.x, this.corner.z)
    }
    this.base = marks.dried
    this.erasures = marks.erasures
    this.data.fill(0)
    for (const mark of marks.all) this.draw(mark)
    // At once: a map that has moved must not be read with the old cells.
    this.changed = true
    this.sinceUpload = Infinity
  }

  /**
   * Each cell takes the thickest film that lies anywhere on it, so that marks smaller than a cell are not lost
   * between the middles of two cells. The outermost cells stay dry: beyond them the shaders see dry ground.
   */
  private draw({ x, z, radius, film, until }: WetMark): void {
    const { data, corner } = this
    const [dried, left] = [this.marks.dried - this.base, until - this.base]
    const cell = (v: number): number => Math.min(TEXELS - 2, Math.max(1, Math.floor(v / TEXEL)))
    for (let i = cell(x - radius - corner.x); i <= cell(x + radius - corner.x); i++) {
      const dx = Math.max(0, Math.abs(corner.x + (i + 0.5) * TEXEL - x) - TEXEL / 2)
      for (let k = cell(z - radius - corner.z); k <= cell(z + radius - corner.z); k++) {
        const dz = Math.max(0, Math.abs(corner.z + (k + 0.5) * TEXEL - z) - TEXEL / 2)
        const value = Math.min(255, Math.round(((left - (film * (dx * dx + dz * dz)) / (radius * radius)) / SPAN) * 255))
        if (value / 255 * SPAN <= dried || value <= data[i * TEXELS + k]!) continue
        data[i * TEXELS + k] = value
        this.changed = true
      }
    }
  }

  /** Millimetres of water at one place, worked out as the shaders do it. For tests. */
  filmAt(x: number, z: number): number {
    const dried = shared.uWetDried.value
    if (dried > SPAN) return 0
    const [u, v] = [(z - this.corner.z) / TEXEL - 0.5, (x - this.corner.x) / TEXEL - 0.5]
    const [k, i] = [Math.floor(u), Math.floor(v)]
    if (Math.min(k, i) < 0 || Math.max(k, i) > TEXELS - 2) return 0
    const film = (di: number, dk: number): number => Math.max(0, (this.data[(i + di) * TEXELS + k + dk]! / 255) * SPAN - dried)
    const [fk, fi] = [u - k, v - i]
    return (film(0, 0) * (1 - fk) + film(0, 1) * fk) * (1 - fi) + (film(1, 0) * (1 - fk) + film(1, 1) * fk) * fi
  }

  dispose(): void { this.texture.dispose() }
}
