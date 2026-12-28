import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { FROG_LOOKS } from '../src/config/frogs'
import { between, createRandom } from '../src/core/random'
import { buildBody } from '../src/render/animals/shells'
import { drawnHeightAt } from '../src/render/frogs/drawnGround'
import { ARM, frogBody, JOINTS, LEG, SIZE } from '../src/render/frogs/frogBody'
import { FrogFigure } from '../src/render/frogs/frogFigure'
import { moveFrog } from '../src/render/frogs/frogMoves'
import { STANCES, type PoseName } from '../src/render/frogs/frogPoses'
import { Creature, traitsOf, type FrogDoing } from '../src/sim/frogs/frog'
import { stripIndex } from '../src/world/gridLevels'
import { terrainHeight } from '../src/world/terrain'
import { makeStrip, terrainGrid, type StripPoints } from '../src/world/terrainStrips'
import { TreeIndex } from '../src/world/woods'

const bodies = new Map(FROG_LOOKS.map((look) => [look, buildBody(frogBody(look))]))
const material = new THREE.MeshBasicMaterial()

/** All points of a frog in a pose: how high they are above what it sits or floats on, and to which joint they belong. */
const pointsIn = (figure: FrogFigure): readonly { readonly at: THREE.Vector3; readonly joint: string }[] => {
  const { mesh } = figure
  mesh.updateMatrixWorld(true)
  mesh.skeleton.update()
  const joints = mesh.geometry.getAttribute('skinIndex')
  return Array.from({ length: joints.count }, (_, n) => ({ at: mesh.getVertexPosition(n, new THREE.Vector3()), joint: JOINTS[joints.getX(n)]!.name }))
}
const figureIn = (pose: PoseName): FrogFigure => {
  const figure = new FrogFigure(bodies.get('moorFrog')!, material)
  figure.toward(STANCES[pose], STANCES[pose], 0, 1)
  figure.settle()
  return figure
}
const lowest = (points: ReturnType<typeof pointsIn>, joint: string): number => Math.min(...points.filter((point) => point.joint.startsWith(joint)).map(({ at }) => at.y))
const highest = (points: ReturnType<typeof pointsIn>, joint: string): number => Math.max(...points.filter((point) => point.joint.startsWith(joint)).map(({ at }) => at.y))
const placeOf = (figure: FrogFigure, joint: string): THREE.Vector3 => figure.mesh.skeleton.bones[JOINTS.findIndex(({ name }) => name === joint)]!.position

describe('the body of a frog', () => {
  it.each(FROG_LOOKS)('is whole: %s', (look) => {
    const { index, attributes } = bodies.get(look)!
    const { position, skinIndex, skinWeight, normal, aCoat } = attributes as Record<string, THREE.BufferAttribute>
    expect(Math.max(...index!.array)).toBe(position!.count - 1)
    for (const attribute of [position, normal, aCoat, skinWeight]) expect(Array.from(attribute!.array).every(Number.isFinite)).toBe(true)
    for (let n = 0; n < position!.count; n++) {
      expect(skinWeight!.getX(n) + skinWeight!.getY(n) + skinWeight!.getZ(n) + skinWeight!.getW(n)).toBeCloseTo(1, 2)
      expect(Math.max(skinIndex!.getX(n), skinIndex!.getY(n), skinIndex!.getZ(n), skinIndex!.getW(n))).toBeLessThan(JOINTS.length)
    }
  })

  it('has few enough triangles for something so small', () => {
    expect(bodies.get('waterFrog')!.index!.count / 3).toBeLessThan(9000)
  })

  it('is as long as frogs are, and green ones are the largest', () => {
    const { position } = bodies.get('moorFrog')!.attributes as Record<string, THREE.BufferAttribute>
    const trunk = pointsIn(figureIn('closed')).filter(({ joint }) => ['hips', 'chest', 'head'].includes(joint)).map(({ at }) => at.x)
    const long = Math.max(...trunk) - Math.min(...trunk)
    expect(position!.count).toBeGreaterThan(1000)
    expect(long * SIZE.moorFrog).toBeGreaterThan(0.055)
    expect(long * SIZE.moorFrog).toBeLessThan(0.08)
    expect(SIZE.waterFrog).toBeGreaterThan(SIZE.moorFrog)
  })
})

describe('how it holds itself', () => {
  it.each(['sit', 'crouch'] as const)('stands on hands and feet and sinks nowhere into the ground: %s', (pose) => {
    const points = pointsIn(figureIn(pose))
    for (const joint of ['foot', 'hand']) {
      expect(lowest(points, joint)).toBeGreaterThan(-0.003)
      expect(lowest(points, joint)).toBeLessThan(0.002)
    }
    expect(Math.min(...points.map(({ at }) => at.y))).toBeGreaterThan(-0.003)
    // Its head is higher than its back end.
    expect(highest(points, 'head')).toBeGreaterThan(highest(points, 'hips') + 0.004)
  })

  it('looks out of the water with its eyes and has everything else below', () => {
    const points = pointsIn(figureIn('float'))
    expect(highest(points, 'head')).toBeGreaterThan(0.003)
    for (const joint of ['foot', 'hand', 'shank', 'forearm']) expect(highest(points, joint)).toBeLessThan(0)
    expect(highest(points, 'hips')).toBeLessThan(0.002)
  })

  it('stretches in a leap: its feet are far behind it, and far apart when they are drawn in', () => {
    const [flies, sits] = [figureIn('leap'), figureIn('sit')]
    expect(placeOf(flies, 'footRight').x).toBeLessThan(placeOf(flies, 'hips').x - 0.06)
    expect(placeOf(sits, 'footRight').x).toBeGreaterThan(placeOf(sits, 'hips').x - 0.03)
    expect(placeOf(sits, 'footRight').z).toBeGreaterThan(0.012)
  })

  it('has two sides that mirror each other, and limbs that stay as long as they are', () => {
    for (const pose of Object.keys(STANCES) as readonly PoseName[]) {
      const figure = figureIn(pose)
      for (const { pieces } of [LEG, ARM]) pieces.forEach(([name], n) => {
        const [right, left] = [placeOf(figure, `${name}Right`), placeOf(figure, `${name}Left`)]
        expect(left.x).toBeCloseTo(right.x, 6)
        expect(left.y).toBeCloseTo(right.y, 6)
        expect(left.z).toBeCloseTo(-right.z, 6)
        if (n > 0) expect(right.distanceTo(placeOf(figure, `${pieces[n - 1]![0]}Right`))).toBeCloseTo(pieces[n - 1]![1], 6)
      })
    }
  })
})

describe('how it moves', () => {
  const frogThat = (doing: FrogDoing, lasts = 1): Creature => {
    const frog = new Creature(1, 'waterFrog', 'waterFrog', true, traitsOf(createRandom(4), true))
    frog.begin(doing, lasts)
    return frog
  }
  /** Lets time pass and returns where a joint was in every picture. */
  const watch = (doing: FrogDoing, seconds: number, joint: string, change: (frog: Creature) => void = () => {}): readonly THREE.Vector3[] => {
    const [figure, frog] = [new FrogFigure(bodies.get('waterFrog')!, material), frogThat(doing, seconds)]
    change(frog)
    moveFrog(figure, frog, 0, Infinity)
    return Array.from({ length: Math.round(seconds * 60) }, (_, n) => {
      frog.since = n / 60
      moveFrog(figure, frog, n / 60, 1 / 60)
      return placeOf(figure, joint).clone()
    })
  }

  it.each(['sits', 'leaps', 'dives', 'rises', 'floats', 'swims', 'climbs'] as const)('never jerks: %s', (doing) => {
    for (const joint of ['footRight', 'handLeft', 'head']) {
      const places = watch(doing, 2, joint)
      // A foot that kicks goes at two metres per second.
      for (let n = 1; n < places.length; n++) expect(places[n]!.distanceTo(places[n - 1]!)).toBeLessThan(0.035)
    }
  })

  it('kicks once with every stroke', () => {
    const feet = watch('swims', 3.4, 'footRight').map(({ x }) => x)
    const [near, far] = [Math.max(...feet), Math.min(...feet)]
    const middle = (near + far) / 2
    expect(near - far).toBeGreaterThan(0.04)
    const kicks = feet.filter((x, n) => n > 0 && feet[n - 1]! > middle && x <= middle).length
    expect(kicks).toBe(4)
  })

  it('hardly moves while it sits', () => {
    const places = watch('sits', 4, 'head')
    for (const place of places) expect(place.distanceTo(places[0]!)).toBeLessThan(0.0005)
  })

  it('blows up two sacs beside its mouth when it calls', () => {
    const sacsWhile = (calling: number): number => {
      const [figure, frog] = [new FrogFigure(bodies.get('waterFrog')!, material), frogThat('floats')]
      frog.calling = calling
      moveFrog(figure, frog, 0.1, 1)
      return figure.sacs
    }
    expect(sacsWhile(0)).toBe(0)
    expect(sacsWhile(0.5)).toBeGreaterThan(0.6)
  })
})

describe('where it sits', () => {
  /** One strip of the ground at the pond, as triangles. */
  const groundAt = (cell: number, x: number): THREE.Mesh => {
    const grid = terrainGrid(cell)
    const work = makeStrip(grid, new TreeIndex(), Math.floor((x - grid.from) / grid.length), false)
    let made = work.next()
    while (!made.done) made = work.next()
    const { position, rows, columns, even } = made.value as StripPoints
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(position, 3))
    geometry.setIndex(new THREE.BufferAttribute(stripIndex({ rows, columns, even, level: 0, before: 0, after: 0 }), 1))
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
  }

  it.each([0.25, 0.1])('knows the height of the ground as it is drawn: a point every %s m', (cell) => {
    const [ground, random, ray] = [groundAt(cell, 132), createRandom(3), new THREE.Raycaster()]
    ground.geometry.computeBoundingBox()
    const { min, max } = ground.geometry.boundingBox!
    let furthest = 0
    for (let n = 0; n < 25; n++) {
      const [x, z] = [between(random, min.x + 0.3, max.x - 0.3), between(random, -10, 10)]
      ray.set(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0))
      const seen = ray.intersectObject(ground)[0]!.point.y
      expect(drawnHeightAt({ heightAt: terrainHeight, cell }, x, z)).toBeCloseTo(seen, 3)
      furthest = Math.max(furthest, Math.abs(seen - terrainHeight(x, z)))
    }
    // With few points it is worth asking for.
    if (cell === 0.25) expect(furthest).toBeGreaterThan(0.002)
  })
})
