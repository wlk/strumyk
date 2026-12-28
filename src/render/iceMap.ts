import * as THREE from 'three'
import { LOOSE, PATCHES, type IceSheet } from '../sim/iceSheet'
import type { WaterSim } from '../sim/waterSim'
import { shared } from './shaderKit'

/** Plates of broken ice per metre. */
const PLATES = 6.5
/** Thin and thick ice lie in patches that never move. One texel of their map is this wide, metres: a few for every patch. */
const PATCH_TEXEL = PATCHES.size / 4

/**
 * brokenIce(q, ice, tilt): what is left of the ice at world position q. It breaks in angular plates, and a whole plate
 * holds or gives way: cracks run between them, then dark gaps, then open water. `tilt` is how loose plates lie askew.
 */
export const GLSL_BROKEN_ICE = /* glsl */ `
uniform sampler2D uIceMap, uIcePatches;
uniform vec4 uWaterRect, uIceGrid;
/** How thick the ice is at q next to the ice elsewhere: 0 the thinnest, 1 the thickest. The simulation breaks it by the same patches. */
float icePatch(vec2 q){ return texture2D(uIcePatches, vec2((q.y - uIceGrid.y) / uIceGrid.w, (q.x - uIceGrid.x) / uIceGrid.z)).r; }
float iceDamage(vec2 q){ return texture2D(uIceMap, vec2((q.y - uWaterRect.y) / uWaterRect.w, (q.x - uWaterRect.x) / uWaterRect.z)).r; }
#define PLATES ${PLATES.toFixed(1)}
/** Damage at which a piece gives way: each has its own. */
float looseAt(vec2 piece){ return mix(${LOOSE.from.toFixed(2)}, ${LOOSE.to.toFixed(2)}, hash12(piece + 3.7)); }
struct BrokenIce { float left; float crack; float rim; vec2 tilt; };
BrokenIce brokenIce(vec2 q){
  BrokenIce b = BrokenIce(1.0, 0.0, 0.0, vec2(0.0));
  float here = iceDamage(q);
  if (here <= 0.004) return b;
  // Not quite straight cuts.
  vec2 warp = (vec2(vnoise(q * 2.7), vnoise(q * 2.7 + 31.0)) - 0.5) * 0.07;
  vec2 p = (q + warp) * PLATES, cell = floor(p), f = p - cell;
  float first = 9.0, second = 9.0;
  vec2 own = vec2(0.0), next = vec2(0.0), toOwn = vec2(0.0), toNext = vec2(0.0);
  for (int i = -1; i <= 1; i++) for (int k = -1; k <= 1; k++) {
    vec2 at = vec2(float(i), float(k)), to = at + hash22(cell + at) - f;
    float d = dot(to, to);
    if (d < first) { second = first; next = own; toNext = toOwn; first = d; own = cell + at; toOwn = to; }
    else if (d < second) { second = d; next = cell + at; toNext = to; }
  }
  // Straight distance to the line between the two pieces.
  float border = dot(0.5 * (toOwn + toNext), normalize(toNext - toOwn));
  float hit = iceDamage(q + toOwn / PLATES), beside = iceDamage(q + toNext / PLATES);
  float gone = step(looseAt(own), hit), besideGone = step(looseAt(next), beside);
  // Not every line breaks: the same number for both sides of it.
  float line = hash12(own + next + 0.5);
  float gap = smoothstep(0.25, 0.75, hit) * smoothstep(0.35, 1.0, line) * 0.13;
  b.left = (1.0 - gone) * mix(1.0, smoothstep(gap, gap + 0.03, border), step(0.012, gap));
  b.crack = (1.0 - smoothstep(0.0, 0.05, border)) * smoothstep(0.02, 0.25, hit) * step(0.3, line) * (0.4 + 0.6 * line);
  b.rim = besideGone * (1.0 - smoothstep(0.05, 0.1, border));
  b.tilt = (hash22(own + 9.1) - 0.5) * 0.1 * smoothstep(0.25, 0.6, hit);
  return b;
}
`

/** Where the ice is thin and where thick, for all of the water grid at once. */
const patchesOf = (sheet: IceSheet, { minX, minZ, nx, nz, cell }: WaterSim): { readonly texture: THREE.DataTexture; readonly grid: THREE.Vector4 } => {
  const [columns, rows] = [Math.ceil((nx * cell) / PATCH_TEXEL), Math.ceil((nz * cell) / PATCH_TEXEL)]
  const data = new Uint8Array(columns * rows)
  for (let i = 0; i < columns; i++) for (let k = 0; k < rows; k++) {
    data[i * rows + k] = Math.round(sheet.patchAt(minX + (i + 0.5) * PATCH_TEXEL, minZ + (k + 0.5) * PATCH_TEXEL) * 255)
  }
  const texture = new THREE.DataTexture(data, rows, columns, THREE.RedFormat, THREE.UnsignedByteType)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  return { texture, grid: new THREE.Vector4(minX, minZ, columns * PATCH_TEXEL, rows * PATCH_TEXEL) }
}

/** The holes in the ice as a texture, for the same part of the grid as the water map, and its thin and thick patches. */
export class IceMap {
  private readonly texture: THREE.DataTexture
  private readonly data: Uint8Array<ArrayBuffer>
  private drawn = { version: -1, first: -1 }
  /** For the material that draws the ice: `uIcePatches` and `uIceGrid`, min x, min z, size x, size z. */
  readonly patches: { readonly texture: THREE.DataTexture; readonly grid: THREE.Vector4 }

  constructor(private readonly sheet: IceSheet, water: WaterSim, columns: number, private readonly rows: number) {
    this.patches = patchesOf(sheet, water)
    this.data = new Uint8Array(columns * rows)
    this.texture = new THREE.DataTexture(this.data, rows, columns, THREE.RedFormat, THREE.UnsignedByteType)
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter
    this.texture.unpackAlignment = 1
    this.texture.needsUpdate = true
    shared.uIceMap.value = this.texture
  }

  /** `first` is the first column of the grid that the map shows. */
  update(first: number): void {
    const { sheet, data, rows } = this
    if (this.drawn.version === sheet.version && this.drawn.first === first) return
    this.drawn = { version: sheet.version, first }
    data.fill(0)
    for (const c of sheet.cells) {
      const at = c - first * rows
      if (at >= 0 && at < data.length) data[at] = Math.round(sheet.damage[c]! * 255)
    }
    this.texture.needsUpdate = true
  }

  dispose(): void {
    this.texture.dispose()
    this.patches.texture.dispose()
  }
}
