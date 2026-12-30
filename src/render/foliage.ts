import * as THREE from 'three'
import { lerp, normalize, vec3 } from '../core/math'
import { between, createRandom, pick } from '../core/random'
import type { Species, TreeSkeleton } from '../world/treeSkeleton'
import { GLSL_CLOSE } from './bending'
import { GLSL_CROWN_GAP } from './crownGap'
import { patchMaterial, type Patch } from './shaderKit'
import { SPRAYS, TONES } from './sprays'
import { freedomOf } from './tubes'
import { SWAY, SWAY_ORIGIN } from './woodMaterial'

const VERTEX_HEAD = /* glsl */ `
attribute vec4 aCard, aShake, aLook;
varying vec2 vCardUv; varying vec4 vCard; varying float vLoad;
uniform float uTime, uWind; uniform vec2 uLeafing;
${SWAY}
`
/** `left`: the share of the leaves that the season has left, which the edge of a gap may lower. */
const vertexWorld = (left: string): string => /* glsl */ `
  ${SWAY_ORIGIN}
  world.xyz += sway(world.xyz, vec2(1.0), aCard.y, aShake, aLook.z, root);
  float flutter = uWind * 0.05 + aShake.z * 0.1;
  world.xyz += vec3(sin(uTime * 5.0 + aCard.y * 9.0), sin(uTime * 6.3 + aCard.y * 5.0), cos(uTime * 4.6 + aCard.y * 7.0)) * flutter * aCard.x;
  float leafing = aLook.w >= 2.0 ? uLeafing.y : uLeafing.x;
  vCardUv = uv; vCard = vec4(aCard.zw, fract(root.x * 3.1 + root.z * 1.7), sqrt(${left})); vLoad = aShake.w;
`

/**
 * Trees lose their leaves one by one, not twig by twig: a share of the twigs is not drawn at all, and on the others the same share
 * of the leaves is missing. Which ones goes by the number of the leaf. From far away the leaves of a twig blur, and all get fainter;
 * a twig with few leaves cannot be seen from there, and would only leave a pattern of dots.
 */
const LEAVES = /* glsl */ `
float isGone(vec4 tex, vec2 uv, vec4 card){
  // Bushes are looked at from close by, and against the snow the fainter leaves show as a pattern. Their pictures bear being smaller.
  vec2 blurs = uTurn > 0.0 ? vec2(0.022, 0.06) : vec2(0.008, 0.03);
  float left = mix(step(fract(tex.g * 7.9 + card.y * 11.3), card.w), smoothstep(0.2, 0.75, card.w), smoothstep(blurs.x, blurs.y, fwidth(uv.y)));
  // Where a gap opens in the crowns the twig between the leaves goes last.
  return max((1.0 - left) * step(tex.b, 0.6 * max(tex.a, 0.01)), step(card.w, 0.1));
}
`

const SURFACE = /* glsl */ `
  vec3 toEye = cameraPosition - vWorldPos;
  float far = length(toEye);
  toEye /= far;
  vec4 tex = texture2D(uSprays, vCardUv);
  // Mipmaps also darken the edges of a leaf. Its number has to be the same all over it, or it would shine like a tube.
  if (uTurn > 0.0) tex.g = floor(tex.g / max(tex.a, 0.01) * ${TONES - 1}.0 + 0.5) / ${TONES - 1}.0;
  // Mipmaps thin out alpha: push it back so distant crowns do not dissolve.
  float a = clamp((tex.a - 0.42) / max(fwidth(tex.a), 0.02) + 0.5, 0.0, 1.0) * (1.0 - isGone(tex, vCardUv, vCard)) * seenFrom(far);
  if (a < 0.1) discard;
  float leaf = fract(tex.g * 3.7 + vCard.y * 5.3 + vCard.z);
  vec3 color = mix(uLeafA, uLeafB, leaf) * (0.45 + tex.r * 1.15) * (0.75 + 0.5 * vCard.x);
  bool isWood = tex.b > 0.6 * max(tex.a, 0.01);
  if (isWood) color = uStalk;
  sOcclusion = 0.55 + 0.45 * vCard.x;
  if (uTurn > 0.0 && !isWood) {
    // Between needles it is dark. No leaf is that dark in the picture.
    sOcclusion *= smoothstep(0.02, 0.36, tex.r);
    float own = tex.g * ${TONES - 1}.0 + vCard.y * 5.3 + vCard.z;
    sNormal = normalize(gNormal + uTurn * (fract(own * vec3(0.731, 0.317, 0.593)) - 0.5));
  }
  // Seen from the edge a leaf mirrors sky and sun at the flattest angle: dark leaves turn grey, and whole twigs against the sun white.
  sNormal = normalize(sNormal + toEye * max(0.0, 0.45 - dot(sNormal, toEye)));
  color = mix(color, vec3(0.83, 0.86, 0.91), smoothstep(0.25, 0.9, vLoad) * smoothstep(0.1, 0.7, abs(sNormal.y)) * 0.8);
  sAlbedo = color * mix(1.0, 0.8, uWet);
  sRough = mix(0.75, uTurn > 0.0 ? 0.62 : 0.42, uWet);
  // Light shining through against the sun.
  float back = pow(max(dot(-toEye, normalize(uSun)), 0.0), 3.0);
  sGlow = color * color * 0.9 * uSunPower * (0.12 + back);
  sAlpha = a;
`

export interface LeafTint {
  /** Colours and a season of their own: the same names as those that all trees share, see `shared` in shaderKit.ts. */
  readonly uLeafA: THREE.IUniform<THREE.Color>
  readonly uLeafB: THREE.IUniform<THREE.Color>
  readonly uLeafing: THREE.IUniform<THREE.Vector2>
  /** How far each leaf turns away from the others of its twig, as a slope. Dark leaves mirror the sky, and a whole twig that does so at once looks like paper. */
  readonly uTurn: THREE.IUniform<number>
  /** The twigs between the leaves. */
  readonly uStalk: THREE.IUniform<THREE.Color>
}
const PLAIN = { uTurn: { value: 0 }, uStalk: { value: new THREE.Color(0.1, 0.075, 0.06) } } as const

const patchFor = (sprays: THREE.Texture, tint?: LeafTint): Patch => ({
  uniforms: { uSprays: { value: sprays }, ...PLAIN, ...tint },
  vertexHead: `${VERTEX_HEAD}${GLSL_CROWN_GAP}`, vertexWorld: vertexWorld('leafing * (1.0 - inTheWay(world.xyz))'),
  fragmentHead: /* glsl */ `
    uniform sampler2D uSprays; uniform vec3 uLeafA, uLeafB, uStalk, uSun; uniform float uSunPower, uWet, uTurn;
    varying vec2 vCardUv; varying vec4 vCard; varying float vLoad;
    ${GLSL_CLOSE}${LEAVES}`,
  surface: SURFACE,
})

export const createFoliageMaterial = (sprays: THREE.Texture, tint?: LeafTint): THREE.MeshStandardMaterial => {
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0 })
  material.alphaToCoverage = true
  return patchMaterial(material, 'foliage', patchFor(sprays, tint))
}

/** Leaves that make way for a camera still throw their shadows: the light below stays as it is for whoever sits there. */
export const createFoliageDepthMaterial = (sprays: THREE.Texture, tint?: LeafTint): THREE.MeshDepthMaterial => {
  const material = patchMaterial(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), 'foliage-depth', { ...patchFor(sprays, tint), vertexHead: VERTEX_HEAD, vertexWorld: vertexWorld('leafing') })
  const compile = material.onBeforeCompile
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'void main() {\n vec4 leafTex = texture2D(uSprays, vCardUv);\n if (leafTex.a * (1.0 - isGone(leafTex, vCardUv, vCard)) < 0.42) discard;')
  }
  return material
}

/** Pictures of twigs with leaves that hang on the last twigs of a tree. */
export interface CardPlan {
  readonly perTip: number
  /** Length of a twig with leaves, metres. */
  readonly size: readonly [number, number]
  readonly cells: readonly number[]
  /** Leaves turn their faces to the light: twigs lie level, and those that hang or rise do so only this much. */
  readonly rise: number
  /** How much a plant is lit from the side rather than from above: a column more, a low mound less. */
  readonly side: number
}
const CROWN_CARDS: CardPlan = { perTip: 2.7, size: [0.55, 0.95], cells: SPRAYS.crown, rise: 0.45, side: 0.6 }
const YOUNG_CARDS: CardPlan = { ...CROWN_CARDS, perTip: 1, size: [0.28, 0.46], cells: SPRAYS.young }
/** How far leaves stray from the level, as a slope. */
const STRAY = [0.12, 0.6] as const

/** Leaf cards at the twig tips, in random order: drawing the first n gives any density. */
export const foliageGeometry = (skeleton: TreeSkeleton, species: Species, share: number, plan = species.understorey ? YOUNG_CARDS : CROWN_CARDS): { readonly geometry: THREE.BufferGeometry; readonly cards: number } => {
  const random = createRandom(species.name.length * 97 + skeleton.tips.length)
  const { perTip, size: [least, most], cells, rise, side } = plan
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
    const size = grow * between(random, least, most)
    const stray = lerp(STRAY[1], STRAY[0], species.flat)
    direction.set(tip.direction.x + between(random, -0.6, 0.6), tip.direction.y * rise + between(random, -1, 0.6) * stray, tip.direction.z + between(random, -0.6, 0.6)).normalize()
    // Straight up, but for a tilt of its own.
    across.set(between(random, -1, 1) * stray, 1, between(random, -1, 1) * stray).cross(direction)
    if (across.lengthSq() < 0.01) across.set(1, 0, 0)
    across.normalize()
    const { x, y, z } = tip.position
    const base = [x - direction.x * size * 0.35, y - direction.y * size * 0.35, z - direction.z * size * 0.35]
    // Rounded crown lighting instead of the flat card normal.
    const n3 = normalize(vec3(x * side, (y - crown) * 0.35 + skeleton.height * 0.12, z * side))
    const cell = pick(random, cells)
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
      card.set([between(random, 0.6, 1.2), phase, freedomOf(branch.flex[1], node.gives), n / count], (n * 4 + c) * 4)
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
      world.xyz += sway(world.xyz, freedomOf(aCard.z), aCard.y, aShake, aLook.z, root);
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
