import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { LOOKS, type Look } from '../src/config/fauna'
import { createRandom } from '../src/core/random'
import { MODELS } from '../src/render/animals/models'
import { ownGeometry } from '../src/render/animals/ownGeometry'
import { Puppet } from '../src/render/animals/puppet'
import { buildBody } from '../src/render/animals/shells'
import { Trail } from '../src/render/animals/trail'
import { individual } from '../src/sim/fauna/individual'
import type { Animal } from '../src/sim/fauna/route'

const ACTIONS: readonly Animal['action'][] = [
  'walk', 'trot', 'run', 'hop', 'climb', 'fly', 'glide', 'swim', 'stand', 'watch', 'graze', 'feed', 'sniff', 'dig', 'root', 'drink', 'groom', 'sit', 'cling', 'perch', 'peck', 'float',
]
const GOES: ReadonlySet<Animal['action']> = new Set(['walk', 'trot', 'run', 'hop', 'climb', 'fly', 'glide', 'swim'])
const STEP = 1 / 30
/** Every so many points of a body are looked at. */
const SOME = 23

/** Whether the picture shows an animal is judged by a ball around it: what is outside of the ball would vanish at the edge of the picture. */
describe('the ball around an animal', () => {
  /** The furthest that any point of a body gets from the middle of its ball, as a share of its radius, and what it does then. */
  const furthest = (look: Look): { readonly share: number; readonly action: string } => {
    const body = MODELS[look].body()
    const geometry = buildBody(body)
    const puppet = new Puppet(ownGeometry(geometry, individual(createRandom(3), look)), new THREE.MeshBasicMaterial(), body.joints, MODELS[look].sizes)
    const pose = MODELS[look].actor(body.joints, 0.3)
    const { mesh } = puppet
    const { count } = geometry.getAttribute('position')
    const point = new THREE.Vector3()
    let [share, worst, time] = [0, '', 0]
    for (const action of ACTIONS) {
      const trail = new Trail()
      for (let n = 0; n < 45; n++) {
        time += STEP
        if (GOES.has(action)) mesh.position.x += STEP
        puppet.rest()
        pose(puppet, { action, tracks: false, speed: GOES.has(action) ? 1 : 0, travelled: time, time, seed: 0.3, carriage: 0, toward: 1, dt: STEP, step: trail.follow(mesh.position, mesh.quaternion), size: [1, 1, 1], floor: () => 0 })
        puppet.settle(STEP, MODELS[look].isQuick)
        if (n % 5 !== 0) continue
        mesh.updateMatrixWorld(true)
        const ball = mesh.boundingSphere!
        for (let at = 0; at < count; at += SOME) {
          mesh.getVertexPosition(at, point)
          const away = point.distanceTo(ball.center) / ball.radius
          if (away > share) [share, worst] = [away, action]
        }
      }
    }
    return { share, action: worst }
  }

  it.each(LOOKS.map((look) => [look] as const))('of a %s holds all of it, whatever it does, and is no larger than it has to be', (look) => {
    const { share, action } = furthest(look)
    expect(share, action).toBeLessThan(0.9)
    expect(share, action).toBeGreaterThan(0.5)
  })
})
