import * as THREE from 'three'
import { GLSL_BOOT_MARKS } from './bootMarkMap'
import { GLSL_UNDER_LEAVES } from './litterMap'
import { layerIndex } from './textures'
import { GLSL_DUG, GLSL_NOISE, patchMaterial } from './shaderKit'
import { GLSL_SPILLED, SOAK } from './wetMap'

/** How deep a boot goes in, metres. */
const PRINT_DEPTH = { snow: 0.03, earth: 0.02 } as const
/**
 * Water that splashed onto the ground, by the millimetres of film that lie there: between `shine` it glistens.
 * Water on top of the ground is darker than ground that is merely damp, by the share `dark`, and `deep` of it
 * loses its pale tones altogether: bleached leaves turn brown when they are wet.
 */
const SPILL = { shine: [0.12, 0.4], dark: 0.4, deep: 0.55, rough: 0.2 } as const

/** Texture layers by the names that the shader knows them by. */
const LAYER_NAMES = { LITTER_A: 'litter_a', LITTER_B: 'litter_b', LITTER_C: 'litter_c', SOIL: 'soil', CLAY: 'clay', SAND: 'sand', MOSS: 'moss', MOSS_CUSHION: 'moss_cushion' } as const
const GLSL_LAYERS = Object.entries(LAYER_NAMES).map(([name, layer]) => `#define ${name} ${layerIndex(layer)}.0\n`).join('')

const FRAGMENT_HEAD = /* glsl */ `
varying vec4 vMask;
varying float vShade, vLevel;
uniform float uTime, uSnow, uWet, uSunPower, uRain;
uniform vec3 uLitterTint;
uniform sampler2DArray uAlbedo, uRelief;
uniform sampler2D uWaterMap;
uniform vec4 uWaterRect;
${GLSL_DUG}
${GLSL_NOISE}
${GLSL_BOOT_MARKS}
${GLSL_UNDER_LEAVES}
${GLSL_SPILLED}
// Clay in the damp cut is darker than on the dry photo.
const vec3 CLAY_TINT = vec3(0.62, 0.58, 0.52);
struct Ground { vec3 color; vec3 relief; };
Ground groundLayer(vec2 uv, vec2 dx, vec2 dy, float layer){
  return Ground(textureGrad(uAlbedo, vec3(uv, layer), dx, dy).rgb, textureGrad(uRelief, vec3(uv, layer), dx, dy).rgb);
}
// Blend two shifted copies by a slow noise: the photo tile no longer repeats visibly.
Ground scatterLayer(vec2 uv, vec2 dx, vec2 dy, float layer){
  float n = vnoise(uv * 0.72) * 7.0;
  float i = floor(n), f = fract(n);
  // Both copies are only read near the border between them; whole leaves win there, not a mixture.
  if (f < 0.3 || f > 0.7) return groundLayer(uv + sin(vec2(3.0, 7.0) * (i + step(0.5, f))) * 3.7, dx, dy, layer);
  Ground a = groundLayer(uv + sin(vec2(3.0, 7.0) * i) * 3.7, dx, dy, layer);
  Ground b = groundLayer(uv + sin(vec2(3.0, 7.0) * (i + 1.0)) * 3.7, dx, dy, layer);
  float t = smoothstep(0.42, 0.58, f + 0.3 * (b.relief.z - a.relief.z));
  return Ground(mix(a.color, b.color, t), mix(a.relief, b.relief, t));
}
`

const SURFACE = /* glsl */ `
  vec3 p = vWorldPos;
  float viewDistance = length(cameraPosition - p);
  // Water above this spot.
  vec2 wuv = vec2((p.z - uWaterRect.y) / uWaterRect.w, (p.x - uWaterRect.x) / uWaterRect.z);
  vec4 water = vec4(0.0);
  if (all(greaterThan(wuv, vec2(0.0))) && all(lessThan(wuv, vec2(1.0)))) water = smoothTexel(uWaterMap, wuv);
  float depth = water.g > 0.001 ? max(0.0, water.r - p.y) : 0.0;
  float under = smoothstep(0.002, 0.012, depth);
  float damp = smoothstep(0.0, 0.05, water.g);
  // Light bends at the moving surface: shift what is seen of the bed.
  vec2 bend = vec2(0.0);
  if (under > 0.0) bend = under * min(depth, 0.25) * 0.35 * vec2(vnoise(p.xz * 9.0 - uTime * 1.3) - 0.5, vnoise(p.zx * 8.0 + uTime * 1.1) - 0.5);
  vec2 g = p.xz + bend;
  vec2 uv = g / 1.55;
  vec3 px = dFdx(vFromEye), py = dFdy(vFromEye);
  vec2 dx = px.xz / 1.55, dy = py.xz / 1.55;

  float ragged = (fbm(p.xz * 3.0) - 0.47) * 0.9;
  float silty = fbm(p.xz * vec2(1.4, 2.6) + 4.0), wavy = fbm(p.xz * 1.9), broad = fbm(p.xz * 0.35);
  float sand = clamp(vMask.x + ragged * vMask.x * (1.0 - vMask.x) * 3.0, 0.0, 1.0);
  float soil = clamp(vMask.y + ragged * 0.6 * step(0.02, vMask.y), 0.0, 1.0);
  float moss = clamp(vMask.z + ragged * step(0.02, vMask.z), 0.0, 1.0);
  float kind = smoothstep(0.35, 0.65, vMask.w + ragged * 0.6);
  // The masks are stored per vertex: at the foot of a wall sand would run up the bank in spikes.
  vec3 face = normalize(cross(px, py));
  float wall = smoothstep(0.86, 0.68, abs(face.y) + ragged * 0.05);
  soil = max(soil, sand * wall);
  sand *= 1.0 - wall;
  // Where somebody dug, the leaves are gone and fresh earth shows.
  float change = dugAt(p.xz);
  float dug = smoothstep(0.006, 0.03, abs(change) + ragged * 0.012);
  sand *= 1.0 - dug * (change > 0.0 ? 1.0 : 0.35);
  soil = max(soil, dug * (1.0 - sand)); moss *= 1.0 - dug;

  // Snow settles on flat ground first and never under water.
  float lying = -1.0;
  // None falls on the floor of the tower.
  float open = snowReaches(p);
  if (uSnow > 0.0) {
    float steep = 1.0 - smoothstep(0.5, 0.92, vLevel);
    // On a bank it clings to ledges and clumps of earth.
    vec2 bank = vec2(p.x + p.z, p.y * 1.6 + (p.x - p.z) * 0.3);
    float clumps = steep * (1.0 - steep) * 4.0 * (vnoise(bank * 5.0) + vnoise(bank * 13.0) * 0.8 + vnoise(bank * 31.0) * 0.5 - 1.15);
    lying = uSnow * 1.5 - steep * 1.25 + clumps * 0.55 - fbm(p.xz * 1.6) * 0.75;
  }
  float bumpy = 0.22 * (1.0 - uSnow * 0.7);
  BootMarks trodden = bootMarks(p.xz, max(length(px.xz), length(py.xz)));
  // Boots reach the ground through thin snow.
  bool buried = open > 0.99 && lying - bumpy > (trodden.snow > 0.0 ? 0.6 : 0.22) && dug == 0.0 && damp == 0.0 && depth == 0.0;

  vec3 color = vec3(0.0), relief = vec3(0.5);
  float rough = 0.86, porous = 0.4;
  // Under closed snow nothing of the ground can be seen.
  if (!buried) {
    Ground litter;
    if (kind < 0.01) litter = scatterLayer(uv, dx, dy, LITTER_A);
    else if (kind > 0.99) litter = scatterLayer(uv, dx, dy, LITTER_B);
    else {
      Ground a = scatterLayer(uv, dx, dy, LITTER_A), b = scatterLayer(uv, dx, dy, LITTER_B);
      litter = Ground(mix(a.color, b.color, kind), mix(a.relief, b.relief, kind));
    }
    // Below old oaks lies their pale, lobed litter, in patches as wide as a crown.
    float oak = smoothstep(0.55, 0.63, vnoise(p.xz * 0.21 + 7.0) + ragged * 0.12);
    if (oak > 0.01 && max(soil, moss) < 0.99) {
      Ground c = scatterLayer(uv, dx, dy, LITTER_C);
      float t = smoothstep(0.3, 0.7, oak + (c.relief.z - litter.relief.z) * 0.3);
      litter = Ground(mix(litter.color, c.color, t), mix(litter.relief, c.relief, t));
    }
    litter.color = pow(litter.color, vec3(1.3)) * 1.45 * uLitterTint * (0.8 + 0.42 * broad);
    // What deep leaves cover is old, dark and damp.
    litter.color *= mix(vec3(1.0), vec3(0.4, 0.34, 0.3), underLeaves(p.xz));
    color = litter.color; relief = litter.relief;

    if (soil > 0.01) {
      // Steep banks: project the earth from the side, or it would smear down the wall.
      float side = smoothstep(0.75, 0.45, gNormal.y);
      float alongX = side * smoothstep(0.35, 0.65, abs(gNormal.x) / (abs(gNormal.x) + abs(gNormal.z) + 0.001));
      vec3 sc = vec3(0.0), sr = vec3(0.0);
      if (side < 1.0) { Ground s = groundLayer(g / 1.3, dx * 1.2, dy * 1.2, SOIL); sc += s.color * (1.0 - side); sr += s.relief * (1.0 - side); }
      if (alongX > 0.0) { Ground s = groundLayer(p.zy / 1.1, px.zy / 1.1, py.zy / 1.1, SOIL); sc += s.color * alongX; sr += s.relief * alongX; }
      if (side > alongX) { Ground s = groundLayer(p.xy / 1.1, px.xy / 1.1, py.xy / 1.1, SOIL); sc += s.color * (side - alongX); sr += s.relief * (side - alongX); }
      // Ochre clay shows in layers of the cut, as at location 1.
      float ochre = side * smoothstep(0.45, 0.7, vnoise(vec2(p.x * 0.8 + p.z, p.y * 5.0))) * 0.75;
      if (ochre > 0.01) {
        vec3 cc = vec3(0.0), cr = vec3(0.0);
        float turned = alongX / side;
        if (turned > 0.0) { Ground s = groundLayer(p.zy / 1.1, px.zy / 1.1, py.zy / 1.1, CLAY); cc += s.color * turned; cr += s.relief * turned; }
        if (turned < 1.0) { Ground s = groundLayer(p.xy / 1.1, px.xy / 1.1, py.xy / 1.1, CLAY); cc += s.color * (1.0 - turned); cr += s.relief * (1.0 - turned); }
        sc = mix(sc, cc * CLAY_TINT, ochre); sr = mix(sr, cr, ochre);
      }
      float t = smoothstep(0.35, 0.65, soil + (sr.z - relief.z) * 0.35);
      color = mix(color, sc, t); relief = mix(relief, sr, t); porous = mix(porous, 0.6, t);
    }
    if (moss > 0.01) {
      // Low moss and thick cushions take turns.
      float cushion = smoothstep(0.44, 0.56, vnoise(p.xz * 0.8 + 31.0) + ragged * 0.25);
      Ground m = Ground(vec3(0.0), vec3(0.0));
      if (cushion < 1.0) { Ground s = groundLayer(g / 0.9, dx * 1.7, dy * 1.7, MOSS); m.color += s.color * (1.0 - cushion); m.relief += s.relief * (1.0 - cushion); }
      if (cushion > 0.0) { Ground s = groundLayer(g / 0.9, dx * 1.7, dy * 1.7, MOSS_CUSHION); m.color += s.color * cushion; m.relief += s.relief * cushion; }
      float t = smoothstep(0.45, 0.7, moss + (m.relief.z - relief.z) * 0.3);
      color = mix(color, m.color * vec3(0.72, 0.68, 0.5), t); relief = mix(relief, m.relief, t); rough = mix(rough, 1.0, t);
    }
    if (sand > 0.01) {
      Ground s = scatterLayer(g / 1.2, dx * 1.3, dy * 1.3, SAND);
      // Pale sand upstream, darker silt and rotting leaves on the floodplain.
      vec3 sc = mix(s.color, s.color * vec3(0.5, 0.46, 0.42), smoothstep(42.0, 56.0, p.x));
      float silt = smoothstep(0.5, 0.66, silty);
      sc = mix(sc, litter.color * 0.42 + 0.02, silt * mix(0.7, 0.85, smoothstep(42.0, 56.0, p.x)));
      // Ripple marks across the flow.
      float plain = smoothstep(42.0, 56.0, p.x);
      float marks = sin(p.x * 38.0 + wavy * 30.0 + sin(p.z * 9.0) * 1.3) * (1.0 - silt) * (1.0 - plain) * smoothstep(0.4, 0.6, vnoise(p.xz * 0.9));
      sc *= 1.0 - 0.22 * smoothstep(0.35, 1.0, marks) * under;
      // Sunken leaves collect where the current is weak.
      sc = mix(sc, litter.color * 0.5, smoothstep(0.52, 0.62, vnoise(p.xz * 3.1) * 0.6 + relief.z * 0.45) * mix(0.5, 0.9, plain));
      float t = smoothstep(0.35, 0.6, sand + (s.relief.z - relief.z) * 0.25);
      color = mix(color, sc, t); relief = mix(relief, vec3(s.relief.xy, 0.6), t); rough = mix(rough, 0.9, t); porous = mix(porous, 0.32, t);
    }
  }

  // Boots leave prints in sand and earth. Leaves and moss are only pressed flat.
  float bare = smoothstep(0.35, 0.65, max(sand, soil));
  float pressed = trodden.earth * bare * (1.0 - under), flattened = trodden.leaves * (1.0 - bare) * (1.0 - under);
  vec2 dent = trodden.groundSlope * (1.0 - under);
  relief = mix(relief, vec3(0.5, 0.5, 0.42), max(pressed, flattened) * 0.8);
  float tone = dot(color, vec3(0.33));
  // Smeared smooth on the sole, dark along the walls of the print.
  color = mix(color, vec3(0.056, 0.041, 0.028) + tone * 0.18, pressed * 0.8);
  color = mix(color, vec3(0.05, 0.029, 0.018) + tone * 0.13, min(1.0, flattened * 1.1));
  color *= 1.0 - 0.55 * min(1.0, length(dent) / 90.0);

  // Water that splashed out of the stream: each mark is thin at its rim, and ragged like the ground it lies on.
  float spill = spilledAt(p.xz), spilled = 0.0, glisten = 0.0;
  if (spill > 0.0) {
    spill -= SPILL_RAGGED * vnoise(p.xz * SPILL_GRAIN);
    spilled = smoothstep(0.0, SPILL_SOAKED, spill) * (1.0 - under);
    glisten = smoothstep(SPILL_SHINE, spill) * (1.0 - under);
  }
  float wet = max(max(uWet, damp), max(under, spilled));
  color = mix(color, color * color, SPILL_DEEP * spilled);
  color *= mix(1.0, 1.0 - porous * 0.75, wet) * (1.0 - SPILL_DARK * spilled);
  rough = mix(rough, 0.36 + 0.3 * (1.0 - relief.z), wet * 0.85);
  rough = mix(rough, SPILL_ROUGH, glisten * 0.85);

  // Water gathers in the prints.
  rough = mix(rough, 0.22, pressed * wet * 0.8);

  vec2 slope = (relief.xy * 2.0 - 1.0) * mix(1.25, 0.35, smoothstep(6.0, 34.0, viewDistance)) * (1.0 - 0.6 * under);
  vec3 bumped = normalize(gNormal + vec3(slope.x, 0.0, -slope.y) - vec3(dent.x, 0.0, dent.y) * EARTH_DEPTH);

  float cavity = mix(1.0, 0.55 + 0.6 * relief.z, 0.75);
  color *= mix(1.0, cavity, 0.6);

  float snow = 0.0, hollow = 0.0;
  if (uSnow > 0.0) {
    float drift = lying - relief.z * bumpy;
    snow = open * (1.0 - dug * 0.92) * smoothstep(0.02, 0.22, drift) * (1.0 - smoothstep(0.0, 0.006, depth)) * (1.0 - damp * 0.8);
    snow *= 1.0 - 0.85 * trodden.snow * (1.0 - smoothstep(0.25, 0.6, drift));
    float grain = vnoise(p.xz * 60.0) * 0.5 + vnoise(p.xz * 23.0) * 0.5;
    color = mix(color, vec3(0.8, 0.835, 0.89) * (0.92 + 0.1 * grain), snow);
    rough = mix(rough, 0.82, snow);
    vec3 soft = normalize(gNormal + vec3(fbm(p.xz * 7.0) - 0.47, 0.0, fbm(p.zx * 7.0 + 9.0) - 0.47) * 0.35);
    // In thin snow the boot reaches the ground, in deep snow it leaves a bluish hollow.
    hollow = trodden.snow * snow;
    bumped = normalize(mix(bumped, soft - vec3(trodden.snowSlope.x, 0.0, trodden.snowSlope.y) * SNOW_DEPTH, snow));
    color *= mix(vec3(1.0), vec3(0.66, 0.73, 0.84), hollow);
    // Water makes snow grey and glassy.
    color *= mix(vec3(1.0), vec3(0.6, 0.67, 0.78), spilled * snow);
    rough = mix(rough, 0.4, spilled * snow);
  }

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

export const createTerrainMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'terrain', {
    vertexHead: `attribute vec4 aMask; attribute float aShade, aLevel; varying vec4 vMask; varying float vShade, vLevel;\n${GLSL_DUG}`,
    vertexLocal: 'vMask = aMask; vShade = aShade; vLevel = aLevel; transformed.y += dugAt(position.xz);',
    vertexWorld: /* glsl */ `
      vec2 tilt = vec2(dugAt(position.xz + vec2(0.1, 0.0)) - dugAt(position.xz - vec2(0.1, 0.0)), dugAt(position.xz + vec2(0.0, 0.1)) - dugAt(position.xz - vec2(0.0, 0.1))) / 0.2;
      if (dot(tilt, tilt) > 0.0) transformedNormal = (viewMatrix * vec4(normalize(vec3(objectNormal.xz / objectNormal.y - tilt, 1.0).xzy), 0.0)).xyz;`,
    fragmentHead: FRAGMENT_HEAD
      .replace('struct Ground', `#define SNOW_DEPTH ${PRINT_DEPTH.snow}\n#define EARTH_DEPTH ${PRINT_DEPTH.earth}\n#define SPILL_SOAKED ${SOAK.soaked}\n#define SPILL_RAGGED ${SOAK.ragged}\n#define SPILL_GRAIN ${SOAK.grain.toFixed(1)}\n#define SPILL_SHINE ${SPILL.shine[0]}, ${SPILL.shine[1]}\n#define SPILL_DARK ${SPILL.dark}\n#define SPILL_DEEP ${SPILL.deep}\n#define SPILL_ROUGH ${SPILL.rough}\n${GLSL_LAYERS}struct Ground`),
    surface: SURFACE,
  })

/** The same ground, seen from the sun. */
export const createTerrainDepthMaterial = (): THREE.MeshDepthMaterial =>
  patchMaterial(new THREE.MeshDepthMaterial(), 'terrain-depth', { vertexHead: GLSL_DUG, vertexLocal: 'transformed.y += dugAt(position.xz);' })
