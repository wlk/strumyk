import * as THREE from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { Companions, type WalkerPose } from '../src/game/companions'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { Figure, type Posture } from '../src/player/figure'
import { HALF_CLOSED } from '../src/player/handPose'
import { lookOf, type Look } from '../src/player/look'
import { poseOf } from '../src/player/pickUp'
import { BODY, EYE, type FigurePose } from '../src/player/skeleton'
import { CompanionsView } from '../src/render/companionsView'
import { PlayerBody } from '../src/render/playerBody'
import { HANDS_FREE } from './handScene'

beforeAll(loadRapier)

const standing: Posture = {
  feet: vec3(0, 0, 0), level: vec3(0, EYE.y, 0), yaw: 0, pitch: 0, motion: vec3(0, 0, 0), grounded: true,
  stride: { count: 0, progress: 0, length: 0.75 }, footing: () => 0, ...HANDS_FREE,
}
const posed = (posture: Partial<Posture> = {}): FigurePose => {
  const figure = new Figure(1, 'hanging')
  return Array.from({ length: 60 }, () => figure.update({ ...standing, ...posture }, STEP)).at(-1)!
}
const meshesOf = (group: THREE.Object3D): readonly THREE.SkinnedMesh[] => {
  const meshes: THREE.SkinnedMesh[] = []
  group.traverse((object) => { if (object instanceof THREE.SkinnedMesh) meshes.push(object) })
  return meshes
}
const isSeen = ({ material }: THREE.SkinnedMesh): boolean => (material as THREE.Material).colorWrite
const throwsShadow = ({ castShadow }: THREE.SkinnedMesh): boolean => castShadow
/** The corners as the graphics card would place them, only some of them. */
const cornersOf = (meshes: readonly THREE.SkinnedMesh[], every = 5): readonly THREE.Vector3[] =>
  meshes.flatMap((mesh) => Array.from({ length: Math.floor(mesh.geometry.getAttribute('position').count / every) }, (_, n) => mesh.getVertexPosition(n * every, new THREE.Vector3())))
const top = (corners: readonly THREE.Vector3[]): number => Math.max(...corners.map(({ y }) => y))
const back = (corners: readonly THREE.Vector3[]): number => Math.max(...corners.map(({ z }) => z))
/** The colours that the shaders of a body are given when the graphics card asks for them. */
const coloursOf = (group: THREE.Object3D) => {
  const uniforms: Record<string, THREE.IUniform> = {}
  const shader = { uniforms, vertexShader: '', fragmentShader: '' }
  for (const { material } of meshesOf(group)) (material as THREE.Material).onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null!)
  const colour = (name: string): readonly number[] | undefined => (uniforms[name]?.value as THREE.Vector3 | undefined)?.toArray()
  return { jacket: colour('uJacket'), trousers: colour('uTrousers'), hat: colour('uHat'), scarf: colour('uScarf'), skin: colour('uSkin'), hair: colour('uHair'), eyes: colour('uEyes') }
}
const clothesOf = ({ jacket, trousers }: Look) => ({ jacket, trousers })
const allOf = (look: Look) => ({ ...clothesOf(look), ...look.wool, ...look.face })

describe('the body of a walker in the picture', () => {
  it('has no head and no backpack for the one who looks out of it, but both are in its shadow', () => {
    const own = new PlayerBody()
    own.update(posed(), true)
    const meshes = meshesOf(own.group)
    const [seen, shadow] = [cornersOf(meshes.filter(isSeen)), cornersOf(meshes.filter(throwsShadow))]
    expect(top(seen)).toBeLessThan(BODY.head)
    expect(back(seen)).toBeLessThan(0.2)
    expect(top(shadow)).toBeGreaterThan(1.75)
    expect(back(shadow)).toBeGreaterThan(0.25)
    own.dispose()
  })

  it('has both for everybody else, and the face does not lie in its own shadow', () => {
    const other = new PlayerBody(false)
    other.update(posed(), true)
    const meshes = meshesOf(other.group)
    const [seen, shadow] = [cornersOf(meshes.filter(isSeen)), cornersOf(meshes.filter(throwsShadow))]
    expect(top(seen)).toBeGreaterThan(1.76)
    expect(back(seen)).toBeGreaterThan(0.25)
    expect(top(shadow)).toBeGreaterThan(1.75)
    // From the front the tip of the nose is the first thing that light meets.
    const ahead = (corners: readonly THREE.Vector3[]): number => Math.min(...corners.filter(({ y }) => y > BODY.head).map(({ z }) => z))
    expect(ahead(shadow)).toBeGreaterThan(ahead(seen) + 0.005)
    other.dispose()
  })

  it('gets the colours of a look: of their own, players see no more than jacket and trousers', () => {
    const [own, other] = [new PlayerBody(), new PlayerBody(false)]
    for (const name of ['Anna', 'Bob']) {
      const look = lookOf(name)
      own.wear(look)
      other.wear(look)
      expect(coloursOf(own.group)).toEqual({ ...clothesOf(look), hat: undefined, scarf: undefined, skin: undefined, hair: undefined, eyes: undefined })
      expect(coloursOf(other.group)).toEqual(allOf(look))
    }
    expect(allOf(lookOf('Anna'))).not.toEqual(allOf(lookOf('Bob')))
    own.dispose()
    other.dispose()
  })

  it('throws no shadow of the sun while there is none', () => {
    const other = new PlayerBody(false)
    other.update(posed(), false)
    expect(meshesOf(other.group).filter(throwsShadow)).toEqual([])
    other.dispose()
  })

  it('is always drawn for the player who looks out of it, wherever that is', () => {
    const own = new PlayerBody()
    own.update(posed({ feet: vec3(40, 3, -7), level: vec3(40, 3 + EYE.y, -7), footing: () => 3 }), true)
    for (const mesh of meshesOf(own.group)) {
      expect(mesh.frustumCulled).toBe(false)
      // What is close is drawn first, and hides the rest.
      expect(mesh.boundingSphere!.center.distanceTo(new THREE.Vector3(40, 4, -7))).toBeLessThan(0.5)
    }
    own.dispose()
  })

  it('is not drawn where nobody can see it: a ball around it says where it is', () => {
    const other = new PlayerBody(false)
    const hand = { position: vec3(0.3, 2.1, -0.2), rotation: { x: 0, y: 0, z: 0, w: 1 } }
    const postures: readonly Partial<Posture>[] = [
      {}, { level: vec3(0, 0.86, 0), crouch: 1 }, { drawn: 1, twist: -0.6 }, { grounded: false, pitch: -1.3 },
      { grips: { left: null, right: { ...hand, fingers: HALF_CLOSED } } },
    ]
    for (const posture of postures) {
      const far = vec3(40, 3, -7)
      other.update(posed({ ...posture, feet: far, level: vec3(40, 3 + (posture.level?.y ?? EYE.y), -7), footing: () => 3 }), true)
      for (const mesh of meshesOf(other.group)) {
        expect(mesh.frustumCulled).toBe(true)
        const { center, radius } = mesh.boundingSphere!
        expect(radius).toBeLessThan(1.6)
        for (const corner of cornersOf([mesh], 23)) expect(corner.distanceTo(center)).toBeLessThan(radius)
      }
    }
    other.dispose()
  })
})

const pose: WalkerPose = {
  feet: vec3(2, 0, 1), yaw: 0.4, pitch: -0.1, eyes: vec3(0, EYE.y, 0), motion: vec3(0, 0, 0), grounded: true, stride: { count: 0, progress: 0, length: 0.75 }, pace: 'walk',
  body: { crouch: 0, twist: 0, drawn: 0, stoop: 0, load: 0 }, lunge: null, climb: null, kick: null, hands: { left: null, right: null }, held: [], soil: 0,
}
const room = () => {
  const physics = new PhysicsWorld()
  physics.addGround(() => 0, { minX: -6, maxX: 6, minZ: -6, maxZ: 6 }, 0.5)
  const [companions, view] = [new Companions(physics), new CompanionsView()]
  const draw = (pictures = 1): void => { for (let n = 0; n < pictures; n++) view.update({ companions, physics }, poseOf, 1, STEP, true) }
  const drawn = (): readonly THREE.SkinnedMesh[] => view.group.children.filter(({ visible }) => visible).flatMap(meshesOf)
  return { companions, view, draw, drawn }
}

describe('the others in the picture', () => {
  it('are nobody for a player who walks alone', () => {
    const { view, draw } = room()
    draw(3)
    expect(view.group.children).toEqual([])
  })

  it('stand where they are, each with a body of their own, and are gone when they leave', () => {
    const { companions, draw, drawn, view } = room()
    companions.receive(4, pose, 0)
    companions.receive(5, { ...pose, feet: vec3(-2, 0, 0), yaw: 0 }, 0)
    draw(60)
    const [first, second] = view.group.children.map((body) => cornersOf(meshesOf(body), 50))
    for (const { x } of first!) expect(Math.abs(x - 2)).toBeLessThan(1)
    for (const { x } of second!) expect(Math.abs(x + 2)).toBeLessThan(1)
    // Their arms hang. Only their own ones do players carry with the elbows bent, to see something of them.
    expect(Math.min(...second!.map(({ z }) => z))).toBeGreaterThan(-0.3)
    companions.remove(4)
    companions.remove(5)
    draw()
    expect(drawn()).toEqual([])
  })

  it('look the way their names say, each in colours of their own', () => {
    const { companions, view, draw } = room()
    const colours = () => view.group.children.map(coloursOf)
    companions.receive(4, pose, 0)
    companions.receive(5, pose, 0)
    companions.name(4, 'Anna')
    companions.name(5, 'Anna')
    draw()
    const [anna, other] = [companions.lookOf(4), companions.lookOf(5)]
    expect(colours()).toEqual([allOf(anna), allOf(other)])
    expect(other.jacket).not.toBe(anna.jacket)
    companions.name(5, 'Bob')
    draw()
    expect(colours()).toEqual([allOf(anna), allOf(companions.lookOf(5))])
    expect(companions.lookOf(5).face).toBe(lookOf('Bob').face)
    view.dispose()
  })

  it('come without a stop of the picture: shapes and shaders are made as soon as there is a room', () => {
    const { companions, view, draw, drawn } = room()
    companions.expected = true
    draw()
    // Drawn, wherever the player looks, but as nothing: every corner is in the same place.
    expect(drawn().some((mesh) => !isSeen(mesh))).toBe(true)
    for (const mesh of drawn()) {
      expect(mesh.frustumCulled).toBe(false)
      expect(new THREE.Box3().setFromPoints([...cornersOf([mesh], 40)]).getSize(new THREE.Vector3()).length()).toBeLessThan(1e-6)
    }
    draw(30)
    expect(drawn()).toEqual([])
    // Its shader stays on the graphics card as long as the view does: nobody has to wait for it again after others left.
    companions.receive(2, pose, 0)
    draw()
    companions.remove(2)
    draw()
    expect(meshesOf(view.group).length).toBeGreaterThan(0)
    view.dispose()
    expect(view.group.children).toEqual([])
  })
})
