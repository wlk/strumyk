import * as THREE from 'three'
import { GLSL_NOISE, patchMaterial } from '../shaderKit'
import { GLSL_COVER, GLSL_SKIN, glslLayers } from '../surfaceShader'

/** Metres that one picture of dry and of wet soil covers, as on the ground. */
const TILES = { soil: 0.8, humus: 0.8, wet: 0.95 } as const

/** Soil that somebody threw on wood: like the heaps on the ground, in the rain dark and shiny, and in winter with snow on top. */
export const createMudMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'mud', {
    fragmentHead: /* glsl */ `
      uniform float uWet, uSnow;
      ${glslLayers({ SOIL: 'soil', HUMUS: 'humus', MIRE: 'mire' })}
      ${GLSL_SKIN}
      ${GLSL_COVER}
      ${GLSL_NOISE}`,
    surface: /* glsl */ `
      vec3 facing = normalize(gNormal);
      // Far from zero the places are too coarse to choose the right level of detail, but the way from the eye is not.
      vec3 dx = dFdx(vFromEye), dy = dFdy(vFromEye);
      Cover dry = coverAt(vWorldPos / ${TILES.soil.toFixed(2)}, dx / ${TILES.soil.toFixed(2)}, dy / ${TILES.soil.toFixed(2)}, facing, SOIL);
      Cover dark = coverAt(vWorldPos / ${TILES.humus.toFixed(2)}, dx / ${TILES.humus.toFixed(2)}, dy / ${TILES.humus.toFixed(2)}, facing, HUMUS);
      Cover wet = coverAt(vWorldPos / ${TILES.wet.toFixed(2)}, dx / ${TILES.wet.toFixed(2)}, dy / ${TILES.wet.toFixed(2)}, facing, MIRE);
      // Black earth from the top and brown soil from below, as the shovel mixed them.
      float mixed = smoothstep(0.35, 0.65, vnoise(vec2(vWorldPos.x - vWorldPos.y, vWorldPos.z + vWorldPos.y) * 3.0) * 0.7 + dark.height * 0.3);
      dry = Cover(mix(dry.color, dark.color, mixed), mix(dry.height, dark.height, mixed), mix(dry.lean, dark.lean, mixed));
      // Water runs down over it and gathers in patches.
      float patches = vnoise(vec2(vWorldPos.x + vWorldPos.z, vWorldPos.y * 0.6 - vWorldPos.z) * 5.0);
      float soaked = smoothstep(0.35, 0.8, uWet * 0.75 + patches * 0.45);
      vec3 color = mix(dry.color, wet.color * 0.9, soaked * 0.6) * mix(1.0, 0.72, uWet);
      float height = mix(dry.height, wet.height, soaked * 0.6);
      color *= 0.72 + 0.42 * height;
      sNormal = normalize(gNormal + mix(dry.lean, wet.lean, soaked * 0.6));
      sRough = mix(0.95, 0.5 + 0.3 * height, soaked * uWet);
      float snow = smoothstep(0.35, 0.75, gNormal.y + (vnoise(vWorldPos.xz * 20.0) + vnoise(vWorldPos.zx * 47.0) - 1.0) * 0.35) * smoothstep(0.1, 0.5, uSnow);
      sAlbedo = mix(color, vec3(0.83, 0.86, 0.91), snow);
      sRough = mix(sRough, 0.85, snow);
      sOcclusion = 0.6 + 0.4 * smoothstep(-0.8, 0.4, gNormal.y);`,
  })
