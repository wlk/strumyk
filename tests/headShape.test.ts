import { beforeAll, describe, expect, it } from 'vitest'
import { add, quatFromAxis, rotate, sub, vec3, type Vec3 } from '../src/core/math'
import { FACES } from '../src/player/face'
import { LID } from '../src/player/headPose'
import { BODY, BONES, EYE, signOf, SIDES } from '../src/player/skeleton'
import { CLOTH, type Cloth, type Part } from '../src/render/bodyShape'
import { hangingArm } from '../src/render/handShape'
import { CAP, crudeHead, EYES, HAT, SCARF } from '../src/render/head/headShape'
import type { Skins } from '../src/render/head/skinGeometry'
import { downParts, jacketParts, shirtCollar, shirtParts, standingCollar } from '../src/render/topShape'
import { testSkins } from './heads'
import { cornersOf, front, met, netOf, onlyNear, openEdges, turnedAway, type Net } from './nets'

const parts = [HAT, SCARF, EYES].flatMap((made) => made())
/** The cap and its peak. */
const [cap, peak] = CAP().map(({ surface }) => surface) as readonly Net[] as readonly [Net, Net]
const madeOf = (cloth: Cloth): readonly Part[] => parts.filter((part) => part.cloth === cloth)
const [hat, scarf] = [madeOf(CLOTH.hat)[0]!.surface, madeOf(CLOTH.scarf)[0]!.surface]
const eyes = madeOf(CLOTH.eyes).map(({ surface }) => surface)
const [jacket, shirt, down] = [jacketParts(), shirtParts(hangingArm), downParts()].map(([chest]) => chest!.surface) as readonly Net[] as readonly [Net, Net, Net]
const [standing, folded] = [standingCollar().surface, shirtCollar().surface]

let skins: Skins
/** The skin of everybody, with a name for the messages. */
let everybody: readonly (readonly [who: string, skin: Net])[]
beforeAll(async () => {
  skins = await testSkins()
  everybody = FACES.map((face, n) => [`face ${n}`, netOf(skins.of(face))])
})

const aroundEye = (net: Net): Net => onlyNear(net, ({ y, z }) => Math.abs(y - EYE.y) < 0.03 && z < -0.05)

describe('shape of the head', () => {
  it('has a hat, a scarf and two eyes', () => {
    expect(parts).toHaveLength(4)
    expect(eyes).toHaveLength(2)
  })

  it('faces outward everywhere', () => {
    for (const { surface, cloth } of parts) expect(turnedAway(surface), `cloth ${cloth}`).toBeLessThan(0.02)
    for (const [who, skin] of everybody) expect(turnedAway(skin), who).toBeLessThan(0.02)
  })

  it('has holes only where hat, scarf and eyes hide them', () => {
    for (const net of [hat, cap, peak, scarf]) expect(openEdges(net)).toHaveLength(0)
    for (const [who, skin] of everybody) {
      const [ends, near] = [openEdges(skin), aroundEye(skin)]
      expect(ends.length).toBeGreaterThan(50)
      for (const end of ends) {
        // Lids are turned in: they end inside of the eyeball, or close to it, but then behind themselves.
        const inEye = SIDES.some((side) => {
          const far = Math.hypot(end.x - signOf(side) * EYE.x, end.y - EYE.y, end.z + EYE.ahead)
          return far < EYE.r - 0.0001 || (far < EYE.r + 0.004 && front(near, end.x, end.y) > -end.z + 0.0002)
        })
        // Out from the middle of the head there is the hat, and out from the neck the scarf or the collar of the jacket.
        const under = (net: Net): boolean => met(net, vec3(0, end.y, 0), vec3(end.x, 0, end.z)).some((far) => far > 1)
        // Whichever of them somebody wears. With a collar there is no scarf, and with down there always is one.
        const hidden = end.y > EYE.y ? [hat, cap].every(under) : [[jacket, scarf], [down, scarf], [jacket, standing], [shirt, folded]].every((worn) => worn.some(under))
        if (!inEye && !hidden) throw new Error(`${who} ends at ${JSON.stringify(end)}`)
      }
    }
  })

  it('has eyes where the player sees from, and nothing in front of them', () => {
    for (const [n, side] of SIDES.entries()) {
      const x = signOf(side) * EYE.x
      expect(front(eyes[n]!, x, EYE.y)).toBeCloseTo(0.1, 3)
      for (const [who, skin] of [...everybody, ['hat', hat], ['cap', cap], ['peak', peak], ['scarf', scarf]] as const) expect(front(skin, x, EYE.y), who).toBeLessThan(0.098)
    }
  })

  it('shows eyes only between the lids: no eyeball comes through the skin around them', () => {
    for (const [who, whole] of everybody) {
      const skin = aroundEye(whole)
      for (const [n, side] of SIDES.entries()) for (let x = -0.018; x <= 0.018; x += 0.0029) for (const y of [-0.0125, -0.0105, 0.0075, 0.0095, 0.0125, 0.015]) {
        const at = [signOf(side) * EYE.x + x, EYE.y + y] as const
        expect(front(skin, ...at), `${who} ${side} ${x.toFixed(4)} ${y}`).toBeGreaterThan(front(eyes[n]!, ...at))
      }
    }
  })

  it('has lids that hide the eyes when they turn down', () => {
    // As the graphics card does it: each corner is moved by both of its bones, with their shares.
    const blinked = (geometry: ReturnType<Skins['of']>, angle: number): Net => {
      const [net, bones, shares] = [netOf(geometry), geometry.getAttribute('skinIndex'), geometry.getAttribute('skinWeight')]
      const turn = quatFromAxis(vec3(1, 0, 0), angle)
      const moved = (p: Vec3, bone: string): Vec3 => {
        if (!bone.endsWith(':lid')) return p
        const centre = vec3(bone === 'left:lid' ? -EYE.x : EYE.x, EYE.y, -EYE.ahead)
        return add(centre, rotate(turn, sub(p, centre)))
      }
      const position = cornersOf(net).flatMap((p, n) => {
        const [one, other, share] = [moved(p, BONES[bones.getX(n)]!), moved(p, BONES[bones.getY(n)]!), shares.getY(n)]
        return [one.x + (other.x - one.x) * share, one.y + (other.y - one.y) * share, one.z + (other.z - one.z) * share]
      })
      return aroundEye({ ...net, position })
    }
    FACES.forEach((face, person) => {
      const [open, closed] = [blinked(skins.of(face), 0), blinked(skins.of(face), -LID.closed)]
      for (const [n, side] of SIDES.entries()) for (const x of [-0.009, -0.005, 0, 0.005, 0.009]) {
        const seen = (net: Net): number => {
          const at = signOf(side) * EYE.x + x
          return Array.from({ length: 25 }, (_, k) => EYE.y + (k - 12) * 0.0008).filter((y) => front(net, at, y) < front(eyes[n]!, at, y)).length
        }
        if (Math.abs(x) < 0.006) expect(seen(open), `open ${person} ${side} ${x}`).toBeGreaterThan(3)
        expect(seen(closed), `closed ${person} ${side} ${x}`).toBe(0)
      }
    })
  })

  it('has a peak above the eyes that stands out from the forehead', () => {
    const lowest = Math.min(...cornersOf(peak).filter(({ x }) => Math.abs(x) < EYE.x + 0.01).map(({ y }) => y))
    expect(lowest).toBeGreaterThan(EYE.y + 0.012)
    for (const [who, skin] of everybody) expect(front(peak, 0, cornersOf(peak).reduce((most, { y }) => Math.max(most, y), 0) - 0.02), who).toBeGreaterThan(front(skin, 0, EYE.y + 0.03) + 0.03)
  })

  it('has collars that leave the face free and stand around the neck', () => {
    for (const collar of [standing, folded]) {
      expect(turnedAway(collar)).toBeLessThan(0.02)
      expect(openEdges(collar)).toHaveLength(0)
      for (const [who, skin] of everybody) {
        for (const y of [EYE.y - 0.04, EYE.y - 0.08]) expect(front(collar, 0, y), who).toBeLessThan(front(skin, 0, y))
        // At the back it is outside of the neck.
        const [low, back] = [vec3(0, 1.475, 0.01), vec3(0, 0, 1)]
        expect(met(collar, low, back).at(-1), who).toBeGreaterThan(met(skin, low, back).at(-1)!)
      }
    }
  })

  it.each([['hat', hat], ['cap', cap]] as const)('has a %s over the whole skull', (_, worn) => {
    for (const [who, skin] of everybody) for (const [n, { x, y, z }] of cornersOf(skin).entries()) {
      // Ears stand out below it, and so does the forehead.
      if (n % 7 !== 0 || y < EYE.y + 0.045) continue
      const out = met(worn, vec3(0, EYE.y + 0.02, 0), vec3(x, y - EYE.y - 0.02, z))
      expect(out.at(-1) ?? 0, `${who} ${x} ${y} ${z}`).toBeGreaterThan(1)
    }
  })

  it('has a scarf over the open top of the jacket', () => {
    const top = cornersOf(jacket).filter(({ x, y, z }) => y > 1.452 && Math.hypot(x, z) > 0.03)
    const around = cornersOf(scarf).filter(({ y }) => y > 1.45)
    for (const { x, z } of top) {
      const angle = Math.atan2(x, z)
      const reach = Math.max(...around.filter((p) => Math.cos(Math.atan2(p.x, p.z) - angle) > 0.99).map((p) => Math.hypot(p.x, p.z)))
      expect(reach, `${x} ${z}`).toBeGreaterThan(Math.hypot(x, z))
    }
  })

  it('hangs on bones that exist: the face on the head, the scarf on neck and chest', () => {
    const known = new Set<string>(BONES)
    for (const { surface, follow } of parts) for (const { x, y, z } of cornersOf(surface)) {
      const [bone, next, share] = follow(x, y, z)
      if (!known.has(bone) || !known.has(next) || !(share >= 0 && share <= 1)) throw new Error(`${bone} ${next} ${share}`)
    }
    const geometry = skins.of(FACES[0]!)
    const [bones, shares] = [geometry.getAttribute('skinIndex'), geometry.getAttribute('skinWeight')]
    const follows = cornersOf(netOf(geometry)).map((place, n) => ({ place, bone: BONES[bones.getX(n)]!, next: BONES[bones.getY(n)]!, share: shares.getY(n), sum: shares.getX(n) + shares.getY(n) }))
    expect(new Set(follows.flatMap(({ bone, next }) => [bone, next]))).toEqual(new Set(['neck', 'head', 'left:lid', 'right:lid']))
    for (const { sum } of follows) expect(sum).toBeCloseTo(1, 5)
    // The chin is lower than the back of the neck, but does not bend with it.
    const chin = follows.filter(({ place: { y, z } }) => z < -0.08 && y < 1.55)
    expect(chin.length).toBeGreaterThan(20)
    for (const { next, share } of chin) expect([next, share > 0.97]).toEqual(['head', true])
    // Both lids of a side go with the eye of that side.
    for (const { place, bone } of follows) if (bone.endsWith(':lid')) expect(bone).toBe(place.x > 0 ? 'right:lid' : 'left:lid')
  })

  it('is affordable', () => {
    const triangles = parts.reduce((sum, { surface }) => sum + surface.index.length / 3, 0) + skins.of(FACES[0]!).index!.count / 3
    expect(triangles).toBeLessThan(60_000)
  })

  it.each([['wool', hat], ['cap', cap]] as const)('throws the shadow of something that is simpler, and lies inside of it: %s', (kind, worn) => {
    const crude = crudeHead(kind).surface
    expect(crude.index.length / 3).toBeLessThan(3000)
    const heights = cornersOf(crude).map(({ y }) => y)
    const crown = Math.max(...cornersOf(worn).map(({ y }) => y))
    expect(Math.max(...heights)).toBeLessThan(crown)
    expect(Math.max(...heights)).toBeGreaterThan(crown - 0.03)
    expect(Math.min(...heights)).toBeLessThan(BODY.neck + 0.03)
    // Otherwise the face would always lie in the shadow of its own head. Below a peak the forehead does.
    const facing = cornersOf(crude).filter(({ y, z }) => y > 1.56 && y < (kind === 'cap' ? EYE.y + 0.01 : 1.66) && z < -0.05)
    expect(facing.length).toBeGreaterThan(10)
    for (const [who, skin] of everybody) for (const { x, y, z } of facing) expect(Math.max(front(skin, x, y), ...eyes.map((eye) => front(eye, x, y))), `${who} ${x} ${y} ${z}`).toBeGreaterThan(-z)
  })

  it('is raised a little where short hair grows, and nowhere else', () => {
    const geometry = skins.of(FACES[1]!)
    const [hair, corners] = [geometry.getAttribute('aHair'), cornersOf(netOf(geometry))]
    const grown = corners.filter((_, n) => hair.getX(n) > 0.9 && corners[n]!.y < EYE.y)
    expect(grown.length).toBeGreaterThan(100)
    for (const { z } of grown) expect(z).toBeGreaterThan(0)
    for (const [n, { y, z }] of corners.entries()) if (z < -0.06 && y < EYE.y + 0.02) expect(hair.getX(n)).toBe(0)
  })
})
