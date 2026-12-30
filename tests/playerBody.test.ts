import * as THREE from 'three'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { targetEnvironment, type EnvironmentState } from '../src/config/environment'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { quatFromAxis, quatMultiply, vec3, type Vec3 } from '../src/core/math'
import { Companions, type WalkerPose } from '../src/game/companions'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { poseOf } from '../src/physics/touching'
import { clothingFor, IN_THE_PHOTOS, type Clothing } from '../src/player/clothing'
import { WALKED } from '../src/player/dirt'
import { Figure, type Posture } from '../src/player/figure'
import { HALF_CLOSED } from '../src/player/handPose'
import { lookOf, type Look } from '../src/player/look'
import { BODY, EYE, type FigurePose } from '../src/player/skeleton'
import { CLOTH } from '../src/render/bodyShape'
import { CompanionsView } from '../src/render/companionsView'
import type { Skins } from '../src/render/head/skinGeometry'
import { PlayerBody } from '../src/render/playerBody'
import type { Compile } from '../src/render/rehearsal'
import { HANDS_FREE } from './handScene'
import { testSkins } from './heads'

let skins: Skins
beforeAll(async () => {
  await loadRapier()
  skins = await testSkins()
})

const standing: Posture = {
  feet: vec3(0, 0, 0), level: vec3(0, EYE.y, 0), yaw: 0, pitch: 0, motion: vec3(0, 0, 0), grounded: true,
  stride: { count: 0, progress: 0, length: 0.75 }, footing: () => 0, ...HANDS_FREE,
}
const posed = (posture: Partial<Posture> = {}): FigurePose => {
  const figure = new Figure(1, 'hanging')
  return Array.from({ length: 60 }, () => figure.update({ ...standing, ...posture }, STEP)).at(-1)!
}
const weather = (kind: 'overcast' | 'rain', season = DEFAULT_SETTINGS.season): EnvironmentState => targetEnvironment({ ...DEFAULT_SETTINGS, season, weather: kind, intensity: 1 })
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
const allOf = (look: Look) => ({ ...clothesOf(look), ...look.wool, skin: look.face.skin, hair: look.face.hair, eyes: look.face.eyes })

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
    const other = new PlayerBody(skins)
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

  it('gets the colours of a look: of their own, players see no more than clothes and bare hands', () => {
    const [own, other] = [new PlayerBody(), new PlayerBody(skins)]
    for (const name of ['Anna', 'Bob']) {
      const look = lookOf(name)
      own.wear(look)
      other.wear(look)
      expect(coloursOf(own.group)).toEqual({ ...clothesOf(look), hat: undefined, scarf: undefined, skin: look.face.skin, hair: undefined, eyes: undefined })
      expect(coloursOf(other.group)).toEqual(allOf(look))
    }
    expect(allOf(lookOf('Anna'))).not.toEqual(allOf(lookOf('Bob')))
    own.dispose()
    other.dispose()
  })

  it('changes its clothes when all of the new ones are made, and goes on in the old ones until then', () => {
    const DOWN: Clothing = { ...IN_THE_PHOTOS, top: 'down' }
    const [own, look] = [new PlayerBody(), lookOf('Anna')]
    const top = (): number => meshesOf(own.group)[1]!.geometry.getAttribute('aCloth').getX(0)
    own.wear(look, DOWN)
    // The colours do not wait for them.
    expect(coloursOf(own.group).jacket).toEqual(look.jacket)
    expect(top()).toBe(CLOTH.jacket)
    let pictures = 1
    for (; top() !== CLOTH.down && pictures < 20; pictures++) own.wear(look, DOWN)
    expect(pictures).toBeGreaterThan(1)
    expect(pictures).toBeLessThan(10)
    // Now they lie ready.
    own.wear(look, IN_THE_PHOTOS)
    expect(top()).toBe(CLOTH.jacket)
    own.wear(look, DOWN)
    expect(top()).toBe(CLOTH.down)
    own.dispose()
  })

  it('has bare arms in a shirt, which do not get thin where a hand is turned over', () => {
    const own = new PlayerBody(null, clothingFor(weather('overcast', 'summer'), 0))
    const pose = posed()
    const turned: FigurePose = new Map([...pose, ['right:hand', { ...pose.get('right:hand')!, rotation: quatMultiply(pose.get('right:foreArm')!.rotation, quatFromAxis(vec3(0, 1, 0), 2.4)) }]])
    const hands = meshesOf(own.group)[2]!
    const rest = hands.geometry.getAttribute('position')
    const around = Array.from({ length: rest.count }, (_, n) => n).filter((n) => rest.getX(n) > 0 && rest.getY(n) > BODY.wrist - 0.005 && rest.getY(n) < BODY.wrist + 0.06)
    expect(hands.geometry.getAttribute('aCloth').getX(0)).toBe(CLOTH.skin)
    expect(around.length).toBeGreaterThan(100)
    /** How far the skin of the wrist is from the line through the middle of the forearm. */
    const thin = (at: FigurePose): number => {
      own.update(at, true)
      const [elbow, wrist] = [at.get('right:foreArm')!.position, at.get('right:hand')!.position].map(({ x, y, z }) => new THREE.Vector3(x, y, z)) as [THREE.Vector3, THREE.Vector3]
      const bone = new THREE.Line3(elbow, wrist)
      return Math.min(...around.map((n) => { const corner = hands.getVertexPosition(n, new THREE.Vector3()); return corner.distanceTo(bone.closestPointToPoint(corner, false, new THREE.Vector3())) }))
    }
    expect(thin(turned)).toBeGreaterThan(thin(pose) * 0.75)
    own.dispose()
  })

  it('has a hood that lies behind the neck, goes over the head, and shades the face', () => {
    const other = new PlayerBody(skins)
    const pose = posed()
    const shown = (hood: number) => {
      other.update(pose, true, hood)
      const drawn = meshesOf(other.group).filter(({ visible }) => visible)
      // Only cloth of a hood is looked at: what is above the shoulders and belongs to neither hat nor face.
      const hoods = drawn.filter((mesh) => isSeen(mesh) && mesh.geometry.getAttribute('aCloth')?.getX(0) === CLOTH.hood)
      const uniforms: Record<string, THREE.IUniform> = {}
      for (const mesh of drawn) (mesh.material as THREE.Material).onBeforeCompile({ uniforms, vertexShader: '', fragmentShader: '' } as unknown as THREE.WebGLProgramParametersWithUniforms, null!)
      return { count: hoods.length, top: top(cornersOf(hoods)), shadow: top(cornersOf(drawn.filter(throwsShadow))), shade: uniforms.uHood!.value as number }
    }
    const [down, halfway, up] = [shown(0), shown(0.5), shown(1)]
    expect([down.count, halfway.count, up.count]).toEqual([1, 1, 1])
    expect(down.top).toBeLessThan(1.56)
    expect(up.top).toBeGreaterThan(1.79)
    expect(halfway.top).toBeGreaterThan(down.top)
    expect(halfway.top).toBeLessThan(up.top)
    expect([down.shade, up.shade]).toEqual([0, 1])
    // It throws its shadow too: that is higher than the one of the hat.
    expect(up.shadow).toBeGreaterThan(down.shadow)
    other.dispose()
  })

  it('has the hood of the own body only in its shadow', () => {
    const own = new PlayerBody()
    own.update(posed(), true, 1)
    const drawn = meshesOf(own.group).filter(({ visible }) => visible)
    expect(top(cornersOf(drawn.filter(isSeen)))).toBeLessThan(BODY.head)
    const hooded = top(cornersOf(drawn.filter(throwsShadow)))
    own.update(posed(), true, 0)
    expect(hooded).toBeGreaterThan(top(cornersOf(meshesOf(own.group).filter((mesh) => mesh.visible && throwsShadow(mesh)))))
    own.dispose()
  })

  it('throws no shadow of the sun while there is none', () => {
    const other = new PlayerBody(skins)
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
    const other = new PlayerBody(skins)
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
  body: { crouch: 0, twist: 0, drawn: 0, stoop: 0, load: 0, onBlade: 0 }, lunge: null, climb: null, kick: null, hands: { left: null, right: null }, held: [], dirt: WALKED, soil: 0, seat: null,
}
/** Nobody waits longer than so many pictures to see the others. */
const PATIENT = 90
/** Whatever was loaded or built meanwhile arrives. */
const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))
const room = ({ load = () => Promise.resolve(skins), compile, keepsDry }: { load?: () => Promise<Skins>; compile?: Compile; keepsDry?: (place: Vec3) => boolean } = {}) => {
  const physics = new PhysicsWorld()
  physics.addGround(() => 0, { minX: -6, maxX: 6, minZ: -6, maxZ: 6 }, 0.5)
  const [companions, view] = [new Companions(physics), new CompanionsView(load, compile, keepsDry)]
  const picture = (unseen: boolean, environment = weather('overcast')): void => view.update({ companions, physics, environment }, poseOf, 1, STEP, true, unseen)
  const draw = (pictures = 1, environment?: EnvironmentState): void => { for (let n = 0; n < pictures; n++) picture(false, environment) }
  /** Draws until everything has been made that the others are drawn with. */
  const settle = async (): Promise<void> => {
    draw(2)
    await later()
    for (let n = 0; n < PATIENT && !view.isReady; n++) draw()
    expect(view.isReady).toBe(true)
  }
  const bodies = (): readonly THREE.Object3D[] => view.group.children.filter(({ visible }) => visible)
  const drawn = (): readonly THREE.SkinnedMesh[] => bodies().flatMap(meshesOf).filter(({ visible }) => visible)
  /** Of everybody, whether the hood is over the head. */
  const hoodsUp = (): readonly boolean[] => bodies().map((body) => top(cornersOf(meshesOf(body).filter((mesh) => mesh.visible && mesh.geometry.getAttribute('aCloth')?.getX(0) === CLOTH.hood))) > 1.7)
  return { companions, view, picture, draw, settle, bodies, drawn, hoodsUp }
}

describe('the others in the picture', () => {
  it('are nobody for a player who walks alone', () => {
    const { view, draw } = room()
    draw(3)
    expect(view.group.children).toEqual([])
  })

  it('stand where they are, each with a body of their own, and are gone when they leave', async () => {
    const { companions, draw, settle, bodies, drawn } = room()
    companions.receive(4, pose, 0)
    companions.receive(5, { ...pose, feet: vec3(-2, 0, 0), yaw: 0 }, 0)
    await settle()
    draw(60)
    const [first, second] = bodies().map((body) => cornersOf(meshesOf(body), 50))
    for (const { x } of first!) expect(Math.abs(x - 2)).toBeLessThan(1)
    for (const { x } of second!) expect(Math.abs(x + 2)).toBeLessThan(1)
    // Their arms hang. Only their own ones do players carry with the elbows bent, to see something of them.
    expect(Math.min(...second!.map(({ z }) => z))).toBeGreaterThan(-0.3)
    companions.remove(4)
    companions.remove(5)
    draw()
    expect(drawn()).toEqual([])
  })

  it('look the way their names say, each in colours of their own', async () => {
    const { companions, view, draw, settle, bodies } = room()
    const colours = () => bodies().map(coloursOf)
    companions.receive(4, pose, 0)
    companions.receive(5, pose, 0)
    companions.name(4, 'Anna')
    companions.name(5, 'Anna')
    await settle()
    const [anna, other] = [companions.lookOf(4), companions.lookOf(5)]
    expect(colours()).toEqual([allOf(anna), allOf(other)])
    expect(other.jacket).not.toBe(anna.jacket)
    companions.name(5, 'Bob')
    draw()
    expect(colours()).toEqual([allOf(anna), allOf(companions.lookOf(5))])
    expect(companions.lookOf(5).face).toBe(lookOf('Bob').face)
    view.dispose()
  })

  it('dress for the season that comes, each in their own time, and put on a coat when it rains in summer', async () => {
    const { companions, view, draw, settle, bodies } = room()
    const worn = (): readonly number[] => bodies().map((body) => meshesOf(body)[1]!.geometry.getAttribute('aCloth').getX(0))
    const hats = (): readonly number[] => bodies().flatMap((body) => meshesOf(body).map(({ geometry }) => geometry.getAttribute('aCloth')?.getX(0))).filter((cloth) => cloth === CLOTH.hat || cloth === CLOTH.cap)
    companions.receive(4, pose, 0)
    companions.receive(5, pose, 0)
    await settle()
    expect([worn(), hats()]).toEqual([[CLOTH.jacket, CLOTH.jacket], [CLOTH.hat, CLOTH.hat]])
    draw(0.5 / STEP, weather('overcast', 'summer'))
    expect(worn()).toEqual([CLOTH.jacket, CLOTH.jacket])
    draw(6 / STEP, weather('overcast', 'summer'))
    expect([worn(), hats()]).toEqual([[CLOTH.shirt, CLOTH.shirt], [CLOTH.cap, CLOTH.cap]])
    draw(8 / STEP, weather('rain', 'summer'))
    expect(worn()).toEqual([CLOTH.jacket, CLOTH.jacket])
    view.dispose()
  })

  it('put up their hoods when it rains, and those who like it keep them up', async () => {
    const { companions, view, draw, settle, hoodsUp } = room()
    const [bare, hooded] = [true, false].map((wanted) => ['Anna', 'Bob', 'Cleo', 'Dan', 'Eve', 'Finn', 'Gail'].find((name) => lookOf(name).hood !== wanted)!) as [string, string]
    companions.receive(4, pose, 0)
    companions.receive(5, pose, 0)
    companions.name(4, bare)
    companions.name(5, hooded)
    await settle()
    expect(hoodsUp()).toEqual([false, true])
    draw(6 / STEP, weather('rain'))
    expect(hoodsUp()).toEqual([true, true])
    draw(18 / STEP)
    expect(hoodsUp()).toEqual([false, true])
    view.dispose()
  })

  it('need no hood in the rain under a roof that somebody built', async () => {
    const { companions, view, draw, settle, hoodsUp } = room({ keepsDry: ({ x }) => x > 0 })
    const bare = ['Anna', 'Bob', 'Cleo', 'Dan', 'Eve', 'Finn', 'Gail'].filter((name) => !lookOf(name).hood)
    const [inside, outside] = [pose, { ...pose, feet: vec3(-2, 0, 1) }]
    ;[inside, outside].forEach((place, n) => { companions.receive(4 + n, place, 0); companions.name(4 + n, bare[n]!) })
    await settle()
    draw(6 / STEP, weather('rain'))
    expect(hoodsUp()).toEqual([false, true])
    view.dispose()
  })
})

describe('getting ready for others', () => {
  it('is nothing to wait for alone, and begins as soon as somebody may come', async () => {
    let asked = 0
    const { companions, view, draw, settle } = room({ load: () => { asked++; return Promise.resolve(skins) } })
    draw(3)
    expect(view.isReady).toBe(true)
    expect(asked).toBe(0)
    companions.expected = true
    draw()
    expect(view.isReady).toBe(false)
    await settle()
    expect(asked).toBe(1)
    view.dispose()
  })

  it('takes a few pictures behind the loading screen, and small steps for whoever walks already: they would see the picture stop', async () => {
    const picturesWhile = async (unseen: boolean): Promise<number> => {
      const { companions, view, picture } = room()
      companions.expected = true
      picture(unseen)
      await later()
      let pictures = 1
      for (; !view.isReady && pictures < PATIENT; pictures++) picture(unseen)
      view.dispose()
      return pictures
    }
    expect(await picturesWhile(true)).toBeLessThan(6)
    expect(await picturesWhile(false)).toBeGreaterThan(15)
  })

  it('goes on in small steps when the walk had to begin before the faces came', async () => {
    let arrive = (): void => undefined
    const { companions, view, picture, draw, drawn } = room({ load: () => new Promise((resolve) => { arrive = () => resolve(skins) }) })
    companions.expected = true
    for (let n = 0; n < 5; n++) picture(true)
    arrive()
    await later()
    let pictures = 0
    for (; !view.isReady && pictures < PATIENT; pictures++) {
      draw()
      expect(drawn().length).toBeLessThanOrEqual(1)
    }
    expect(pictures).toBeGreaterThan(15)
    view.dispose()
  })

  it('leaves the walk alone when something breaks while it is made', async () => {
    const { companions, view, picture, draw, drawn } = room({ compile: () => { throw new Error('out of memory') } })
    companions.receive(4, pose, 0)
    draw()
    await later()
    // It is reported once. The pictures after it are drawn as ever, only without the others.
    expect(() => draw(PATIENT)).toThrow('out of memory')
    draw(3)
    picture(true)
    expect(view.isReady).toBe(false)
    expect(drawn()).toEqual([])
    view.dispose()
    expect(view.group.children).toEqual([])
  })

  it.each([{ where: 'in the walk', unseen: false }, { where: 'behind the loading screen', unseen: true }])('draws every material once $where, wherever the player looks, but as nothing: every corner is in the same place', async ({ unseen }) => {
    const { companions, view, picture, draw, drawn } = room()
    companions.expected = true
    picture(unseen)
    await later()
    const seen = new Set<THREE.Material>()
    for (let n = 0; n < PATIENT && !view.isReady; n++) {
      // One at a time where the picture is seen: each may stop it for a moment.
      if (!unseen) expect(drawn().length).toBeLessThanOrEqual(1)
      for (const mesh of drawn()) {
        seen.add(mesh.material as THREE.Material)
        expect(mesh.frustumCulled).toBe(false)
        expect(new THREE.Box3().setFromPoints([...cornersOf([mesh], 40)]).getSize(new THREE.Vector3()).length()).toBeLessThan(1e-6)
      }
      picture(unseen)
    }
    expect(drawn()).toEqual([])
    companions.receive(4, pose, 0)
    draw()
    // As many as somebody has who really is there.
    expect(seen.size).toBe(new Set(meshesOf(view.group.children.at(-1)!).map(({ material }) => material)).size)
    // It stays on the graphics card as long as the view does: nobody has to wait for the shaders again after others left.
    expect(view.group.children).toHaveLength(2)
    view.dispose()
    expect(view.group.children).toEqual([])
  })

  it('has the shaders built while pictures go on, and shows nobody before that', async () => {
    let built = (): void => undefined
    const { companions, view, draw, settle, drawn } = room({ compile: () => new Promise<void>((resolve) => { built = resolve }) })
    companions.receive(4, pose, 0)
    draw(2)
    await later()
    draw(PATIENT)
    expect(view.isReady).toBe(false)
    expect(drawn()).toEqual([])
    built()
    await settle()
    expect(drawn().length).toBeGreaterThan(0)
    view.dispose()
  })

  it('shows the others even if a shader could not be built ahead', async () => {
    const { companions, view, draw, settle, drawn } = room({ compile: () => Promise.reject(new Error('no shader')) })
    companions.receive(4, pose, 0)
    draw(2)
    await later()
    draw(PATIENT)
    await settle()
    expect(drawn().length).toBeGreaterThan(0)
    view.dispose()
  })

  it('asks for the faces again when they could not be loaded', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let asked = 0
    const { companions, view, draw, settle, drawn } = room({ load: () => (++asked === 1 ? Promise.reject(new Error('no connection')) : Promise.resolve(skins)) })
    companions.receive(4, pose, 0)
    draw(2)
    await later()
    // Not in every picture: that would be a flood.
    draw(PATIENT)
    expect(asked).toBe(1)
    expect(said).toHaveBeenCalledTimes(1)
    draw(6 / STEP)
    await settle()
    expect(asked).toBe(2)
    expect(drawn().length).toBeGreaterThan(0)
    said.mockRestore()
    view.dispose()
  })
})
