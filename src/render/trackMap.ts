import * as THREE from 'three'
import type { Trail, TrackKind } from '../world/animalTracks'
import { shared } from './shaderKit'
import { FEET, reachOf } from './trackShapes'

/**
 * A coarse map of the ground: every cell names the prints that touch it, up to `each` of them. It repeats every 32 m along the stream and
 * 16 m across: prints somewhere else are found as well, but do not reach the pixel.
 */
export const TRACK_CELLS = { perMetre: 8, alongX: 256, alongZ: 128, each: 4 } as const
/** The list of the prints comes after the cells, with two texels for each of them. */
const PER_ROW = TRACK_CELLS.alongZ / 2
const NUMBERS = 8

const KINDS: readonly TrackKind[] = ['boar', 'deer', 'fox']
export const PRINT_REACH: Readonly<Record<TrackKind, number>> = { boar: reachOf('boar'), deer: reachOf('deer'), fox: reachOf('fox') }

/** The wall of a print is so wide, metres, and water stands in it up to this share of its depth from above: fresh, and old. */
const WALL = [0.0035, 0.007] as const
const WATER = [0.85, 0.4] as const
/** The edge of this water is sharp where it is deeper than this, metres. */
const WATER_EDGE = 0.002

const cellAt = (i: number, k: number): number => ((i & (TRACK_CELLS.alongX - 1)) * TRACK_CELLS.alongZ + (k & (TRACK_CELLS.alongZ - 1))) * TRACK_CELLS.each
const column = (v: number): number => Math.floor(v * TRACK_CELLS.perMetre)

/** The first number of every cell that a circle touches. */
const cellsIn = (x: number, z: number, reach: number): readonly number[] => {
  const found: number[] = []
  const nearest = (n: number, v: number): number => Math.min(Math.max(v, n / TRACK_CELLS.perMetre), (n + 1) / TRACK_CELLS.perMetre) - v
  for (let i = column(x - reach); i <= column(x + reach); i++) for (let k = column(z - reach); k <= column(z + reach); k++) {
    if (Math.hypot(nearest(i, x), nearest(k, z)) <= reach) found.push(cellAt(i, k))
  }
  return found
}

/**
 * The map and the list, as the graphics card reads them. Prints are counted from 1. The freshest come first, because they win where
 * prints overlap. One that finds a full cell is left out altogether: half a print would be worse than none.
 */
export const layTracks = (trails: readonly Trail[]): Float32Array<ArrayBuffer> => {
  const all = trails.flatMap(({ kind, prints }) => prints.map((print) => ({ kind, print }))).map((one, n) => ({ ...one, number: n + 1 }))
  const first = TRACK_CELLS.alongX * TRACK_CELLS.alongZ * TRACK_CELLS.each
  const map = new Float32Array(first + Math.ceil(all.length / PER_ROW) * PER_ROW * NUMBERS)
  const roomIn = (cell: number): number => map.subarray(cell, cell + TRACK_CELLS.each).indexOf(0)
  for (const { kind, print: { x, z, yaw, side, size, depth, age }, number } of all.toSorted((a, b) => a.print.age - b.print.age)) {
    const cells = cellsIn(x, z, PRINT_REACH[kind] * size)
    if (cells.some((cell) => roomIn(cell) < 0)) continue
    for (const cell of cells) map[cell + roomIn(cell)] = number
    map.set([x, z, Math.cos(yaw), Math.sin(yaw), (KINDS.indexOf(kind) + 1) * (side === 'right' ? 1 : -1), size, depth, age], first + (number - 1) * NUMBERS)
  }
  return map
}

/** The numbers of the prints that the map names at a place. */
export const tracksAt = (map: Float32Array, x: number, z: number): readonly number[] => {
  const cell = cellAt(column(x), column(z))
  return [...map.subarray(cell, cell + TRACK_CELLS.each)].filter((number) => number > 0)
}

const metres = (value: number): string => value.toFixed(5)
const vector = ([a, b]: readonly [number, number]): string => `vec2(${metres(a)}, ${metres(b)})`
const footOf = (kind: TrackKind, n: number): string => `
  if (kind == ${n + 1}) {
    half_.y -= q.x > 0.0 ? ${metres(FEET[kind].longer)} : 0.0;${FEET[kind].parts.map(({ from, to, radius, deep }) => `
    foot = nearer(foot, partOf(half_, ${vector(from)}, ${vector(to)}, ${vector(radius)}, ${deep.toFixed(2)}));`).join('')}
  }`

/** The eye follows its ray into a print in so many steps. At flat angles it looks this far ahead for each metre down, at most. */
const RAY = { steps: 6, flattest: 2.6 } as const

/**
 * addTracks(marks, p, px, py, sight, deep): the prints of animals at world position p, where the next pixels are so far away, in which
 * direction one looks, and how deep the mud is. They are added to the marks of boots, which win because they are newer. Prints are deeper than they are wide,
 * so one looks at their far wall and not at their floor, as if they were really there. Returns, 0..1 each: how far down the place
 * is that one sees, how smooth the mud around the feet is, how much it bulges there, and whether water stands there.
 * kneaded(wild, top, color): what this does to the mud.
 */
export const GLSL_TRACKS = /* glsl */ `
uniform highp sampler2D uTracks;
/** Distance to the edge of a part of a foot, the direction away from it, and how deep it is. */
vec4 partOf(vec2 q, vec2 from, vec2 to, vec2 radius, float deep){
  vec2 along = to - from, d = q - from;
  float t = clamp(dot(d, along) / dot(along, along), 0.0, 1.0);
  d -= along * t;
  float away = length(d);
  return vec4(away - mix(radius.x, radius.y, t), d / max(away, 1e-5), deep);
}
vec4 nearer(vec4 a, vec4 b){ return a.x < b.x ? a : b; }
vec4 footAt(int kind, vec2 q){
  vec4 foot = vec4(1.0, 0.0, 0.0, 0.0);
  vec2 half_ = vec2(abs(q.x), q.y);${KINDS.map(footOf).join('')}
  return foot * vec4(1.0, q.x < 0.0 ? -1.0 : 1.0, 1.0, 1.0);
}
float pressedBy(vec4 foot, float wall){ return foot.w * (1.0 - smoothstep(-wall, wall * 0.6, foot.x)); }
/** One print, by its number in the list. "free" is what fresher ones have left of the ground. */
void addTrack(inout BootMarks sum, inout vec4 wild, inout float free, float name, vec2 p, vec2 look, float pixel){
  int number = int(name) - 1;
  if (number < 0 || free <= 0.0) return;
  ivec2 at = ivec2((number % ${PER_ROW}) * 2, ${TRACK_CELLS.alongX} + number / ${PER_ROW});
  vec4 place = texelFetch(uTracks, at, 0), how = texelFetch(uTracks, at + ivec2(1, 0), 0);
  vec2 d = p - place.xy, outward = vec2(place.z, -place.w) * sign(how.x), ahead = vec2(-place.w, -place.z);
  // From here on in the measure of a grown animal.
  vec2 q = vec2(dot(d, outward), dot(d, ahead)) / how.y, ray = vec2(dot(look, outward), dot(look, ahead));
  if (dot(q, q) > ${(Math.max(...KINDS.map((kind) => PRINT_REACH[kind])) ** 2).toFixed(5)}) return;
  int kind = int(abs(how.x));
  float depth = how.z / how.y, level = depth * mix(${WATER.join()}, how.w), wall = max(mix(${WALL.join()}, how.w), 0.6 * pixel / how.y);
  vec4 foot = footAt(kind, q);
  float open = pressedBy(foot, wall), out_ = (foot.x - wall - 0.003) / (0.004 + wall * 0.5), rim = exp(-out_ * out_) * (1.0 - open);
  float down = 0.0, above = open * depth, water = 0.0;
  if (above > 0.0) {
    for (int k = 1; k <= ${RAY.steps}; k++) {
      float next = level * float(k) / ${RAY.steps.toFixed(1)}, left = pressedBy(footAt(kind, q + ray * next), wall) * depth - next;
      if (left <= 0.0) { down = mix(down, next, above / max(above - left, 1e-6)); above = 0.0; break; }
      down = next; above = left;
    }
    water = smoothstep(0.0, ${metres(WATER_EDGE)}, above);
    foot = footAt(kind, q + ray * down);
  }
  vec2 away = outward * foot.y + ahead * foot.z;
  float up = clamp((foot.x + wall) / (wall * 1.6), 0.0, 1.0);
  float slope = foot.w * (6.0 * up * (1.0 - up) / (wall * 1.6) - 0.5 * rim * out_ / (0.004 + wall * 0.5)) * (1.0 - water);
  float lower = down / depth;
  sum.earth = max(sum.earth, lower * free);
  sum.groundSlope += away * slope * depth / TRACK_DEPTH * free;
  wild = max(wild, vec4(lower, (1.0 - open) * (1.0 - smoothstep(0.008, 0.028, foot.x)), rim * foot.w, water) * free);
  free *= 1.0 - smoothstep(0.0, 0.5, open);
}
vec4 addTracks(inout BootMarks sum, vec2 p, vec2 px, vec2 py, vec3 sight, float deep){
  vec4 wild = vec4(0.0);
  ivec2 cell = ivec2(floor(p * ${TRACK_CELLS.perMetre.toFixed(1)}));
  vec4 names = texelFetch(uTracks, ivec2(cell.y & ${TRACK_CELLS.alongZ - 1}, cell.x & ${TRACK_CELLS.alongX - 1}), 0);
  if (names.x == 0.0) return wild;
  // From far away a print is smaller than a pixel. Where soil was dug or heaped up the mud is gone, and the print with it.
  float free = (1.0 - smoothstep(0.0, 0.5, sum.earth)) * (1.0 - smoothstep(0.012, 0.035, max(length(px), length(py)))) * smoothstep(0.08, 0.3, deep);
  float pixel = sqrt(abs(px.x * py.y - px.y * py.x));
  vec2 look = sight.xz / max(-sight.y, length(sight.xz) / ${RAY.flattest.toFixed(1)});
  // A loop around them made the whole picture slower, also where no animal ever went.
${[...'xyzw'].map((name) => `  addTrack(sum, wild, free, names.${name}, p, look, pixel);`).join('\n')}
  return wild;
}
void kneaded(vec4 wild, inout Soil top, inout vec3 color){
  float tone = dot(color, vec3(0.33));
  color = mix(color, vec3(0.075, 0.056, 0.039) + tone * 0.3, wild.y * 0.6);
  // What stands out dries, and into the hole little light finds its way.
  color *= (1.0 + 0.35 * wild.z) * (1.0 - 0.45 * wild.x);
  top.height = mix(top.height, 0.62, wild.y * 0.75);
  top.lean *= 1.0 - wild.y * 0.75;
}
`

/** The prints of animals as a texture. They never change, so it is made once. */
export class TrackMap {
  private readonly texture: THREE.DataTexture

  constructor(trails: readonly Trail[]) {
    const map = layTracks(trails)
    this.texture = new THREE.DataTexture(map, TRACK_CELLS.alongZ, map.length / 4 / TRACK_CELLS.alongZ, THREE.RGBAFormat, THREE.FloatType)
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter
    this.texture.needsUpdate = true
    shared.uTracks.value = this.texture
  }

  dispose(): void { this.texture.dispose() }
}
