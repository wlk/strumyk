import * as THREE from 'three'
import { GLSL_NOISE, patchMaterial } from './shaderKit'
import { GLSL_COVER, GLSL_SKIN, glslLayers } from './surfaceShader'

/** Metres of rock that one picture covers: once for what one sees from close by, and once so large that nobody sees it repeat itself. */
const TILES = { close: 0.62, broad: 3.7, moss: 0.55, leaves: 0.7 } as const
const f = (value: number): string => (Number.isInteger(value) ? `${value}.0` : String(value))

/**
 * Sandstone: buff where it broke off not long ago, grey where it is old, green and black where water runs down. Moss grows on whatever
 * looks up, and on what is damp. Leaves come to lie on the ledges, and snow does.
 */
export const createCliffMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'cliff', {
    // aRock: how deep in a crack, how pale the bed, how damp, how much of the sky it sees.
    vertexHead: 'attribute vec4 aRock; centroid varying vec4 vRock;',
    vertexLocal: 'vRock = aRock;',
    fragmentHead: /* glsl */ `
      centroid varying vec4 vRock;
      uniform float uWet, uSnow;
      uniform vec3 uLitterTint;
      ${glslLayers({ ROCK: 'rock', MOSS: 'moss_cushion', LEAVES: 'litter_mixed' })}
      ${GLSL_SKIN}
      ${GLSL_COVER}
      ${GLSL_NOISE}`,
    surface: /* glsl */ `
      vec3 p = vWorldPos, dx = dFdx(vFromEye), dy = dFdy(vFromEye);
      Cover close = coverAt(p / ${f(TILES.close)}, dx / ${f(TILES.close)}, dy / ${f(TILES.close)}, gNormal, ROCK);
      Cover broad = coverAt(p / ${f(TILES.broad)} + 0.37, dx / ${f(TILES.broad)}, dy / ${f(TILES.broad)}, gNormal, ROCK);
      // Along the wall, whichever way it runs.
      float along = p.x + p.z * 0.7;
      float patches = fbm(vec2(along * 0.27, p.y * 0.36)), grain = fbm(vec2(along * 2.3, p.y * 2.9) + 11.0);
      float streaks = fbm(vec2(along * 1.7 + patches * 2.0, p.y * 0.13 + 5.0));
      // Buff where rock broke off not long ago, and rusty in some beds. Old faces are grey.
      float fresh = smoothstep(0.4, 0.6, patches * 0.75 + vRock.y * 0.28 + (grain - 0.47) * 0.45 - vRock.z * 0.12);
      vec3 stone = mix(vec3(0.98, 0.96, 0.88), mix(vec3(1.75, 1.4, 0.98), vec3(1.7, 1.12, 0.66), smoothstep(0.55, 0.95, vRock.y)), fresh) * (0.88 + 0.26 * vRock.y);
      vec3 color = close.color * stone * (0.6 + 0.8 * broad.height);
      // Algae where it stays damp, and black lines where water runs down after rain.
      float damp = clamp(vRock.z + (grain - 0.47) * 1.1 + (patches - 0.47) * 0.8, 0.0, 1.0);
      color = mix(color, color * vec3(0.66, 0.86, 0.42), damp * 0.8);
      float run = smoothstep(0.5, 0.62, streaks + (grain - 0.47) * 0.12) * (1.0 - 0.45 * fresh);
      color *= mix(vec3(1.0), vec3(0.44, 0.45, 0.46), run);
      // Pale lichen on what is dry.
      float lichen = smoothstep(0.6, 0.72, vnoise(vec2(along, p.y) * 5.3) * 0.6 + patches * 0.55) * (1.0 - damp) * (1.0 - run);
      color = mix(color, vec3(0.34, 0.36, 0.3) * (0.7 + 0.6 * close.height), lichen * 0.55);
      float cavity = (1.0 - 0.6 * vRock.x) * (0.62 + 0.5 * close.height);
      color *= mix(cavity, 1.0, 0.35);

      float up = gNormal.y;
      float moss = smoothstep(0.4, 0.62, up * 0.85 + damp * 0.34 + (grain - 0.47) * 1.2 + (close.height - 0.5) * 0.3 - 0.04);
      if (moss > 0.0) {
        Cover green = coverAt(p / ${f(TILES.moss)}, dx / ${f(TILES.moss)}, dy / ${f(TILES.moss)}, gNormal, MOSS);
        color = mix(color, green.color * vec3(0.92, 0.96, 0.74), moss * 0.94);
        close.lean = mix(close.lean, green.lean, moss);
      }
      float leaves = smoothstep(0.7, 0.86, up + (grain - 0.47) * 0.5) * smoothstep(0.42, 0.66, vnoise(p.xz * 1.7) + (vnoise(p.xz * 9.0) - 0.5) * 0.5);
      if (leaves > 0.0) color = mix(color, textureGrad(uAlbedo, vec3(p.xz / ${f(TILES.leaves)}, LEAVES), dx.xz / ${f(TILES.leaves)}, dy.xz / ${f(TILES.leaves)}).rgb * uLitterTint, leaves);

      float wet = max(uWet, 0.55 * run + 0.35 * damp);
      color *= mix(1.0, 0.7, wet * (1.0 - 0.5 * moss));
      float away = 1.0 - 0.6 * smoothstep(8.0, 40.0, length(vFromEye));
      sNormal = normalize(gNormal + close.lean * away * 1.2 + broad.lean * 0.8);
      sRough = mix(mix(0.93, 0.42 + 0.3 * (1.0 - close.height), wet * (1.0 - moss)), 0.95, leaves);
      float snow = uSnow > 0.0 ? smoothstep(0.35, 0.65, up + (vnoise(p.xz * 20.0) - 0.5) * 0.4) * smoothstep(0.1, 0.5, uSnow) : 0.0;
      sAlbedo = mix(color, vec3(0.83, 0.86, 0.91), snow);
      sRough = mix(sRough, 0.85, snow);
      sOcclusion = vRock.w * mix(0.6 + 0.4 * cavity, 1.0, 0.5 * snow);`,
  })
