import * as THREE from 'three'
import { BOOT, MARKS_KEPT, type BootMarks } from '../sim/bootMarks'
import { CELLS, CellStamps } from './bootMarkCells'
import { shared } from './shaderKit'

/** Marks further away than this are not in the map, metres. Less than half of its length. */
const NEAR = 28
const MOVED = 6
/** About as many as three marks touch. */
const FEW_CELLS = 256
/**
 * Numbers per mark: x, z, cos and sin of the yaw; depth in snow, depth in earth, side, how flat leaves are pressed; mud that
 * the boot left, height of the thing it stood on, 1 if there was one and 0 on the ground, and one that is free.
 */
const NUMBERS = 12
/** A print on a thing shows on what is no higher or lower than this, metres: trunks are round, and the next step of the stairs is further. */
const SAME_THING = 0.13

/**
 * bootMarks(p, pixel): the marks on the ground at world position p, seen with pixels of the given size in metres. `snow`, `earth`
 * and `leaves` are how far the ground is pressed down, 0..1, the slopes are for a depth of one metre. `mud` is what the boots
 * brought along and left there, 0..1.
 * mudOnTop(p, away): the same mud on a trunk, a stone or a floor that is so far away from the eye. Both need `vnoise`.
 *
 * Every mark has a call of its own: a loop around them made the whole picture slower, also where nobody ever went.
 */
export const GLSL_BOOT_MARKS = /* glsl */ `
uniform usampler2D uMarkCells;
uniform sampler2D uMarks;
uniform float uPixel;
struct BootMarks { float snow; float earth; float leaves; float mud; vec2 snowSlope; vec2 groundSlope; };
/** One mark: where p is on the sole, which way that points, and its numbers. */
struct BootMark { vec2 on; vec2 outward; vec2 ahead; vec4 kind; vec4 more; };

float blend(float a, float b){ float h = clamp(0.5 + 0.5 * (b - a) / 0.02, 0.0, 1.0); return mix(b, a, h) - 0.02 * h * (1.0 - h); }
/** Distance to the edge of the sole, negative inside. x: outward, y: toward the toes. */
float soleEdge(vec2 p){
  vec2 ball = (p - vec2(0.004, 0.05)) / vec2(0.053, 0.1), heel = (p - vec2(-0.003, -0.098)) / vec2(0.039, 0.052);
  float a = (length(ball) - 1.0) * 0.053, b = (length(heel) - 1.0) * 0.039;
  // Ball and heel flow into each other along the waist.
  float waist = length(vec2(p.x - 0.001, max(abs(p.y + 0.025) - 0.075, 0.0))) - 0.032;
  return blend(blend(a, b), waist);
}
/** Height of the ground: -1 on the sole, a rim around it. 'tread' is how clearly the profile shows. */
float bootHeight(vec2 p, float soft, float tread){
  float edge = soleEdge(p);
  float inside = 1.0 - smoothstep(-soft, soft * 0.6, edge);
  float away = (edge - 0.014 - soft * 0.5) / (0.012 + soft * 0.5);
  float rim = 0.22 * exp(-away * away);
  float bars = smoothstep(-0.35, 0.35, sin((p.y + abs(p.x) * 0.55) * 330.0)) * smoothstep(0.002, 0.012, -edge);
  float waist = smoothstep(0.02, 0.0, abs(p.y + 0.036) - 0.012);
  return rim * (1.0 - inside) - inside * (1.0 - 0.3 * bars * tread * (1.0 - waist) - 0.25 * waist);
}
/** What a sole left of its mud at q: much of it covers the whole print, less only what the bars of the profile touched, and the last of it a few specks. */
float muddied(vec2 q, vec2 at, float mud, float soft, float tread){
  float inside = 1.0 - smoothstep(-soft, soft * 0.5, soleEdge(q));
  if (inside * mud <= 0.0) return 0.0;
  float bars = mix(0.5, smoothstep(-0.35, 0.35, sin((q.y + abs(q.x) * 0.55) * 330.0)), tread);
  float lumps = vnoise(at * 61.0) * 0.6 + vnoise(at * 147.0) * 0.4;
  float least = 0.1 + 0.5 * lumps + 0.3 * (1.0 - bars);
  return inside * smoothstep(least - 0.12, least + 0.18, mud * 1.3 + 0.08);
}
/** The newest mark that touches this piece of the ground, and the one before it. 0: there is none. */
ivec2 marksAt(vec2 p){
  ivec2 cell = ivec2(floor(p * ${CELLS.perMetre.toFixed(1)}));
  ivec4 found = ivec4(texelFetch(uMarkCells, ivec2(cell.y & ${CELLS.alongZ - 1}, cell.x & ${CELLS.alongX - 1}), 0));
  return found.xz + found.yw * 256;
}
/** False where p is too far away from it. */
bool markAt(int id, vec2 p, out BootMark mark){
  if (id == 0) return false;
  vec4 place = texelFetch(uMarks, ivec2(0, id - 1), 0);
  vec2 d = p - place.xy;
  if (dot(d, d) > ${((BOOT.length / 2 + BOOT.rim) ** 2 + (BOOT.width / 2 + BOOT.rim) ** 2).toFixed(4)}) return false;
  mark.kind = texelFetch(uMarks, ivec2(1, id - 1), 0); mark.more = texelFetch(uMarks, ivec2(2, id - 1), 0);
  mark.outward = vec2(place.z, -place.w) * mark.kind.z; mark.ahead = vec2(-place.w, -place.z);
  mark.on = vec2(dot(d, mark.outward), dot(d, mark.ahead));
  return true;
}
/** "free" is what newer marks have left of the ground. */
void addMark(inout BootMarks sum, inout float free, int id, vec2 p, float soft, float tread){
  BootMark mark;
  if (!markAt(id, p, mark) || mark.more.z > 0.5) return;
  vec2 q = mark.on, outward = mark.outward, ahead = mark.ahead;
  vec4 kind = mark.kind;
  const float e = 0.003;
  float h = bootHeight(q, soft, tread);
  vec2 slope = (outward * (bootHeight(q + vec2(e, 0.0), soft, tread) - h) + ahead * (bootHeight(q + vec2(0.0, e), soft, tread) - h)) / e;
  float press = clamp(-h, 0.0, 1.0);
  sum.snow = max(sum.snow, press * kind.x * free); sum.earth = max(sum.earth, press * kind.y * free); sum.leaves = max(sum.leaves, press * kind.w * free);
  sum.snowSlope += slope * kind.x * free; sum.groundSlope += slope * max(kind.y, kind.w) * free;
  sum.mud = max(sum.mud, muddied(q, p, mark.more.x, soft, tread) * free);
  free *= 1.0 - smoothstep(0.0, 0.5, press);
}
BootMarks bootMarks(vec2 p, float pixel){
  BootMarks sum = BootMarks(0.0, 0.0, 0.0, 0.0, vec2(0.0), vec2(0.0));
  ivec2 ids = marksAt(p);
  if (ids.x == 0) return sum;
  float soft = max(0.007, pixel), tread = 1.0 - smoothstep(0.003, 0.009, pixel), free = 1.0;
  // The newer mark first: it wins where both overlap.
  addMark(sum, free, ids.x, p, soft, tread);
  addMark(sum, free, ids.y, p, soft, tread);
  return sum;
}
float mudFrom(int id, vec3 p, float soft, float tread){
  BootMark mark;
  if (!markAt(id, p.xz, mark) || mark.more.z < 0.5 || abs(p.y - mark.more.y) > ${SAME_THING}) return 0.0;
  return muddied(mark.on, p.xz, mark.more.x, soft, tread);
}
float mudOnTop(vec3 p, float away){
  ivec2 ids = marksAt(p.xz);
  if (ids.x == 0) return 0.0;
  // Seen at a slant, which is how one mostly looks at the ground, a pixel covers more of it.
  float pixel = away * uPixel * 3.0;
  float soft = max(0.007, pixel), tread = 1.0 - smoothstep(0.003, 0.009, pixel);
  return max(mudFrom(ids.x, p, soft, tread), mudFrom(ids.y, p, soft, tread));
}
`

/** The boot marks as two textures: which marks touch a small piece of ground, and what they are like. */
export class BootMarkMap {
  private readonly cells: THREE.DataTexture
  private readonly stamps = new CellStamps()
  private readonly table: THREE.DataTexture
  private readonly numbers = new Float32Array(MARKS_KEPT * NUMBERS)
  private version = -1
  private stamped = 0
  private x = Infinity

  constructor(private readonly marks: BootMarks) {
    this.cells = new THREE.DataTexture(this.stamps.touching, CELLS.alongZ, CELLS.alongX, THREE.RGBAIntegerFormat, THREE.UnsignedByteType)
    this.cells.internalFormat = 'RGBA8UI'
    this.table = new THREE.DataTexture(this.numbers, NUMBERS / 4, MARKS_KEPT, THREE.RGBAFormat, THREE.FloatType)
    for (const texture of [this.cells, this.table]) {
      texture.minFilter = texture.magFilter = THREE.NearestFilter
      texture.needsUpdate = true
    }
    shared.uMarkCells.value = this.cells
    shared.uMarks.value = this.table
  }

  /** `x` is where the player is along the stream. */
  update(x: number): void {
    const { marks } = this
    const moved = Math.abs(x - this.x) > MOVED
    if (!moved && marks.version === this.version) return
    const oldest = Math.max(0, marks.total - MARKS_KEPT)
    // Marks from an earlier visit may have been overwritten by ones further along the stream.
    const changed: number[] = []
    for (let n = moved ? oldest : Math.max(oldest, this.stamped); n < marks.total; n++) changed.push(...this.stamp(n, x))
    if (changed.length > 0) this.upload(changed)
    this.stamped = marks.total
    if (moved) this.x = x
    if (marks.version !== this.version) this.writeTable()
    this.version = marks.version
  }

  private stamp(n: number, x: number): readonly number[] {
    const slot = n % MARKS_KEPT
    const mark = this.marks.slots[slot]
    return mark && Math.abs(mark.x - x) <= NEAR ? this.stamps.stamp(slot, mark) : []
  }

  /** A few cells go to the graphics card one by one. For many it is quicker to send the whole map. */
  private upload(cells: readonly number[]): void {
    if (cells.length > FEW_CELLS) this.cells.clearUpdateRanges()
    else for (const cell of cells) this.cells.addUpdateRange(cell * 4, 4)
    this.cells.needsUpdate = true
  }

  private writeTable(): void {
    this.marks.slots.forEach((mark, slot) => {
      if (mark) this.numbers.set([
        mark.x, mark.z, Math.cos(mark.yaw), Math.sin(mark.yaw), mark.snow, mark.earth, mark.side === 'right' ? 1 : -1, mark.leaves, mark.mud, mark.on ?? 0, mark.on === null ? 0 : 1, 0,
      ], slot * NUMBERS)
      else this.numbers.fill(0, slot * NUMBERS, (slot + 1) * NUMBERS)
    })
    this.table.needsUpdate = true
  }

  dispose(): void {
    this.cells.dispose()
    this.table.dispose()
  }
}
