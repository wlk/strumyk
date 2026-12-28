import * as THREE from 'three'
import { lerp, normalize, vec3 } from '../core/math'
import { between, createRandom, pick } from '../core/random'
import type { Species, TreeSkeleton } from '../world/treeSkeleton'
import { patchMaterial, type Patch } from './shaderKit'
import { SPRAYS } from './sprays'
import { SWAY, SWAY_ORIGIN } from './woodMaterial'

const VERTEX_HEAD = /* glsl */ `
attribute vec4 aCard, aShake, aLook;
varying vec2 vCardUv; varying vec4 vCard; varying float vLoad;
uniform float uTime, uWind; uniform vec2 uLeafing;
${SWAY}
`
const VERTEX_WORLD = /* glsl */ `
  ${SWAY_ORIGIN}
  world.xyz += sway(world.xyz, 1.0, aCard.y, aShake, aLook.z, root);
  float flutter = uWind * 0.05 + aShake.z * 0.1;
  world.xyz += vec3(sin(uTime * 5.0 + aCard.y * 9.0), sin(uTime * 6.3 + aCard.y * 5.0), cos(uTime * 4.6 + aCard.y * 7.0)) * flutter * aCard.x;
  vCardUv = uv; vCard = vec4(aCard.zw, fract(root.x * 3.1 + root.z * 1.7), sqrt(aLook.w >= 2.0 ? uLeafing.y : uLeafing.x)); vLoad = aShake.w;
`

/**
 * Trees lose their leaves one by one, not twig by twig: a share of the twigs is not drawn at all, and on the others the same share
 * of the leaves is missing. Which ones goes by the number of the leaf. From far away the leaves of a twig blur, and all get fainter;
 * a twig with few leaves cannot be seen from there, and would only leave a pattern of dots.
 */
const LEAVES = /* glsl */ `
float isGone(vec4 tex, vec2 uv, vec4 card){
  float left = mix(step(fract(tex.g * 7.9 + card.y * 11.3), card.w), smoothstep(0.2, 0.75, card.w), smoothstep(0.008, 0.03, fwidth(uv.y)));
  return (1.0 - left) * step(tex.b, 0.6 * max(tex.a, 0.01));
}
`

const SURFACE = /* glsl */ `
  vec4 tex = texture2D(uSprays, vCardUv);
  // Mipmaps thin out alpha: push it back so distant crowns do not dissolve.
  float a = clamp((tex.a - 0.42) / max(fwidth(tex.a), 0.02) + 0.5, 0.0, 1.0) * (1.0 - isGone(tex, vCardUv, vCard));
  if (a < 0.1) discard;
  float leaf = fract(tex.g * 3.7 + vCard.y * 5.3 + vCard.z);
  vec3 color = mix(uLeafA, uLeafB, leaf) * (0.45 + tex.r * 1.15) * (0.75 + 0.5 * vCard.x);
  if (tex.b > 0.6 * max(tex.a, 0.01)) color = vec3(0.1, 0.075, 0.06);
  color = mix(color, vec3(0.83, 0.86, 0.91), smoothstep(0.25, 0.9, vLoad) * smoothstep(0.1, 0.7, abs(gNormal.y)) * 0.8);
  sAlbedo = color * mix(1.0, 0.8, uWet);
  sRough = mix(0.75, 0.42, uWet);
  // Light shining through against the sun.
  vec3 toEye = normalize(cameraPosition - vWorldPos);
  float back = pow(max(dot(-toEye, normalize(uSun)), 0.0), 3.0);
  sGlow = color * color * 0.9 * uSunPower * (0.12 + back);
  sOcclusion = 0.55 + 0.45 * vCard.x;
  sAlpha = a;
`

const patchFor = (sprays: THREE.Texture): Patch => ({
  uniforms: { uSprays: { value: sprays } },
  vertexHead: VERTEX_HEAD, vertexWorld: VERTEX_WORLD,
  fragmentHead: /* glsl */ `
    uniform sampler2D uSprays; uniform vec3 uLeafA, uLeafB, uSun; uniform float uSunPower, uWet;
    varying vec2 vCardUv; varying vec4 vCard; varying float vLoad;
    ${LEAVES}`,
  surface: SURFACE,
})

export const createFoliageMaterial = (sprays: THREE.Texture): THREE.MeshStandardMaterial => {
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 })
  material.alphaToCoverage = true
  return patchMaterial(material, 'foliage', patchFor(sprays))
}

export const createFoliageDepthMaterial = (sprays: THREE.Texture): THREE.MeshDepthMaterial => {
  const material = patchMaterial(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), 'foliage-depth', patchFor(sprays))
  const compile = material.onBeforeCompile
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'void main() {\n vec4 leafTex = texture2D(uSprays, vCardUv);\n if (leafTex.a * (1.0 - isGone(leafTex, vCardUv, vCard)) < 0.42) discard;')
  }
  return material
}

const CARDS_PER_TIP = 2.7
/** Length of a twig with leaves, metres. */
const CARD = { crown: [0.55, 0.95], young: [0.28, 0.46] } as const
/** Leaves turn their faces to the light: twigs lie level, those that hang or rise do so only a little. How far they stray, as a slope. */
const LEVEL = { along: 0.45, stray: [0.12, 0.6] } as const

/** Leaf cards at the twig tips, in random order: drawing the first n gives any density. */
export const foliageGeometry = (skeleton: TreeSkeleton, species: Species, share: number): { readonly geometry: THREE.BufferGeometry; readonly cards: number } => {
  const random = createRandom(species.name.length * 97 + skeleton.tips.length)
  const perTip = species.understorey ? 1 : CARDS_PER_TIP
  const cards = Math.max(8, Math.floor(skeleton.tips.length * perTip * share))
  const grow = share < 0.2 ? 2.6 : share < 1 ? 1.75 : 1
  const position = new Float32Array(cards * 12)
  const normal = new Float32Array(cards * 12)
  const uv = new Float32Array(cards * 8)
  const card = new Float32Array(cards * 16)
  const index = new Uint32Array(cards * 6)
  const crown = skeleton.height * 0.62
  const direction = new THREE.Vector3()
  const across = new THREE.Vector3()
  for (let n = 0; n < cards; n++) {
    const tip = skeleton.tips[Math.floor(random() * skeleton.tips.length)]!
    const [least, most] = species.understorey ? CARD.young : CARD.crown
    const size = grow * between(random, least, most)
    const stray = lerp(LEVEL.stray[1], LEVEL.stray[0], species.flat)
    direction.set(tip.direction.x + between(random, -0.6, 0.6), tip.direction.y * LEVEL.along + between(random, -1, 0.6) * stray, tip.direction.z + between(random, -0.6, 0.6)).normalize()
    // Straight up, but for a tilt of its own.
    across.set(between(random, -1, 1) * stray, 1, between(random, -1, 1) * stray).cross(direction)
    if (across.lengthSq() < 0.01) across.set(1, 0, 0)
    across.normalize()
    const { x, y, z } = tip.position
    const base = [x - direction.x * size * 0.35, y - direction.y * size * 0.35, z - direction.z * size * 0.35]
    // Rounded crown lighting instead of the flat card normal.
    const n3 = normalize(vec3(x * 0.6, (y - crown) * 0.35 + skeleton.height * 0.12, z * 0.6))
    const cell = pick(random, species.understorey ? SPRAYS.young : SPRAYS.crown)
    const phase = random() * 6.28
    const shade = 0.35 + 0.65 * Math.min(1, Math.hypot(x, y - crown, z) / (skeleton.height * 0.36))
    for (let c = 0; c < 4; c++) {
      const u = c === 1 || c === 2 ? 1 : 0
      const v = c >= 2 ? 1 : 0
      const at = n * 4 + c
      position.set([0, 1, 2].map((i) => base[i]! + across.getComponent(i) * (u - 0.5) * size + direction.getComponent(i) * v * size), at * 3)
      normal.set([n3.x, n3.y, n3.z], at * 3)
      uv.set([(cell + u) / SPRAYS.all, v], at * 2)
      card.set([v * size, phase, shade, random()], at * 4)
    }
    index.set([0, 1, 2, 0, 2, 3].map((i) => n * 4 + i), n * 6)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geometry.setAttribute('aCard', new THREE.BufferAttribute(card, 4))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  return { geometry, cards }
}

/** Water hanging from the undersides of twigs, as on the photos of location 2. */
export const dropletGeometry = (skeleton: TreeSkeleton, species: Species): THREE.BufferGeometry => {
  const random = createRandom(77 + skeleton.tips.length)
  const low = skeleton.branches.filter((b) => b.level >= 1 && b.nodes[0]!.y < (species.understorey ? 6 : 7.5))
  const count = low.length === 0 ? 1 : Math.min(420, low.length * 3)
  const position = new Float32Array(count * 12)
  const uv = new Float32Array(count * 8)
  const card = new Float32Array(count * 16)
  const index = new Uint32Array(count * 6)
  for (let n = 0; n < count && low.length > 0; n++) {
    const branch = low[Math.floor(random() * low.length)]!
    const node = branch.nodes[1 + Math.floor(random() * (branch.nodes.length - 1))]!
    const phase = branch.phase
    for (let c = 0; c < 4; c++) {
      position.set([node.x, node.y - node.r, node.z], (n * 4 + c) * 3)
      uv.set([c === 1 || c === 2 ? 1 : 0, c >= 2 ? 1 : 0], (n * 4 + c) * 2)
      card.set([between(random, 0.6, 1.2), phase, branch.flex[1], n / count], (n * 4 + c) * 4)
    }
    index.set([0, 1, 2, 0, 2, 3].map((i) => n * 4 + i), n * 6)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 12), 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geometry.setAttribute('aCard', new THREE.BufferAttribute(card, 4))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  return geometry
}

export const createDropletMaterial = (): THREE.MeshBasicMaterial => {
  const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })
  return patchMaterial(material, 'droplet', {
    vertexHead: /* glsl */ `
      attribute vec4 aCard, aShake, aLook; varying vec2 vCardUv; varying float vShow;
      uniform float uTime, uWind, uPixel;
      ${SWAY}`,
    vertexWorld: /* glsl */ `
      ${SWAY_ORIGIN}
      world.xyz += sway(world.xyz, aCard.z, aCard.y, aShake, aLook.z, root);
      float away = length(cameraPosition - world.xyz);
      float width = max(0.0042 * aCard.x, away * uPixel * 1.15);
      vec3 eastward = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vShow = step(aCard.w, aShake.w * 1.05 - 0.05) * smoothstep(14.0, 5.0, away);
      world.xyz += (eastward * (uv.x - 0.5) * 2.0 + vec3(0.0, uv.y * 2.4 - 2.4, 0.0)) * width * vShow;
      vCardUv = uv;`,
    fragmentHead: 'varying vec2 vCardUv; varying float vShow;',
    surface: /* glsl */ `
      vec2 q = vCardUv * 2.0 - 1.0;
      float r = dot(q, q);
      if (r > 1.0 || vShow < 0.01) discard;
      // A drop shows the sky upside down: bright below, dark above.
      sAlbedo = mix(vec3(0.12), vec3(1.25), smoothstep(0.35, -0.5, q.y));
      sAlpha = (1.0 - smoothstep(0.6, 1.0, r)) * vShow;`,
  })
}
