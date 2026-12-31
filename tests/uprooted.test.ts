import { describe, expect, it } from 'vitest'
import { distance, dot, scale, sub } from '../src/core/math'
import { forestMark } from '../src/game/savedWalk'
import { earthWallGeometry } from '../src/render/earthWall'
import { GROUND_TILES } from '../src/render/groundTiles'
import { landShare } from '../src/world/land/land'
import { createLayout } from '../src/world/layout'
import { edgeAt, wallPoint } from '../src/world/rootWall'
import { terrainHeight, terrainMasks, wornDownAt } from '../src/world/terrain'
import { hollowDepth, UPROOTED, type Uprooted } from '../src/world/uprooted'
import { grownOn } from '../src/world/woodDetail'

const layout = createLayout()
const walls = layout.wood.flatMap((piece) => (piece.wall ? [{ piece, wall: piece.wall }] : []))
const trees: readonly (readonly [string, Uprooted])[] = Object.entries(UPROOTED)
/** A place seen from the foot of the tree: so far away from the trunk, and so far across. */
const placeAt = ({ foot, crown }: Uprooted, back: number, across: number): readonly [number, number] => {
  const long = Math.hypot(foot[0] - crown[0], foot[1] - crown[1])
  const [dx, dz] = [(foot[0] - crown[0]) / long, (foot[1] - crown[1]) / long]
  return [foot[0] + dx * back - dz * across, foot[1] + dz * back + dx * across]
}
const wallOf = ({ foot }: Uprooted) => walls.find(({ wall }) => Math.hypot(wall.middle.x - foot[0], wall.middle.z - foot[1]) < 0.01)!
/** All around a wall, on both faces and at the edge. */
const surfaceOf = (tree: Uprooted) => Array.from({ length: 72 }, (_, n) => (n / 72) * Math.PI * 2).flatMap((angle) => [[1, 0], [0.7, 1], [0.7, -1]].map(([out, face]) => wallPoint(wallOf(tree).wall, angle, out!, face!)))

describe('a tree that was torn out with its roots', () => {
  it('has its wall of earth where the hollow is, everywhere along the stream', () => {
    expect(walls.filter(({ wall }) => landShare(wall.middle.x, wall.middle.z) === 0)).toHaveLength(trees.length)
    for (const [name, tree] of trees) expect(wallOf(tree), name).toBeDefined()
  })

  it('has a wall on the land beside the valley too, which sticks in the ground without a hollow', () => {
    const onLand = walls.filter(({ wall }) => landShare(wall.middle.x, wall.middle.z) > 0)
    expect(onLand.length).toBeGreaterThan(5)
    for (const { wall } of onLand) {
      const { x, y, z } = wall.middle
      expect(hollowDepth(x, z)).toBe(0)
      expect(y - terrainHeight(x, z)).toBeGreaterThan(0)
      for (let angle = Math.PI; angle < Math.PI * 2; angle += 0.1) for (const face of [-1, 0, 1]) {
        const p = wallPoint(wall, angle, 1, face)
        if (Math.abs(Math.cos(angle)) * edgeAt(wall, angle) < wall.radius * 0.85) expect(p.y, `at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(terrainHeight(p.x, p.z))
      }
    }
  })

  it.each(trees)('left a small hollow where it stood: %s', (_, tree) => {
    const { radius, deep } = tree
    const deepest = Math.max(...Array.from({ length: 30 }, (__, n) => wornDownAt(...placeAt(tree, n * 0.05 * radius, 0))))
    expect(deepest).toBeGreaterThan(deep * 0.85)
    expect(deepest).toBeLessThanOrEqual(deep + 1e-9)
    // The trunk lies on ground that stayed, and so does everything further away.
    expect(hollowDepth(...tree.foot)).toBe(0)
    expect(hollowDepth(...tree.crown)).toBe(0)
    for (const [back, across] of [[2.4, 0], [0.7, 1.9], [0.7, -1.9], [-0.5, 0]]) expect(hollowDepth(...placeAt(tree, back! * radius, across! * radius))).toBe(0)
  })

  it.each(trees)('lets people walk out of its hollow, away from the wall: %s', (_, tree) => {
    for (let back = 0.5; back < tree.radius * 2; back += 0.1) {
      const [now, next] = [back, back + 0.1].map((at) => hollowDepth(...placeAt(tree, at, 0))) as [number, number]
      expect((now - next) / 0.1, `${back.toFixed(1)} m behind the wall`).toBeLessThan(0.65)
    }
  })

  it('left bare earth at the foot of its wall', () => {
    for (const [name, tree] of trees) expect(terrainMasks(...placeAt(tree, tree.thickness * 0.8, 0)).soil + terrainMasks(...placeAt(tree, tree.thickness * 0.8, 0)).sand, name).toBeGreaterThan(0.6)
  })

  it('has nothing else standing or lying in its hollow', () => {
    const others = [...layout.trees, ...layout.boulders, ...layout.wood.filter(({ solid, form }) => solid && form).flatMap(({ nodes }) => nodes)]
    expect(others.filter(({ x, z }) => hollowDepth(x, z) > 0.02)).toEqual([])
  })

  it.each(trees)('sticks in the ground with the lower part of its roots: %s', (_, tree) => {
    const { wall } = wallOf(tree)
    const surface = surfaceOf(tree)
    // No light shines through below it: wherever its lower edge is, it is below the ground, also in the hollow.
    for (let angle = Math.PI; angle < Math.PI * 2; angle += 0.05) for (const face of [-1, 0, 1]) {
      const { x, y, z } = wallPoint(wall, angle, 1, face)
      if (Math.abs(Math.cos(angle)) * edgeAt(wall, angle) < wall.radius * 0.85) expect(y, `at ${angle.toFixed(2)}`).toBeLessThan(terrainHeight(x, z) - 0.05)
    }
    // It stands higher than the trunk, and is as broad on the ground as above.
    expect(Math.max(...surface.map(({ y }) => y)) - wall.middle.y).toBeGreaterThan(wall.radius * 0.8)
    const widthAt = (above: number): number => {
      const across = surface.filter(({ x, y, z }) => Math.abs(y - terrainHeight(x, z) - above) < 0.15).map((p) => dot(sub(p, wall.middle), wall.side))
      return Math.max(...across) - Math.min(...across)
    }
    expect(widthAt(0.1)).toBeGreaterThan(wall.radius * 1.7)
    // Its upper edge is torn, not turned on a lathe.
    const edges = Array.from({ length: 40 }, (__, n) => edgeAt(wall, 0.4 + (n / 39) * 2.3))
    expect(Math.max(...edges) - Math.min(...edges)).toBeGreaterThan(wall.radius * 0.15)
  })

  it.each(trees)('has roots that hang free, and others that still hold in the ground: %s', (_, tree) => {
    const { piece, wall } = wallOf(tree)
    const roots = grownOn(piece)
    expect(grownOn(piece)).toEqual(roots)
    const depthOf = (p: { readonly x: number; readonly y: number; readonly z: number }): number => terrainHeight(p.x, p.z) - p.y
    const inGround = roots.filter(({ nodes }) => depthOf(nodes[0]!) < 0 && depthOf(nodes.at(-1)!) > 0.03)
    expect(inGround.length).toBeGreaterThan(5)
    const free = roots.filter(({ nodes }) => depthOf(nodes.at(-1)!) < -0.02 && distance(nodes.at(-1)!, wall.middle) > wall.radius * 0.6)
    expect(free.length).toBeGreaterThan(20)
    for (const { solid, nodes } of roots) {
      expect(solid).toBe(false)
      expect(distance(nodes[0]!, wall.middle)).toBeLessThan(wall.radius * 1.6)
    }
  })

  it('is drawn as a closed surface that looks outward', () => {
    for (const { piece, wall } of walls) {
      const geometry = earthWallGeometry(wall, piece)
      const [position, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')]
      const outward = Array.from({ length: position.count }, (_, n) => {
        const from = { x: position.getX(n) - wall.middle.x, y: position.getY(n) - wall.middle.y, z: position.getZ(n) - wall.middle.z }
        return dot(from, { x: normal.getX(n), y: normal.getY(n), z: normal.getZ(n) })
      })
      expect(outward.filter((v) => v > 0).length / outward.length).toBeGreaterThan(0.85)
      for (const name of ['uv', 'aTwig', 'aLook', 'aShake']) expect(geometry.getAttribute(name).count).toBe(position.count)
    }
  })

  it('carries a picture of earth that is as large as real earth, and nowhere drawn out or squeezed to streaks', () => {
    for (const { piece, wall } of walls) {
      const { index, attributes: { position, uv } } = earthWallGeometry(wall, piece)
      const corner = (n: number) => ({ x: position!.getX(n), y: position!.getY(n), z: position!.getZ(n) })
      let [all, streaked, wrongSize] = [0, 0, 0]
      for (let n = 0; n < index!.count; n += 3) {
        const [a, b, c] = [index!.getX(n), index!.getX(n + 1), index!.getX(n + 2)]
        const [ab, ac] = [sub(corner(b), corner(a)), sub(corner(c), corner(a))]
        const [ub, vb, uc, vc] = [uv!.getX(b) - uv!.getX(a), uv!.getY(b) - uv!.getY(a), uv!.getX(c) - uv!.getX(a), uv!.getY(c) - uv!.getY(a)]
        const area = Math.sqrt(Math.max(0, dot(ab, ab) * dot(ac, ac) - dot(ab, ac) ** 2)) / 2
        const turn = ub * vc - uc * vb
        // Metres that one picture covers along its two edges, and how much both of them lean on each other.
        const [across, down] = [sub(scale(ab, vc / turn), scale(ac, vb / turn)), sub(scale(ac, ub / turn), scale(ab, uc / turn))]
        const [e, f, g] = [dot(across, across), dot(across, down), dot(down, down)]
        const [middle, spread] = [(e + g) / 2, Math.hypot((e - g) / 2, f)]
        const [longest, shortest] = [Math.sqrt(middle + spread), Math.sqrt(Math.max(0, middle - spread))]
        all += area
        if (!(longest < shortest * 1.9)) streaked += area
        const metres = GROUND_TILES[piece.skin === 'clay' ? 'CLAY' : 'SOIL'].metres
        if (!(shortest > metres * 0.95 && shortest < metres * 1.05)) wrongSize += area
      }
      const where = `at ${wall.middle.x.toFixed(0)}`
      expect(streaked / all, where).toBeLessThan(0.02)
      expect(wrongSize / all, where).toBeLessThan(0.02)
    }
  })

  it('changes nothing that saved walks count on', () => {
    // The mark of the forest since the footbridge stands at the end of the path, and the mountain above a glade. Another one ends every walk of the players.
    expect(forestMark(layout)).toBe('1hrvbde')
  })
})
