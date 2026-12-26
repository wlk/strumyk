import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Item } from '../physics/physicsWorld'
import type { SnowCap } from '../sim/snowCaps'
import { ITEM_SHAPES, SHOVEL, type ItemShape } from '../world/itemShapes'
import type { BoulderPlacement, FallenWood, ItemKind } from '../world/layout'
import { layerIndex } from './textures'
import { GLSL_NOISE, patchMaterial } from './shaderKit'
import { buildTubes } from './tubes'
import { createWoodDepthMaterial, createWoodMaterial } from './woodMaterial'

const DEADWOOD = layerIndex('deadwood')
const BARK = [DEADWOOD, layerIndex('bark_smooth'), layerIndex('bark_furrowed')]

/** Fallen trunks, roots, stumps and brush as one mesh. */
export const createFallenWood = (wood: readonly FallenWood[]): THREE.Mesh => {
  const geometry = buildTubes(wood.map((w, n) => {
    const thick = w.nodes[0]!.r
    return {
      nodes: w.nodes, sides: thick > 0.1 ? 12 : thick > 0.035 ? 8 : 5, phase: n * 1.3,
      look: [w.moss > 0.55 && thick > 0.07 ? BARK[2]! : DEADWOOD, 0.25, 0, w.moss] as const,
    }
  }))
  const mesh = new THREE.Mesh(geometry, createWoodMaterial())
  mesh.customDepthMaterial = createWoodDepthMaterial()
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

const rockGeometry = (shape: Extract<ItemShape, { kind: 'rock' }>, detail = 9): THREE.BufferGeometry => {
  const geometry = new THREE.IcosahedronGeometry(1, detail)
  const position = geometry.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const d = { x: position.getX(i), y: position.getY(i), z: position.getZ(i) }
    const r = shape.surface(d)
    position.setXYZ(i, d.x * r, d.y * r, d.z * r)
  }
  geometry.computeVertexNormals()
  return geometry
}

const createRockMaterial = (): THREE.MeshStandardMaterial =>
  patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'rock', {
    // aShake = direction of the snowy side in the world (zero for fixed boulders), snow load
    vertexHead: 'attribute vec4 aLook, aShake; varying vec3 vLocal, vLocalN, vSky; varying vec4 vLook; varying float vLoad;',
    vertexLocal: /* glsl */ `
      vLocal = position; vLocalN = normal; vLook = aLook; vLoad = aShake.w;
      vSky = dot(aShake.xyz, aShake.xyz) > 0.01 ? aShake.xyz : vec3(0.0, 1.0, 0.0);`,
    fragmentHead: /* glsl */ `
      varying vec3 vLocal, vLocalN, vSky; varying vec4 vLook; varying float vLoad;
      uniform float uWet, uSnow; uniform sampler2DArray uAlbedo, uRelief;
      ${GLSL_NOISE}`,
    surface: /* glsl */ `
      vec3 w = pow(abs(normalize(vLocalN)), vec3(4.0)); w /= w.x + w.y + w.z;
      vec3 q = vLocal * 2.6 + vLook.z;
      vec3 color = texture(uAlbedo, vec3(q.yz, ROCK)).rgb * w.x + texture(uAlbedo, vec3(q.xz, ROCK)).rgb * w.y + texture(uAlbedo, vec3(q.xy, ROCK)).rgb * w.z;
      vec3 relief = texture(uRelief, vec3(q.yz, ROCK)).rgb * w.x + texture(uRelief, vec3(q.xz, ROCK)).rgb * w.y + texture(uRelief, vec3(q.xy, ROCK)).rgb * w.z;
      color *= mix(vec3(1.0), mix(vec3(1.12, 0.98, 0.8), vec3(0.8, 0.88, 0.9), fract(vLook.z * 3.7)), 0.8) * 0.85;
      float wet = max(uWet, vLook.y);
      color *= mix(1.0, 0.58, wet);
      float moss = smoothstep(0.55, 0.75, normalize(vLocalN).y * 0.5 + 0.35 * vnoise(vLocal.xz * 14.0 + vLook.z * 9.0) + vLook.w * 0.35);
      color = mix(color, texture(uAlbedo, vec3(q.xz * 0.8, MOSS)).rgb * vec3(0.8, 0.95, 0.6), moss * 0.85);
      sNormal = normalize(gNormal + (relief.x - 0.5) * vec3(0.9, 0.0, 0.0) + (relief.y - 0.5) * vec3(0.0, 0.3, 0.9));
      sRough = mix(0.92, 0.32 + 0.3 * relief.z, wet * (1.0 - moss));
      float load = vLoad < 0.0 ? uSnow : vLoad; // fixed boulders follow the ground cover
      // On things that move the pattern sticks to the thing.
      vec2 grain = vLoad < 0.0 ? vWorldPos.xz * 20.0 : vLocal.xz * 20.0 + vLook.z;
      float snow = smoothstep(0.35, 0.65, dot(gNormal, normalize(vSky)) + (vnoise(grain) - 0.5) * 0.4) * smoothstep(0.1, 0.5, load);
      sAlbedo = mix(color, vec3(0.83, 0.86, 0.91), snow);
      sRough = mix(sRough, 0.85, snow);
      sOcclusion = 0.6 + 0.4 * smoothstep(-0.8, 0.4, gNormal.y);`
      .replaceAll('ROCK', `${layerIndex('rock')}.0`).replaceAll('MOSS', `${layerIndex('moss')}.0`),
  })

/** Fixed blocks. They share shapes and material with the rocks one can carry. */
export const createBoulders = (boulders: readonly BoulderPlacement[]): THREE.Group => {
  const group = new THREE.Group()
  const material = createRockMaterial()
  ITEM_SHAPES.rock.forEach((shape, variant) => {
    const own = boulders.filter((b) => b.variant === variant)
    if (shape.kind !== 'rock' || own.length === 0) return
    const geometry = rockGeometry(shape, 22)
    geometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(Float32Array.from(own.flatMap((b, i) => [0, 0.15, i * 0.71 + b.scale, 0.85])), 4))
    const mesh = new THREE.InstancedMesh(geometry, material, own.length)
    // Full load: snow settles on them like on the ground (scaled by the cover in the shader).
    geometry.setAttribute('aShake', new THREE.InstancedBufferAttribute(Float32Array.from({ length: own.length * 4 }, (_, i) => (i % 4 === 3 ? -1 : 0)), 4))
    own.forEach((b, i) => {
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw)
      mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(b.x, b.y, b.z), turn, new THREE.Vector3().setScalar(b.scale)))
    })
    mesh.castShadow = mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    group.add(mesh)
  })
  return group
}

/** Ash handle, worn steel blade with a bent edge. */
const createShovel = (): THREE.Mesh => {
  const paint = (geometry: THREE.BufferGeometry, color: (x: number, y: number) => readonly [number, number, number]): THREE.BufferGeometry => {
    const position = geometry.getAttribute('position')
    const colors = new Float32Array(position.count * 3)
    for (let i = 0; i < position.count; i++) colors.set(color(position.getX(i), position.getY(i)), i * 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
  }
  const { grip, neck, tip, halfBlade, handle } = SHOVEL
  const wood = paint(new THREE.CylinderGeometry(handle, handle * 1.1, neck - grip + 0.06, 12, 8).rotateZ(-Math.PI / 2).translate((neck + grip) / 2 + 0.03, 0, 0), (x) => {
    const worn = 0.8 + 0.2 * Math.sin(x * 23)
    return [0.36 * worn, 0.22 * worn, 0.11 * worn]
  })
  const knob = paint(new THREE.CapsuleGeometry(handle * 1.15, 0.1, 4, 10).rotateX(Math.PI / 2).translate(grip, 0, 0), () => [0.42, 0.045, 0.03])
  const collar = paint(new THREE.CylinderGeometry(handle * 1.35, handle * 1.9, 0.12, 12).rotateZ(-Math.PI / 2).translate(neck, 0, 0), () => [0.13, 0.13, 0.14])
  const plate = new THREE.PlaneGeometry(tip - neck, halfBlade * 2, 10, 8).rotateX(-Math.PI / 2).translate((neck + tip) / 2, 0, 0)
  const p = plate.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const along = (p.getX(i) - neck) / (tip - neck)
    const across = p.getZ(i) / halfBlade
    // Rounded point, hollow face, stiffening ridge.
    p.setX(i, p.getX(i) - across * across * 0.07 * along)
    p.setY(i, 0.02 * across * across - 0.012 * Math.sin(along * Math.PI) + (Math.abs(across) < 0.2 ? 0.008 * (1 - along) : 0))
  }
  plate.computeVertexNormals()
  const blade = paint(plate, (x, y) => {
    const along = (x - neck) / (tip - neck)
    // Worn bright toward the edge, dull and earthy near the handle.
    const worn = Math.min(1, Math.max(0, along * 1.3 - 0.2 + Math.sin(y * 400) * 0.08))
    return [0.12 + worn * 0.2, 0.1 + worn * 0.215, 0.085 + worn * 0.225]
  })
  const geometry = mergeGeometries([wood, knob, collar, blade].map((g) => g.toNonIndexed()))
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15, side: THREE.DoubleSide }))
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  return mesh
}

interface Batch { readonly mesh: THREE.InstancedMesh; readonly look: THREE.InstancedBufferAttribute; readonly shake: THREE.InstancedBufferAttribute; readonly items: readonly Item[] }

export interface ItemPose { readonly position: THREE.Vector3; readonly rotation: THREE.Quaternion }

/** Rocks, sticks and broken branches that the player can use. */
export class ItemRenderer {
  readonly group = new THREE.Group()
  private readonly batches: readonly Batch[]
  private readonly previous = new Map<number, ItemPose>()
  private readonly matrix = new THREE.Matrix4()
  private readonly wetness = new Map<number, number>()
  private readonly shovel: { readonly mesh: THREE.Mesh; readonly item: Item } | null

  constructor(items: readonly Item[]) {
    const [rock, wood, depth] = [createRockMaterial(), createWoodMaterial(), createWoodDepthMaterial()]
    const tool = items.find((item) => item.kind === 'shovel')
    this.shovel = tool ? { mesh: createShovel(), item: tool } : null
    if (this.shovel) this.group.add(this.shovel.mesh)
    this.batches = (Object.keys(ITEM_SHAPES) as ItemKind[]).filter((kind) => kind !== 'shovel').flatMap((kind) =>
      ITEM_SHAPES[kind].flatMap((shape, variant): Batch[] => {
        const own = items.filter((item) => item.kind === kind && item.variant === variant)
        if (own.length === 0) return []
        const geometry = shape.kind === 'rock'
          ? rockGeometry(shape)
          : buildTubes(shape.limbs.map((nodes, n) => ({ nodes, sides: n === 0 ? 8 : 5, phase: variant + n * 0.7 })))
        const mesh = new THREE.InstancedMesh(geometry, shape.kind === 'rock' ? rock : wood, own.length)
        if (shape.kind !== 'rock') mesh.customDepthMaterial = depth
        const look = new THREE.InstancedBufferAttribute(new Float32Array(own.length * 4), 4)
        const shake = new THREE.InstancedBufferAttribute(new Float32Array(own.length * 4), 4)
        geometry.setAttribute('aLook', look)
        geometry.setAttribute('aShake', shake)
        mesh.castShadow = mesh.receiveShadow = true
        mesh.frustumCulled = false
        this.group.add(mesh)
        return [{ mesh, look, shake, items: own }]
      }))
  }

  /** Remember where things were before a physics step, for smooth motion in between. */
  beforeStep(items: Iterable<Item>): void {
    for (const item of items) {
      const [p, q] = [item.body.translation(), item.body.rotation()]
      const pose = this.previous.get(item.id) ?? { position: new THREE.Vector3(), rotation: new THREE.Quaternion() }
      pose.position.set(p.x, p.y, p.z)
      pose.rotation.set(q.x, q.y, q.z, q.w)
      this.previous.set(item.id, pose)
    }
  }

  markWet(id: number): void { this.wetness.set(id, 1) }

  /** Where a thing is drawn, for hands that hold it. */
  poseOf(item: Item, alpha: number): ItemPose {
    const pose = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() }
    this.place(item, alpha, pose.position, pose.rotation)
    return pose
  }

  /** Position between the last two physics steps. */
  private place(item: Item, alpha: number, position: THREE.Vector3, rotation: THREE.Quaternion): void {
    const [p, q] = [item.body.translation(), item.body.rotation()]
    position.set(p.x, p.y, p.z)
    rotation.set(q.x, q.y, q.z, q.w)
    const before = this.previous.get(item.id)
    // Taken out of the backpack or put back at its start: no flight across the forest.
    if (!before || before.position.distanceToSquared(position) > 4) return
    position.lerpVectors(before.position, position.clone(), alpha)
    rotation.slerpQuaternions(before.rotation, rotation.clone(), alpha)
  }

  /** `cover` is the snow on things that have none of their own yet. */
  update(alpha: number, dt: number, cover: number, snowOn: (id: number) => SnowCap | null): void {
    const [position, rotation, size, sky] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3()]
    if (this.shovel) {
      const { mesh, item } = this.shovel
      this.place(item, alpha, mesh.position, mesh.quaternion)
      mesh.visible = item.body.isEnabled()
    }
    for (const { mesh, look, shake, items } of this.batches) {
      items.forEach((item, slot) => {
        this.place(item, alpha, position, rotation)
        // Things in the backpack are drawn with size zero.
        this.matrix.compose(position, rotation, size.setScalar(item.body.isEnabled() ? item.scale : 0))
        mesh.setMatrixAt(slot, this.matrix)
        const wet = Math.max(0, (this.wetness.get(item.id) ?? 0) - dt * 0.03)
        this.wetness.set(item.id, wet)
        const layer = item.kind === 'rock' ? 0 : BARK[item.id % 3]!
        look.setXYZW(slot, layer, wet, item.kind === 'rock' ? item.id * 0.37 : 0, item.id % 4 === 0 ? 0.6 : 0.05)
        const cap = snowOn(item.id)
        const side = cap && sky.copy(cap.up).normalize().applyQuaternion(rotation)
        shake.setXYZW(slot, side?.x ?? 0, side?.y ?? 1, side?.z ?? 0, cap?.amount ?? cover)
      })
      mesh.instanceMatrix.needsUpdate = true
      look.needsUpdate = true
      shake.needsUpdate = true
    }
  }
}
