import * as THREE from 'three'
import type { InsectKind } from '../../config/fauna'
import { createRandom } from '../../core/random'
import { FLIERS, Insects, SWARMS, swarmsNear, type Flier } from '../../sim/insects'
import { patchMaterial, shared } from '../shaderKit'

/** So many of a kind at most, more than any season has. */
const MOST: Readonly<Record<Flier, number>> = { brimstone: 6, orangeTip: 5, peacock: 6, admiral: 4, demoiselle: 9, bumblebee: 5 }
const MIDGES = 160
/** The swarms are looked up again after so many metres. */
const MOVED = 3
/** One unit of the model is a metre; a little larger than life, or nobody would see them. */
const SIZE = 1.25
/** Between the smallest and the largest of a kind, in parts of the usual size. */
const SIZE_SPREAD = 0.35

/** A body and four wings. `aPart`: 0 body, 1 and 2 right wings, 3 and 4 left ones, each front and back. */
const insectGeometry = (): THREE.BufferGeometry => {
  const [position, uv, part, index]: [number[], number[], number[], number[]] = [[], [], [], []]
  const [rings, sides] = [[[-0.5, 0], [-0.42, 0.6], [-0.2, 1], [0.05, 0.95], [0.18, 0.7], [0.3, 0.85], [0.42, 0.7], [0.5, 0]] as const, 6]
  rings.forEach(([x, r], n) => {
    for (let s = 0; s < sides; s++) {
      const angle = (s / sides) * Math.PI * 2
      position.push(x, Math.sin(angle) * r, Math.cos(angle) * r)
      uv.push(x + 0.5, r)
      part.push(0)
      if (n === 0) continue
      const [a, b, t] = [(n - 1) * sides, n * sides, (s + 1) % sides]
      index.push(a + s, a + t, b + s, a + t, b + t, b + s)
    }
  })
  for (const wing of [1, 2, 3, 4]) {
    const start = position.length / 3
    for (const [out, back] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      position.push(back, 0, out)
      uv.push(out, back)
      part.push(wing)
    }
    index.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(position.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1))
  geometry.setIndex(index)
  return geometry
}

/** Kinds by number, in the order of FLIERS: brimstone, orange tip, peacock, red admiral, demoiselle, bumblebee. */
const KINDS = /* glsl */ `
#define SLIM (vInsect.x > 3.5 && vInsect.x < 4.5)
#define BEE (vInsect.x > 4.5)
`

const VERTEX = /* glsl */ `
  vInsect = aInsect; vPart = aPart; vWing = uv;
  vWingUp = vec3(0.0, 1.0, 0.0);
  if (aPart < 0.5) {
    vec2 body = SLIM ? vec2(0.044, 0.0015) : BEE ? vec2(0.018, 0.0062) : vec2(0.021, 0.0017);
    transformed = vec3(position.x * body.x - (SLIM ? 0.011 : 0.0), position.yz * body.y);
    vWingUp = normalize(vec3(0.0, position.yz + vec2(1e-4)));
  } else {
    bool front = aPart < 1.5 || (aPart > 2.5 && aPart < 3.5);
    float side = aPart < 2.5 ? 1.0 : -1.0;
    vec2 wing = SLIM ? vec2(0.03, 0.0105) : BEE ? vec2(0.0125, 0.0055) : front ? vec2(0.031, 0.026) : vec2(0.025, 0.024);
    float root = SLIM ? (front ? 0.009 : 0.004) : BEE ? 0.006 : front ? 0.014 : 0.004;
    float beat = uTime * (SLIM ? 88.0 : BEE ? 190.0 : 58.0) + aInsect.y * 60.0 + (SLIM && !front ? 1.6 : 0.0);
    float flying = SLIM ? 0.25 + 0.95 * sin(beat) : BEE ? 0.2 + 0.7 * sin(beat) : 0.45 + 1.0 * sin(beat);
    // Butterflies sun themselves with slowly moving wings; brimstones and demoiselles fold them over the back.
    float slow = sin(uTime * (0.9 + aInsect.y) + aInsect.y * 40.0);
    float resting = aInsect.x < 0.5 || SLIM ? 1.45 - 0.5 * step(0.96, slow) : BEE ? 0.12 : 0.55 + 0.45 * slow;
    float angle = mix(flying, resting, aInsect.z);
    // The rear wings follow half hidden below the front ones.
    vec3 flat_ = vec3(root - position.x * wing.y, 0.0, position.z * wing.x);
    if (front && !SLIM && !BEE) flat_.x += position.z * 0.006; else if (!SLIM) flat_.x -= position.z * 0.007;
    transformed = vec3(flat_.x, flat_.z * sin(angle) + (front ? 0.0006 : 0.0), side * flat_.z * cos(angle));
    vWingUp = vec3(0.0, cos(angle), -side * sin(angle));
  }
`

const SURFACE = /* glsl */ `
  float x = vWing.x, y = vWing.y;
  bool front = vPart < 1.5 || (vPart > 2.5 && vPart < 3.5);
  vec3 up = normalize(vWingUp);
  bool isTop = dot(up, vFromEye) < 0.0;
  sNormal = isTop ? up : -up;
  float kind = vInsect.x;
  // No two are quite alike: luck differs from insect to insect. Females of some kinds have other colours.
  float luck = fract(vInsect.y * 7.31), isFemale = step(0.5, fract(vInsect.y * 3.17));
  sRough = 0.75;
  if (vPart < 0.5) {
    sNormal = up;
    sAlbedo = vec3(0.03, 0.025, 0.02);
    if (SLIM) { sAlbedo = vec3(0.01, 0.12, 0.2); sRough = 0.25; }
    if (BEE) sAlbedo = x < 0.2 ? vec3(0.75, 0.72, 0.65) : (x > 0.3 && x < 0.42) || x > 0.68 && x < 0.85 ? vec3(0.72, 0.42, 0.03) : vec3(0.02, 0.017, 0.015);
    // Red-tailed bumblebees are black without any stripes.
    if (BEE && luck > 0.65) sAlbedo = x < 0.26 ? vec3(0.55, 0.12, 0.02) : vec3(0.02, 0.017, 0.015);
  } else if (SLIM || BEE) {
    if (length((vec2(x, y) - vec2(0.52, 0.5)) / vec2(0.5, 0.46)) > 1.0 && !(x < 0.2 && abs(y - 0.5) < 0.12)) discard;
    if (SLIM) { sAlbedo = mix(vec3(0.012, 0.035, 0.16), vec3(0.02, 0.16, 0.24), y); sRough = 0.3; }
    else sAlbedo = vec3(0.3, 0.29, 0.27);
  } else {
    float edge = 0.0;
    if (front) {
      float lead = 0.36 * pow(1.0 - x, 1.6), rear = mix(0.5, 0.88, smoothstep(0.0, 0.7, x)) * (1.0 - 0.72 * smoothstep(0.76, 1.0, x));
      if (y < lead || y > rear) discard;
      edge = 1.0 - smoothstep(0.0, 0.16, min(rear - y, (1.0 - x) * 1.6));
    } else {
      float r = length((vec2(x, y) - vec2(0.47, 0.47)) / vec2(0.53, 0.47));
      if (r > 1.0) discard;
      edge = smoothstep(0.78, 0.96, r) * smoothstep(0.2, 0.5, x + y - 0.4);
    }
    vec2 spot = front ? vec2(0.8, 0.27) : vec2(0.62, 0.42);
    float eye = length((vec2(x, y) - spot) * vec2(1.0, 0.9));
    if (kind < 0.5) sAlbedo = mix(mix(vec3(0.7, 0.68, 0.09), vec3(0.62, 0.68, 0.42), isFemale), vec3(0.75, 0.3, 0.02), 1.0 - smoothstep(0.02, 0.045, length(vec2(x, y) - vec2(0.5, 0.45))));
    else if (kind < 1.5) {
      sAlbedo = front && x > 0.52 + 0.36 * isFemale ? mix(vec3(0.85, 0.3, 0.02), vec3(0.12, 0.1, 0.09), smoothstep(0.88, 0.95, x)) : vec3(0.8, 0.8, 0.76);
      if (!isTop && !front) sAlbedo = mix(sAlbedo, vec3(0.25, 0.32, 0.1), step(0.1, sin(x * 38.0) * sin(y * 34.0)));
    } else if (kind < 2.5) {
      sAlbedo = mix(vec3(0.4, 0.065, 0.02), vec3(0.07, 0.055, 0.045), edge);
      sAlbedo = mix(sAlbedo, vec3(0.75, 0.55, 0.2), 1.0 - smoothstep(0.17, 0.2, eye));
      sAlbedo = mix(sAlbedo, vec3(0.05, 0.1, 0.42), 1.0 - smoothstep(0.11, 0.14, eye));
      if (!isTop) sAlbedo = vec3(0.035, 0.03, 0.028);
    } else {
      sAlbedo = vec3(0.035, 0.026, 0.02);
      float band = front ? abs(y - 0.12 - x * 0.72 + 0.12) : 0.0;
      if (front ? band < 0.085 && x > 0.15 : edge > 0.35) sAlbedo = vec3(0.75, 0.13, 0.02);
      if (front && x > 0.76 && sin(y * 32.0) > 0.45) sAlbedo = vec3(0.8);
      if (!isTop) sAlbedo = mix(sAlbedo, vec3(0.12, 0.09, 0.07), 0.6);
    }
    // Wings wear off in the weeks of their life.
    sAlbedo *= 0.78 + 0.4 * luck;
    // They let some light through.
    sGlow = sAlbedo * 0.16 * (0.3 + uSunPower);
  }
`

const createInsectMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0, side: THREE.DoubleSide }), 'insect', {
    vertexHead: `attribute vec3 aInsect; attribute float aPart; varying vec3 vInsect, vWingUp; varying vec2 vWing; varying float vPart; uniform float uTime;\n${KINDS}`,
    vertexLocal: VERTEX,
    vertexWorld: 'vWingUp = mat3(modelMatrix) * mat3(instanceMatrix) * vWingUp;',
    fragmentHead: `varying vec3 vInsect, vWingUp; varying vec2 vWing; varying float vPart; uniform float uSunPower;\n${KINDS}`,
    surface: SURFACE,
  })

/** Clouds of midges, moved entirely on the graphics card. */
const createMidges = (): THREE.Mesh => {
  const quad = new THREE.PlaneGeometry(1, 1)
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', quad.getAttribute('position'))
  geometry.setAttribute('uv', quad.getAttribute('uv'))
  geometry.setIndex(quad.getIndex())
  const random = createRandom(77)
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: MIDGES * 4 }, (_, i) => (i % 4 === 3 ? Math.floor(i / 4) % SWARMS : random())), 4))
  geometry.instanceCount = 0
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: shared.uTime, uPixel: shared.uPixel, uSunPower: shared.uSunPower, uSwarm: { value: Array.from({ length: SWARMS }, () => new THREE.Vector3()) } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; varying vec2 vUv; varying float vAlpha;
      uniform float uTime, uPixel; uniform vec3 uSwarm[${SWARMS}];
      void main(){
        vUv = uv;
        float t = uTime * (0.8 + aSeed.x * 0.7);
        vec3 a = aSeed.xyz * 6.2831;
        // Everybody dances up and down in the same column of air.
        vec3 move = vec3(sin(t * 2.3 + a.x) + 0.5 * sin(t * 5.1 + a.y), 1.7 * sin(t * 1.6 + a.z) + 0.6 * sin(t * 6.3 + a.x), cos(t * 2.0 + a.y) + 0.5 * sin(t * 4.7 + a.z)) * 0.24;
        vec3 p = uSwarm[int(aSeed.w)] + (aSeed.xyz - 0.5) * vec3(0.5, 0.9, 0.5) + move;
        float away = length(cameraPosition - p);
        vec3 eye = (cameraPosition - p) / away, r = normalize(cross(vec3(0.0, 1.0, 0.0), eye)), u = cross(eye, r);
        float real = 0.0017, size = max(real, away * uPixel * 1.1);
        vAlpha = clamp(real / size, 0.2, 1.0) * smoothstep(17.0, 9.0, away) * smoothstep(0.25, 0.6, away);
        p += (r * position.x + u * position.y) * size * 2.0;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (p - cameraPosition), 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying float vAlpha; uniform float uSunPower;
      void main(){
        vec2 q = vUv * 2.0 - 1.0;
        float a = (1.0 - smoothstep(0.3, 1.0, dot(q, q))) * vAlpha;
        if (a < 0.01) discard;
        // In the sun they are bright specks, otherwise dark ones.
        gl_FragColor = vec4(mix(vec3(0.035), vec3(0.75, 0.68, 0.5), smoothstep(0.3, 0.9, uSunPower) * 0.6), a);
      }`,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 7
  return mesh
}

/** Butterflies, demoiselles, bumblebees and midges around the player. */
export class InsectRenderer {
  readonly group = new THREE.Group()
  private readonly insects: Insects
  private readonly mesh: THREE.InstancedMesh
  private readonly look: THREE.InstancedBufferAttribute
  private readonly midges = createMidges()
  private swarmsFor = Infinity
  private readonly matrix = new THREE.Matrix4()
  private readonly position = new THREE.Vector3()
  private readonly rotation = new THREE.Quaternion()
  private readonly size = new THREE.Vector3()
  private readonly up = new THREE.Vector3(0, 1, 0)

  constructor(private readonly levelAt: (x: number, z: number) => number) {
    this.insects = new Insects(MOST, levelAt, createRandom(31))
    const [geometry, count] = [insectGeometry(), this.insects.poses.length]
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute
    geometry.setAttribute('aInsect', this.look)
    this.mesh = new THREE.InstancedMesh(geometry, createInsectMaterial(), count)
    this.mesh.frustumCulled = false
    this.group.add(this.mesh, this.midges)
  }

  /** How many are to be seen at the moment. */
  get count(): number { return this.mesh.count }

  update(dt: number, eye: THREE.Vector3, wanted: Readonly<Record<InsectKind, number>>): void {
    this.insects.update(dt, eye, wanted)
    let slot = 0
    for (const { x, y, z, heading, size, kind, seed, sitting } of this.insects.poses) {
      if (size <= 0 || !Number.isFinite(x)) continue
      this.position.set(x, y, z)
      this.rotation.setFromAxisAngle(this.up, -heading)
      this.mesh.setMatrixAt(slot, this.matrix.compose(this.position, this.rotation, this.size.setScalar(size * SIZE * (1 + (((seed * 5.77) % 1) - 0.5) * SIZE_SPREAD))))
      this.look.setXYZ(slot++, FLIERS.indexOf(kind), seed, sitting)
    }
    this.mesh.count = slot
    this.mesh.visible = slot > 0
    this.mesh.instanceMatrix.needsUpdate = this.look.needsUpdate = slot > 0
    this.dance(eye.x, wanted.midge)
  }

  private dance(x: number, count: number): void {
    this.midges.visible = count > 0
    ;(this.midges.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.min(MIDGES, count)
    if (count === 0 || Math.abs(x - this.swarmsFor) < MOVED) return
    this.swarmsFor = x
    const places = (this.midges.material as THREE.ShaderMaterial).uniforms.uSwarm!.value as THREE.Vector3[]
    swarmsNear(x, this.levelAt).forEach((swarm, n) => places[n]!.set(swarm.x, swarm.y, swarm.z))
  }
}
