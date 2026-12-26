import * as THREE from 'three'
import { terrainHeight, terrainMasks } from '../world/terrain'
import { WORLD } from '../world/stream'
import type { Layout } from '../world/layout'
import { SPECIES } from '../world/treeSkeleton'
import { layerIndex } from './textures'
import { GLSL_BOOT_MARKS } from './bootMarkMap'
import { GLSL_DUG, GLSL_NOISE, patchMaterial } from './shaderKit'

const CHUNK_ROWS = 100
const GROWTH = 1.13
const LARGEST_STEP = 2.6

/** Fine steps in the middle, growing steps outward to the far edges. */
const gridLine = (lo: number, hi: number, farLo: number, farHi: number, cell: number): Float64Array => {
  const inner = Array.from({ length: Math.round((hi - lo) / cell) + 1 }, (_, i) => lo + i * cell)
  const outward = (from: number, to: number, sign: 1 | -1): number[] => {
    const line: number[] = []
    let step = cell
    for (let v = from; sign * (to - v) > 0; ) {
      step = Math.min(step * GROWTH, LARGEST_STEP)
      v += sign * step
      line.push(v)
    }
    return line
  }
  return Float64Array.from([...outward(lo, farLo, -1).reverse(), ...inner, ...outward(hi, farHi, 1)])
}

/** How deep a boot goes in, metres. */
const PRINT_DEPTH = { snow: 0.03, earth: 0.02 } as const

const FRAGMENT_HEAD = /* glsl */ `
varying vec4 vMask;
varying float vShade;
uniform float uTime, uSnow, uWet, uSunPower, uRain;
uniform vec3 uLitterTint;
uniform sampler2DArray uAlbedo, uRelief;
uniform sampler2D uWaterMap;
uniform vec4 uWaterRect;
${GLSL_DUG}
${GLSL_NOISE}
${GLSL_BOOT_MARKS}
struct Ground { vec3 color; vec3 relief; };
Ground groundLayer(vec2 uv, vec2 dx, vec2 dy, float layer){
  return Ground(textureGrad(uAlbedo, vec3(uv, layer), dx, dy).rgb, textureGrad(uRelief, vec3(uv, layer), dx, dy).rgb);
}
// Blend two shifted copies by a slow noise: the photo tile no longer repeats visibly.
Ground scatterLayer(vec2 uv, vec2 dx, vec2 dy, float layer){
  float n = vnoise(uv * 0.72) * 7.0;
  float i = floor(n), f = fract(n);
  Ground a = groundLayer(uv + sin(vec2(3.0, 7.0) * i) * 3.7, dx, dy, layer);
  Ground b = groundLayer(uv + sin(vec2(3.0, 7.0) * (i + 1.0)) * 3.7, dx, dy, layer);
  float t = smoothstep(0.2, 0.8, f + 0.35 * (b.relief.z - a.relief.z));
  return Ground(mix(a.color, b.color, t), mix(a.relief, b.relief, t));
}
`

const SURFACE = /* glsl */ `
  vec3 p = vWorldPos;
  float viewDistance = length(cameraPosition - p);
  // Water above this spot.
  vec2 wuv = vec2((p.z - uWaterRect.y) / uWaterRect.w, (p.x - uWaterRect.x) / uWaterRect.z);
  vec4 water = vec4(0.0);
  if (all(greaterThan(wuv, vec2(0.0))) && all(lessThan(wuv, vec2(1.0)))) water = texture2D(uWaterMap, wuv);
  float depth = water.g > 0.001 ? max(0.0, water.r - p.y) : 0.0;
  float under = smoothstep(0.002, 0.012, depth);
  float damp = smoothstep(0.0, 0.05, water.g);
  // Light bends at the moving surface: shift what is seen of the bed.
  vec2 bend = under * min(depth, 0.25) * 0.35 * vec2(vnoise(p.xz * 9.0 - uTime * 1.3) - 0.5, vnoise(p.zx * 8.0 + uTime * 1.1) - 0.5);
  vec2 g = p.xz + bend;
  vec2 uv = g / 1.55;
  vec2 dx = dFdx(p.xz) / 1.55, dy = dFdy(p.xz) / 1.55;

  float ragged = (fbm(p.xz * 3.0) - 0.47) * 0.9;
  float sand = clamp(vMask.x + ragged * vMask.x * (1.0 - vMask.x) * 3.0, 0.0, 1.0);
  float soil = clamp(vMask.y + ragged * 0.6 * step(0.02, vMask.y), 0.0, 1.0);
  float moss = clamp(vMask.z + ragged * step(0.02, vMask.z), 0.0, 1.0);
  float kind = smoothstep(0.35, 0.65, vMask.w + ragged * 0.6);
  // The masks are stored per vertex: at the foot of a wall sand would run up the bank in spikes.
  vec3 face = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
  float wall = smoothstep(0.86, 0.68, abs(face.y) + ragged * 0.05);
  soil = max(soil, sand * wall);
  sand *= 1.0 - wall;
  // Where somebody dug, the leaves are gone and fresh earth shows.
  float change = dugAt(p.xz);
  float dug = smoothstep(0.006, 0.03, abs(change) + ragged * 0.012);
  sand *= 1.0 - dug * (change > 0.0 ? 1.0 : 0.35);
  soil = max(soil, dug * (1.0 - sand)); moss *= 1.0 - dug;

  Ground litter;
  if (kind < 0.01) litter = scatterLayer(uv, dx, dy, LITTER_A);
  else if (kind > 0.99) litter = scatterLayer(uv, dx, dy, LITTER_B);
  else {
    Ground a = scatterLayer(uv, dx, dy, LITTER_A), b = scatterLayer(uv, dx, dy, LITTER_B);
    litter = Ground(mix(a.color, b.color, kind), mix(a.relief, b.relief, kind));
  }
  litter.color = pow(litter.color, vec3(1.3)) * 1.45 * uLitterTint * (0.8 + 0.42 * fbm(p.xz * 0.35));
  vec3 color = litter.color, relief = litter.relief;
  float rough = 0.86, porous = 0.4;

  if (soil > 0.01) {
    // Steep banks: project the earth from the side, or it would smear down the wall.
    float side = smoothstep(0.75, 0.45, gNormal.y);
    vec2 flatUv = g / 1.3;
    Ground flatSoil = groundLayer(flatUv, dx * 1.2, dy * 1.2, SOIL);
    Ground wallX = groundLayer(p.zy / 1.1, dFdx(p.zy) / 1.1, dFdy(p.zy) / 1.1, SOIL), wallZ = groundLayer(p.xy / 1.1, dFdx(p.xy) / 1.1, dFdy(p.xy) / 1.1, SOIL);
    float alongX = smoothstep(0.35, 0.65, abs(gNormal.x) / (abs(gNormal.x) + abs(gNormal.z) + 0.001));
    Ground wallSoil = Ground(mix(wallZ.color, wallX.color, alongX), mix(wallZ.relief, wallX.relief, alongX));
    vec3 sc = mix(flatSoil.color, wallSoil.color, side), sr = mix(flatSoil.relief, wallSoil.relief, side);
    // Ochre sand layers show in the cut, as at location 1.
    sc = mix(sc, sc * vec3(1.55, 1.25, 0.85), side * smoothstep(0.45, 0.7, vnoise(vec2(p.x * 0.8 + p.z, p.y * 5.0))) * 0.7);
    float t = smoothstep(0.35, 0.65, soil + (sr.z - relief.z) * 0.35);
    color = mix(color, sc, t); relief = mix(relief, sr, t); porous = mix(porous, 0.6, t);
  }
  if (moss > 0.01) {
    Ground m = groundLayer(g / 0.9, dx * 1.7, dy * 1.7, MOSS);
    float t = smoothstep(0.45, 0.7, moss + (m.relief.z - relief.z) * 0.3);
    color = mix(color, m.color * vec3(0.72, 0.68, 0.5), t); relief = mix(relief, m.relief, t); rough = mix(rough, 1.0, t);
  }
  if (sand > 0.01) {
    Ground s = scatterLayer(g / 1.2, dx * 1.3, dy * 1.3, SAND);
    // Pale sand upstream, darker silt and rotting leaves on the floodplain.
    vec3 sc = mix(s.color, s.color * vec3(0.5, 0.46, 0.42), smoothstep(42.0, 56.0, p.x));
    float silt = smoothstep(0.5, 0.66, fbm(p.xz * vec2(1.4, 2.6) + 4.0));
    sc = mix(sc, litter.color * 0.42 + 0.02, silt * mix(0.7, 0.85, smoothstep(42.0, 56.0, p.x)));
    // Ripple marks across the flow.
    float plain = smoothstep(42.0, 56.0, p.x);
    float marks = sin(p.x * 38.0 + fbm(p.xz * 1.9) * 30.0 + sin(p.z * 9.0) * 1.3) * (1.0 - silt) * (1.0 - plain) * smoothstep(0.4, 0.6, vnoise(p.xz * 0.9));
    sc *= 1.0 - 0.22 * smoothstep(0.35, 1.0, marks) * under;
    // Sunken leaves collect where the current is weak.
    sc = mix(sc, litter.color * 0.5, smoothstep(0.52, 0.62, vnoise(p.xz * 3.1) * 0.6 + relief.z * 0.45) * mix(0.5, 0.9, plain));
    float t = smoothstep(0.35, 0.6, sand + (s.relief.z - relief.z) * 0.25);
    color = mix(color, sc, t); relief = mix(relief, vec3(s.relief.xy, 0.6), t); rough = mix(rough, 0.9, t); porous = mix(porous, 0.32, t);
  }

  // Boots leave prints in sand and earth. Leaves and moss are only pressed flat.
  BootMarks trodden = bootMarks(p.xz, max(length(dFdx(p.xz)), length(dFdy(p.xz))));
  float bare = smoothstep(0.35, 0.65, max(sand, soil));
  float pressed = trodden.earth * bare * (1.0 - under), flattened = trodden.leaves * (1.0 - bare) * (1.0 - under);
  vec2 dent = trodden.groundSlope * (1.0 - under);
  relief = mix(relief, vec3(0.5, 0.5, 0.42), max(pressed, flattened) * 0.8);
  float tone = dot(color, vec3(0.33));
  // Smeared smooth on the sole, dark along the walls of the print.
  color = mix(color, vec3(0.056, 0.041, 0.028) + tone * 0.18, pressed * 0.8);
  color = mix(color, vec3(0.05, 0.029, 0.018) + tone * 0.13, min(1.0, flattened * 1.1));
  color *= 1.0 - 0.55 * min(1.0, length(dent) / 90.0);

  float wet = max(max(uWet, damp), under);
  color *= mix(1.0, 1.0 - porous * 0.75, wet);
  rough = mix(rough, 0.36 + 0.3 * (1.0 - relief.z), wet * 0.85);

  // Water gathers in the prints.
  rough = mix(rough, 0.22, pressed * wet * 0.8);

  vec2 slope = (relief.xy * 2.0 - 1.0) * mix(1.25, 0.35, smoothstep(6.0, 34.0, viewDistance)) * (1.0 - 0.6 * under);
  vec3 bumped = normalize(gNormal + vec3(slope.x, 0.0, -slope.y) - vec3(dent.x, 0.0, dent.y) * EARTH_DEPTH);

  float cavity = mix(1.0, 0.55 + 0.6 * relief.z, 0.75);
  color *= mix(1.0, cavity, 0.6);

  // Snow settles on flat ground first and never under water.
  float drift = uSnow * 1.5 - (1.0 - smoothstep(0.45, 0.9, gNormal.y)) * 1.1 - fbm(p.xz * 1.6) * 0.75 - relief.z * 0.22 * (1.0 - uSnow * 0.7);
  float snow = (1.0 - dug * 0.92) * smoothstep(0.02, 0.22, drift) * (1.0 - smoothstep(0.0, 0.006, depth)) * (1.0 - damp * 0.8);
  snow *= 1.0 - 0.85 * trodden.snow * (1.0 - smoothstep(0.25, 0.6, drift));
  float grain = vnoise(p.xz * 60.0) * 0.5 + vnoise(p.xz * 23.0) * 0.5;
  color = mix(color, vec3(0.8, 0.835, 0.89) * (0.92 + 0.1 * grain), snow);
  rough = mix(rough, 0.82, snow);
  vec3 soft = normalize(gNormal + vec3(fbm(p.xz * 7.0) - 0.47, 0.0, fbm(p.zx * 7.0 + 9.0) - 0.47) * 0.35);
  // In thin snow the boot reaches the ground, in deep snow it leaves a bluish hollow.
  float hollow = trodden.snow * snow;
  bumped = normalize(mix(bumped, soft - vec3(trodden.snowSlope.x, 0.0, trodden.snowSlope.y) * SNOW_DEPTH, snow));
  color *= mix(vec3(1.0), vec3(0.66, 0.73, 0.84), hollow);

  if (under > 0.0) {
    color *= mix(vec3(1.0), exp(-depth * vec3(3.2, 3.6, 5.2)), 0.85);
    float c1 = vnoise(p.xz * 11.0 + uTime * 0.9), c2 = vnoise(p.xz * 13.0 - uTime * 0.8);
    color *= 1.0 + pow(1.0 - abs(c1 - c2), 9.0) * 0.55 * uSunPower * smoothstep(0.4, 0.05, depth) * under;
    rough = 1.0;
  }
  sAlbedo = color;
  sRough = rough;
  sNormal = bumped;
  sOcclusion = vShade * mix(cavity, 1.0, 0.45 + 0.55 * snow) * (1.0 - 0.3 * max(hollow, max(pressed, flattened) * 0.6 * (1.0 - snow)));
`

/** Darker ground at the foot of trees and in cuts, computed once per vertex. */
const bakeShade = (xs: Float64Array, zs: Float64Array, heights: Float32Array, layout: Layout): Float32Array => {
  const [nx, nz] = [xs.length, zs.length]
  const shade = new Float32Array(nx * nz).fill(1)
  const nearest = (line: Float64Array, v: number): number => {
    let [lo, hi] = [0, line.length - 1]
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (line[mid]! > v) hi = mid; else lo = mid }
    return lo
  }
  for (const tree of layout.trees) {
    const species = SPECIES[tree.species]!
    const reach = 0.35 + (species.radius + species.footprint) * tree.scale * 2.6
    for (let i = nearest(xs, tree.x - reach * 2); i < nx && xs[i]! < tree.x + reach * 2; i++) {
      for (let k = nearest(zs, tree.z - reach * 2); k < nz && zs[k]! < tree.z + reach * 2; k++) {
        const d = Math.hypot(xs[i]! - tree.x, zs[k]! - tree.z) / reach
        shade[i * nz + k]! *= 1 - 0.55 * Math.exp(-d * d)
      }
    }
  }
  const span = Math.max(2, Math.round(0.5 / WORLD.cell))
  for (let i = span; i < nx - span; i++) for (let k = span; k < nz - span; k++) {
    if (xs[i + span]! - xs[i - span]! > 3 || zs[k + span]! - zs[k - span]! > 3) continue
    const c = i * nz + k
    const around = (heights[c - span]! + heights[c + span]! + heights[c - span * nz]! + heights[c + span * nz]!) / 4
    shade[c]! *= Math.max(0.45, Math.min(1.06, 1 - (around - heights[c]!) * 1.5))
  }
  return shade
}

const makeMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'terrain', {
    vertexHead: `attribute vec4 aMask; attribute float aShade; varying vec4 vMask; varying float vShade;\n${GLSL_DUG}`,
    vertexLocal: 'vMask = aMask; vShade = aShade; transformed.y += dugAt(position.xz);',
    vertexWorld: /* glsl */ `
      vec2 tilt = vec2(dugAt(position.xz + vec2(0.1, 0.0)) - dugAt(position.xz - vec2(0.1, 0.0)), dugAt(position.xz + vec2(0.0, 0.1)) - dugAt(position.xz - vec2(0.0, 0.1))) / 0.2;
      if (dot(tilt, tilt) > 0.0) transformedNormal = (viewMatrix * vec4(normalize(vec3(objectNormal.xz / objectNormal.y - tilt, 1.0).xzy), 0.0)).xyz;`,
    fragmentHead: FRAGMENT_HEAD
      .replace('struct Ground', `#define SNOW_DEPTH ${PRINT_DEPTH.snow}\n#define EARTH_DEPTH ${PRINT_DEPTH.earth}\n#define LITTER_A ${layerIndex('litter_a')}.0\n#define LITTER_B ${layerIndex('litter_b')}.0\n#define SOIL ${layerIndex('soil')}.0\n#define SAND ${layerIndex('sand')}.0\n#define MOSS ${layerIndex('moss')}.0\nstruct Ground`),
    surface: SURFACE,
  })

export const createTerrain = (layout: Layout, cell: number): THREE.Group => {
  const xs = gridLine(WORLD.minX, WORLD.maxX, WORLD.farMinX, WORLD.farMaxX, cell)
  const zs = gridLine(-WORLD.halfZ, WORLD.halfZ, -WORLD.farHalfZ, WORLD.farHalfZ, cell)
  const [nx, nz] = [xs.length, zs.length]
  const heights = new Float32Array(nx * nz)
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) heights[i * nz + k] = terrainHeight(xs[i]!, zs[k]!)
  const shade = bakeShade(xs, zs, heights, layout)
  const material = makeMaterial()
  const depthMaterial = patchMaterial(new THREE.MeshDepthMaterial(), 'terrain-depth', { vertexHead: GLSL_DUG, vertexLocal: 'transformed.y += dugAt(position.xz);' })
  const group = new THREE.Group()
  const indexFor = (rows: number): THREE.BufferAttribute => {
    const index = new Uint32Array((rows - 1) * (nz - 1) * 6)
    let n = 0
    for (let i = 0; i < rows - 1; i++) for (let k = 0; k < nz - 1; k++) {
      const a = i * nz + k
      index.set([a, a + 1, a + nz, a + 1, a + nz + 1, a + nz], n)
      n += 6
    }
    return new THREE.BufferAttribute(index, 1)
  }
  const fullIndex = indexFor(CHUNK_ROWS + 1)
  for (let start = 0; start < nx - 1; start += CHUNK_ROWS) {
    const rows = Math.min(CHUNK_ROWS + 1, nx - start)
    const position = new Float32Array(rows * nz * 3)
    const normal = new Float32Array(rows * nz * 3)
    const mask = new Uint8Array(rows * nz * 4)
    const dark = new Float32Array(rows * nz)
    for (let r = 0; r < rows; r++) for (let k = 0; k < nz; k++) {
      const i = start + r
      const c = i * nz + k
      const v = r * nz + k
      const [i0, i1] = [Math.max(0, i - 1), Math.min(nx - 1, i + 1)]
      const [k0, k1] = [Math.max(0, k - 1), Math.min(nz - 1, k + 1)]
      const sx = (heights[i1 * nz + k]! - heights[i0 * nz + k]!) / (xs[i1]! - xs[i0]!)
      const sz = (heights[i * nz + k1]! - heights[i * nz + k0]!) / (zs[k1]! - zs[k0]!)
      const l = Math.hypot(sx, 1, sz)
      position.set([xs[i]!, heights[c]!, zs[k]!], v * 3)
      normal.set([-sx / l, 1 / l, -sz / l], v * 3)
      const m = terrainMasks(xs[i]!, zs[k]!, 1 / l)
      mask.set([m.sand * 255, m.soil * 255, m.moss * 255, m.litter * 255], v * 4)
      dark[v] = shade[c]!
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
    geometry.setAttribute('aMask', new THREE.BufferAttribute(mask, 4, true))
    geometry.setAttribute('aShade', new THREE.BufferAttribute(dark, 1))
    geometry.setIndex(rows === CHUNK_ROWS + 1 ? fullIndex : indexFor(rows))
    geometry.computeBoundingSphere()
    const mesh = new THREE.Mesh(geometry, material)
    mesh.receiveShadow = true
    mesh.castShadow = true
    mesh.customDepthMaterial = depthMaterial
    group.add(mesh)
  }
  return group
}
