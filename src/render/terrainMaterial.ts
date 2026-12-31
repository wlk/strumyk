import * as THREE from 'three'
import { GLSL_BOOT_MARKS } from './bootMarkMap'
import { GLSL_DUG_EARTH, GLSL_PIT } from './dugShader'
import { float } from './glsl'
import { GLSL_GROUND } from './groundShader'
import { GLSL_FLOOR } from './leafShader'
import { GLSL_UNDER_LEAVES } from './litterMap'
import { GLSL_DUG, GLSL_MUD, GLSL_NOISE, patchMaterial } from './shaderKit'
import { GLSL_TRACKS } from './trackMap'
import { SHALLOW_MUD } from '../world/terrain'
import { GLSL_SPILLED, SOAK } from './wetMap'

/** The relief of the ground gets flatter with the distance, metres and what is left of it, and ends softly where the pictures of it are not read any more. */
const RELIEF = { from: 6, to: 34, left: 0.35, fades: 9, ends: 45 } as const

/** How deep a boot goes in, metres. */
const PRINT_DEPTH = { snow: 0.03, earth: 0.02 } as const
/**
 * Water that splashed onto the ground, by the millimetres of film that lie there: between `shine` it glistens.
 * Water on top of the ground is darker than ground that is merely damp, by the share `dark`, and `deep` of it
 * loses its pale tones altogether: bleached leaves turn brown when they are wet.
 */
const SPILL = { shine: [0.12, 0.4], dark: 0.4, deep: 0.55, rough: 0.2 } as const

/**
 * Deep mud: how much deeper prints are than in earth, how much its clods stand out, how smooth the film of water on it is, and
 * the water in its hollows. That stands up to a height of the picture between `pools`, differently from place to place (`size`,
 * metres), and is so dark and so smooth, and in a print of the colour `murky` (linear). Between the two amounts of ice in `frost`
 * the mud becomes hard and dull, and the water in it `milky` and rougher.
 */
const MIRE = {
  print: 2.6, pools: [0.14, 0.58], size: 0.8, dark: 0.4, rough: 0.07, film: 0.34, relief: 1.6, murky: [0.088, 0.07, 0.05],
  frost: [0.02, 0.3], milky: [0.3, 0.33, 0.36], frozen: 0.32,
} as const

const CONSTANTS = Object.entries({
  RELIEF_SPAN: [RELIEF.from, RELIEF.to].map(float).join(), RELIEF_LEFT: RELIEF.left, RELIEF_FADES: float(RELIEF.fades), RELIEF_ENDS: float(RELIEF.ends),
  SNOW_DEPTH: PRINT_DEPTH.snow, EARTH_DEPTH: PRINT_DEPTH.earth, SPILL_SOAKED: SOAK.soaked, SPILL_RAGGED: SOAK.ragged, SPILL_GRAIN: float(SOAK.grain),
  SHALLOW_MUD, MIRE_PRINT: MIRE.print, MIRE_POOLS: MIRE.pools.join(), MIRE_SIZE: MIRE.size, MIRE_DARK: MIRE.dark, MIRE_ROUGH: MIRE.rough, MIRE_FILM: MIRE.film, MIRE_RELIEF: MIRE.relief, MIRE_MURKY: MIRE.murky.join(),
  MIRE_FROST: MIRE.frost.join(), MIRE_MILKY: MIRE.milky.join(), MIRE_FROZEN: MIRE.frozen,
  TRACK_DEPTH: PRINT_DEPTH.earth * MIRE.print,
  SPILL_SHINE: SPILL.shine.join(), SPILL_DARK: SPILL.dark, SPILL_DEEP: SPILL.deep, SPILL_ROUGH: SPILL.rough,
}).map(([name, value]) => `#define ${name} ${value}\n`).join('')

/**
 * Taken where the triangle covers the pixel. In the middle of a pixel at the edge of a hill they would be guessed far beyond the
 * triangle, and a shade of 20 instead of 1 is a white spark.
 */
const VARYINGS = 'centroid varying vec4 vMask, vCover; centroid varying float vShade, vLevel, vLitter; centroid varying vec2 vTilt;'

const FRAGMENT_HEAD = /* glsl */ `
${VARYINGS}
uniform float uTime, uSnow, uWet, uSunPower, uRain, uHerbs, uIce;
uniform vec3 uLitterTint;
uniform sampler2D uWaterMap;
uniform vec4 uWaterRect;
${CONSTANTS}${GLSL_MUD}${GLSL_DUG}
${GLSL_NOISE}
${GLSL_BOOT_MARKS}
${GLSL_FLOOR}
${GLSL_UNDER_LEAVES}
${GLSL_SPILLED}
${GLSL_GROUND}
${GLSL_TRACKS}
${GLSL_PIT}${GLSL_DUG_EARTH}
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
  vec3 px = dFdx(vFromEye), py = dFdy(vFromEye);
  // The net of the ground is too coarse for what a shovel does.
  float change = dugAt(p.xz);
  Pit pit = Pit(vec2(0.0), 0.0);
  if (change != 0.0 || dot(vTilt, vTilt) > 0.0) {
    pit = pitAt(p.xz, change);
    gNormal = leaning(gNormal, vTilt, pit.slope);
  }
  Spot spot = Spot(p + vec3(bend.x, 0.0, bend.y), px, py, viewDistance > RELIEF_ENDS);

  float ragged = (fbm(p.xz * 3.0) - 0.47) * 0.9;
  float silty = fbm(p.xz * vec2(1.1, 2.4) + 4.0), broad = patchy(p.xz);
  float sand = clamp(vMask.x + ragged * vMask.x * (1.0 - vMask.x) * 3.0, 0.0, 1.0);
  float soil = clamp(vMask.y + ragged * 0.6 * step(0.02, vMask.y), 0.0, 1.0);
  float moss = clamp(vMask.z + ragged * step(0.02, vMask.z), 0.0, 1.0);
  // Between the smooth net and its flat triangles: at the foot of a wall each of them alone is wrong, and leaves were drawn out to streaks there.
  vec3 face = normalize(cross(px, py));
  vec3 look = normalize(gNormal + (face.y < 0.0 ? -face : face));
  // Leaves slide off steep ground, and here and there some of them hold on. On long slopes they do so in patches.
  float hold = ragged * 0.1 + (vnoise(p.xz * 1.9 + p.y) - 0.5) * 0.1;
  if (look.y < 0.9) hold += (vnoise(p.xz * 0.42 + p.y * 0.2 + 30.0) - 0.5) * 0.22;
  float cut = 1.0 - smoothstep(0.64, 0.76, min(look.y, abs(face.y) + 0.1) + hold);
  bool isCut = cut > min(0.5, soil);
  soil = max(soil, cut);
  // The masks are stored per vertex: at the foot of a wall sand would run up the bank in spikes.
  float wall = max(cut, 1.0 - smoothstep(0.68, 0.86, abs(face.y) + ragged * 0.05));
  soil = max(soil, sand * wall);
  sand *= 1.0 - wall;
  moss *= 1.0 - 0.6 * cut;
  // Where somebody dug, the leaves are gone and fresh earth shows.
  float dug = change == 0.0 ? 0.0 : dugShare(p.xz, change, ragged);
  // Mud that lies there is mixed into it.
  float mud = min(1.0, vCover.x / SHALLOW_MUD), deep = smoothstep(SHALLOW_MUD, 1.0, vCover.x) * (1.0 - dug);
  sand *= 1.0 - dug * (change > 0.0 ? 1.0 : 0.35);
  soil = max(soil, dug * (1.0 - sand)); moss *= 1.0 - dug;

  // Snow settles on flat ground first and never under water.
  float lying = -1.0;
  // None falls on the floor of the tower.
  float open = snowReaches(p);
  if (uSnow > 0.0) {
    float steep = 1.0 - smoothstep(0.5, 0.92, min(vLevel, abs(face.y) + 0.1));
    // On a bank it clings to ledges and clumps of earth.
    vec2 bank = vec2(p.x + p.z, p.y * 1.6 + (p.x - p.z) * 0.3);
    float clumps = steep * (1.0 - steep) * 4.0 * (vnoise(bank * 5.0) + vnoise(bank * 13.0) * 0.8 + vnoise(bank * 31.0) * 0.5 - 1.15);
    lying = uSnow * 1.5 - steep * 1.25 + clumps * 0.55 - fbm(p.xz * 1.6) * 0.75;
  }
  float bumpy = 0.22 * (1.0 - uSnow * 0.7);
  BootMarks trodden = bootMarks(p.xz, max(length(px.xz), length(py.xz)));
  // Animals leave prints only in deep mud.
  vec4 wild = deep > 0.0 ? addTracks(trodden, p.xz, px.xz, py.xz, vFromEye, deep) : vec4(0.0);
  // Boots reach the ground through thin snow.
  bool buried = open > 0.99 && lying - bumpy > (trodden.snow > 0.0 ? 0.6 : 0.22) && dug == 0.0 && damp == 0.0 && depth == 0.0;

  Soil top = Soil(vec3(0.0), 0.5, vec3(0.0));
  float rough = 0.86, porous = 0.4;
  // Under closed snow nothing of the ground can be seen.
  if (!buried) {
    float bare = max(soil, max(moss, sand));
    if (bare < 0.99) {
      // Trees nearby decide on the kind, and here and there the wind. In hollows and by the water old leaves rot.
      float kind = vMask.w + (vnoise(p.xz * 0.55 + 7.0) - 0.5) * 0.7 + ragged * 0.35;
      float rotten = vnoise(p.xz * 0.38 + 51.0) * 0.55 + (0.5 - vCover.w) * 0.7 + mud * 0.4 + ragged * 0.3;
      // What deep leaves cover is old, dark and damp.
      float away = leavesAway(p.xz);
      vec3 below = mix(vec3(1.0), vec3(0.4, 0.34, 0.3), underLeaves(away < 1.0 ? mix(looseAt(p.xz), vLitter, away) : vLitter));
      top = litterAt(spot, kind, rotten, away * coveredBy(vLitter), leavesThere(), below);
      top.color *= uLitterTint * broad;
    }
    if (soil > 0.01) {
      Soil earth;
      if (dug > 0.0) earth = dugEarthAt(spot, gNormal, change, ragged);
      else if (isCut) earth = cutAt(spot, look, vCover.w);
      else earth = earthAt(spot, mud, deep, vCover.y, ragged);
      float t = covering(soil, top, earth);
      top = mixSoils(top, earth, t); porous = mix(porous, 0.6, t);
    }
    if (moss > 0.01) {
      Soil green = greenAt(spot, vCover.z, ragged);
      float t = covering(moss, top, green);
      top = mixSoils(top, green, t); rough = mix(rough, 1.0, t);
    }
    if (sand > 0.01) {
      Soil bed = bedAt(spot, mud + (silty - 0.47) * 1.3 + ragged * 0.3);
      float t = covering(sand, top, bed);
      top = mixSoils(top, bed, t); rough = mix(rough, 0.9, t); porous = mix(porous, 0.32, t);
    }
  }
  vec3 color = top.color;

  // Boots leave prints in sand and earth. Leaves and moss are only pressed flat.
  float bare = smoothstep(0.35, 0.65, max(sand, soil));
  float pressed = trodden.earth * bare * (1.0 - under), flattened = trodden.leaves * (1.0 - bare) * (1.0 - under);
  vec2 dent = trodden.groundSlope * (1.0 - under);
  top.height = mix(top.height, 0.42, max(pressed, flattened) * 0.8);
  top.lean *= 1.0 - max(pressed, flattened) * 0.8;
  float tone = dot(color, vec3(0.33));
  // Smeared smooth on the sole, dark along the walls of the print.
  color = mix(color, vec3(0.056, 0.041, 0.028) + tone * 0.18, pressed * 0.8);
  color = mix(color, vec3(0.05, 0.029, 0.018) + tone * 0.13, min(1.0, flattened * 1.1));
  color *= 1.0 - 0.55 * min(1.0, length(dent) / 90.0);
  if (deep > 0.0) kneaded(wild, top, color);
  // What came off a muddy boot lies on top.
  float brought = trodden.mud * (1.0 - under);
  color = mix(color, MUD_COLOR * (0.8 + 0.5 * tone), brought * 0.85);
  top.lean *= 1.0 - 0.6 * brought;

  // Water that splashed out of the stream: each mark is thin at its rim, and ragged like the ground it lies on.
  float spill = spilledAt(p.xz), spilled = 0.0, glisten = 0.0;
  if (spill > 0.0) {
    spill -= SPILL_RAGGED * vnoise(p.xz * SPILL_GRAIN);
    spilled = smoothstep(0.0, SPILL_SOAKED, spill) * (1.0 - under);
    glisten = smoothstep(SPILL_SHINE, spill) * (1.0 - under);
  }
  float thawed = 1.0 - smoothstep(MIRE_FROST, uIce);
  float wet = max(max(max(uWet, damp), deep * thawed), max(under, spilled));
  color = mix(color, color * color, SPILL_DEEP * spilled);
  color *= mix(1.0, 1.0 - porous * 0.75, wet) * (1.0 - SPILL_DARK * spilled);
  rough = mix(rough, 0.36 + 0.3 * (1.0 - top.height), wet * 0.85);
  rough = mix(rough, SPILL_ROUGH, glisten * 0.85);

  // Water gathers in the prints.
  rough = mix(rough, 0.22, pressed * wet * 0.8);

  vec3 lean = top.lean * mix(1.0, RELIEF_LEFT, smoothstep(RELIEF_SPAN, viewDistance)) * (1.0 - smoothstep(RELIEF_ENDS - RELIEF_FADES, RELIEF_ENDS, viewDistance)) * (1.0 - 0.6 * under);
  vec3 bumped = normalize(gNormal + lean * mix(1.0, MIRE_RELIEF, deep) - vec3(dent.x, 0.0, dent.y) * EARTH_DEPTH * mix(1.0, MIRE_PRINT, deep));

  // Deep mud never dries, it only freezes: a film of water on it shines, and in its hollows and in the prints water stands.
  if (deep > 0.0 && under < 1.0) {
    float brim = mix(MIRE_POOLS, vnoise(p.xz / MIRE_SIZE)) + pressed * 0.4;
    // The walls of a print stand out of the water in it.
    float pool = deep * (1.0 - under) * (1.0 - smoothstep(-0.05, 0.07, top.height - brim)) * (1.0 - 0.9 * smoothstep(12.0, 45.0, length(dent)));
    // Where animals went, it has had time to rise and to become clear.
    pool = mix(pool * (1.0 - wild.x), deep * (1.0 - under), wild.w);
    // Whoever steps there stirs it up: water in a print is murky, and paler than the mud.
    color = mix(color * (1.0 - MIRE_DARK * pool), vec3(MIRE_MURKY), pool * pressed * (1.0 - wild.x));
    color = mix(color, vec3(MIRE_MILKY), pool * (1.0 - thawed) * 0.5);
    rough = mix(mix(rough, MIRE_FILM + 0.25 * (1.0 - top.height), deep * (1.0 - under) * thawed), mix(MIRE_FROZEN, MIRE_ROUGH, thawed), pool);
    bumped = normalize(mix(bumped, vec3(0.0, 1.0, 0.0), pool * 0.92));
    // Nothing stands above still water, so it sees the whole sky.
    top.height = mix(top.height, 1.0, pool);
  }

  float cavity = mix(1.0, 0.55 + 0.6 * top.height, 0.75);
  color *= mix(1.0, cavity, 0.6);

  float snow = 0.0, hollow = 0.0;
  if (uSnow > 0.0) {
    float drift = lying - top.height * bumpy;
    // None lies on fresh earth. Between the two there is an edge: a veil of snow would look like a smear.
    snow = open * (1.0 - smoothstep(0.4, 0.65, dug)) * smoothstep(0.02, 0.22, drift) * (1.0 - smoothstep(0.0, 0.006, depth)) * (1.0 - damp * 0.8);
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
    color = mix(color, MUD_COLOR * 1.25, brought * snow * 0.9);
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
  sOcclusion = vShade * skyIn(pit) * mix(cavity, 1.0, 0.45 + 0.55 * snow) * (1.0 - 0.3 * max(hollow, max(pressed, flattened) * 0.6 * (1.0 - snow)));
`

export const createTerrainMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'terrain', {
    vertexHead: `attribute vec4 aMask, aCover; attribute float aShade, aLevel, aLitter; ${VARYINGS}\n${GLSL_DUG}`,
    vertexLocal: 'vMask = aMask; vCover = aCover; vShade = aShade; vLevel = aLevel; vLitter = aLitter; transformed.y += dugAt(position.xz);',
    vertexWorld: /* glsl */ `
      vec2 tilt = vec2(dugAt(position.xz + vec2(0.1, 0.0)) - dugAt(position.xz - vec2(0.1, 0.0)), dugAt(position.xz + vec2(0.0, 0.1)) - dugAt(position.xz - vec2(0.0, 0.1))) / 0.2;
      vTilt = tilt;
      if (dot(tilt, tilt) > 0.0) transformedNormal = (viewMatrix * vec4(normalize(vec3(objectNormal.xz / objectNormal.y - tilt, 1.0).xzy), 0.0)).xyz;`,
    fragmentHead: FRAGMENT_HEAD,
    surface: SURFACE,
  })

/** The same ground, seen from the sun. */
export const createTerrainDepthMaterial = (): THREE.MeshDepthMaterial =>
  patchMaterial(new THREE.MeshDepthMaterial(), 'terrain-depth', { vertexHead: GLSL_DUG, vertexLocal: 'transformed.y += dugAt(position.xz);' })
