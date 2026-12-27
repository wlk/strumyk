import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { SIDES } from '../src/player/skeleton'
import { EAST, solePoints, walkScene } from './walkScene'

beforeAll(loadRapier)

/** Uphill (+) and downhill (-), degrees. */
const SLOPES = [-32, -20, -10, 10, 20, 26] as const
const slope = (degrees: number) => walkScene({ groundAt: (ahead) => ahead * Math.tan((degrees * Math.PI) / 180) })
const WAYS: readonly (readonly [string, Partial<MoveIntent>])[] = [['ahead', { forward: 1 }], ['across', { right: 1 }], ['back', { forward: -1 }], ['along at an angle', { forward: 1, yaw: EAST + 0.8 }]]

describe('on a slope', () => {
  it.each(SLOPES)('of %s degrees the soles of somebody who stands lie on the ground', (degrees) => {
    const scene = slope(degrees)
    for (const [way, intent] of WAYS) {
      scene.go(1, intent)
      const moment = scene.go(1.2, { yaw: intent.yaw ?? EAST })
      for (const side of SIDES) for (const [i, point] of solePoints(moment, side).entries()) {
        expect(Math.abs(point.y - scene.heightAt(point.x)), `${side} ${['heel', 'ball', 'tip'][i]} after a walk ${way}`).toBeLessThan(0.02)
      }
    }
  })

  it.each(SLOPES)('of %s degrees no boot of a walker goes into the ground', (degrees) => {
    for (const [way, intent] of WAYS) {
      const scene = slope(degrees)
      scene.go(2, intent, (moment) => {
        for (const side of SIDES) for (const [i, point] of solePoints(moment, side).entries()) {
          expect(scene.heightAt(point.x) - point.y, `${side} ${['heel', 'ball', 'tip'][i]}, ${way}, after ${moment.time.toFixed(2)} s`).toBeLessThan(0.025)
        }
      })
    }
  })
})
