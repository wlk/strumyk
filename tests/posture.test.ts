import { beforeAll, describe, expect, it } from 'vitest'
import { add, quatFromYaw, rotate, scale, sub, vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { Figure, type Posture } from '../src/player/figure'
import { IDLE, Player, type MoveIntent } from '../src/player/player'
import { SIDES, type FigurePose } from '../src/player/skeleton'
import { EYES, HANDS_FREE, handScene, type Lying, type Picture } from './handScene'
import { balanceOf, centreOf, place } from './weight'
import { START, walkScene, type Moment, type WalkScene } from './walkScene'
import { barkOf } from './wood'

beforeAll(loadRapier)

const standing: Posture = {
  feet: vec3(0, 0, 0), level: vec3(0, EYES, 0), yaw: 0, pitch: 0, motion: vec3(0, 0, 0), grounded: true, stride: { count: 1, progress: 0.5, length: 0.78 },
  footing: () => 0, ...HANDS_FREE,
}
const settled = (posture: Partial<Posture>): FigurePose => {
  const figure = new Figure()
  let pose = figure.update({ ...standing, ...posture }, STEP)
  for (let t = 0; t < 1; t += STEP) pose = figure.update({ ...standing, ...posture }, STEP)
  return pose
}
/** How far the back is bent ahead, degrees. */
const backOf = (pose: FigurePose): number => Math.atan2(-rotate(pose.get('chest')!.rotation, vec3(0, 1, 0)).z, rotate(pose.get('chest')!.rotation, vec3(0, 1, 0)).y) * (180 / Math.PI)

describe('somebody who stands or crouches', () => {
  it('has the weight above the feet, wherever they look', () => {
    for (const height of [EYES, 1.2, 0.86]) for (const pitch of [0.6, 0, -0.5, -1, -1.4]) {
      expect(balanceOf(settled({ level: vec3(0, height, 0), pitch })), `eyes at ${height}, pitch ${pitch}`).toBeGreaterThan(0.02)
    }
  })
})

describe('somebody who picks something up', () => {
  it('does not fall over: the weight stays above the feet, from the first moment until they stand again', () => {
    for (const [kind, size, z, turn] of [['stick', 1, -0.7, 0], ['stick', 1, -1.2, 1.2], ['rock', 0.6, -0.6, 0], ['rock', 0.6, -1.3, 0], ['rock', 1.3, -0.8, 0], ['rock', 1.5, -1.1, 2]] as const) {
      const scene = handScene({ kind, size, at: vec3(0.1, 0.15, z), turn: quatFromYaw(turn) })
      scene.hands.take(1, scene.item.body.translation())
      let least = Infinity
      let deepest: Picture | null = null
      scene.go(2, (picture) => {
        least = Math.min(least, balanceOf(picture.pose))
        if (!deepest || place(picture.pose, 'chest').y < place(deepest.pose, 'chest').y) deepest = picture
      })
      expect(least, `${kind} ${size} at ${-z} m`).toBeGreaterThan(0.03)
      expect(place(deepest!.pose, 'chest').y).toBeLessThan(0.95)
    }
  })
})

describe('somebody with a load', () => {
  it('leans back against a heavy stone: body and stone together stay above the feet', () => {
    for (const size of [1, 1.3, 1.5, 1.7]) {
      const scene = handScene({ kind: 'rock', size, at: vec3(0, 0.2, -0.8) })
      const lying = scene.item.body.translation().y
      scene.hands.take(1, scene.item.body.translation())
      let least = Infinity
      scene.go(3, ({ pose, at }) => {
        const mass = at.position.y > lying + 0.02 ? scene.item.mass : 0
        least = Math.min(least, balanceOf(pose, { mass, at: at.position }))
      })
      expect(least, `${scene.item.mass.toFixed(0)} kg`).toBeGreaterThan(0.04)
    }
  })

  it('steps beside wood to take hold of it, not into it, and does not fall over', () => {
    for (const { kind, size, variant, ahead, turn } of [
      { kind: 'log', size: 1, variant: 1, ahead: 0.9, turn: 0 }, { kind: 'log', size: 1, variant: 2, ahead: 1.1, turn: Math.PI / 2 }, { kind: 'log', size: 1, variant: 2, ahead: 1.2, turn: 0.5 },
      { kind: 'log', size: 1, variant: 4, ahead: 0.9, turn: 0 }, { kind: 'branch', size: 0.8, variant: 1, ahead: 0.9, turn: 1.2 }, { kind: 'branch', size: 1, variant: 0, ahead: 1.3, turn: 0 },
    ] as const) {
      const scene = handScene({ kind, size, variant, at: vec3(0, 0.25, -ahead), turn: quatFromYaw(turn) })
      const name = `${kind} ${variant} at ${ahead} m, turned ${turn.toFixed(1)}`
      scene.hands.take(1, scene.item.body.translation())
      let least = Infinity
      scene.go(1.5, (picture) => {
        if ((picture.handling.reaching.right?.hand ?? 1) === 1) return
        least = Math.min(least, balanceOf(picture.pose))
        const bark = barkOf(scene.item, picture.at)
        for (const side of SIDES) for (const along of [-0.05, 0.05, 0.16]) {
          const { position, rotation } = picture.pose.get(`${side}:foot`)!
          expect(bark(add(position, rotate(rotation, vec3(0, -0.05, -along)))), `${name}, ${side} boot`).toBeGreaterThan(0.035)
        }
      })
      expect(least, name).toBeGreaterThan(0.02)
      expect(least, `${name}: nobody reached for it`).toBeLessThan(1)
    }
  })

  it('holds wood in the air without falling over it', () => {
    for (const [variant, size] of [[1, 1], [3, 1], [2, 1]] as const) {
      const scene = handScene({ kind: 'log', size, variant, at: vec3(0, 0.25, -0.9) })
      scene.hands.take(1, scene.item.body.translation())
      const { pose, at } = scene.go(3)
      expect(at.position.y).toBeGreaterThan(0.6)
      expect(balanceOf(pose, { mass: scene.item.mass, at: at.position }), `${scene.item.mass.toFixed(0)} kg`).toBeGreaterThan(0.02)
    }
  })

  it('keeps a foot forward against wood that is too heavy to be moved', () => {
    // More than 300 kg: even one end of it is too much for anybody.
    const scene = handScene({ kind: 'log', size: 1.3, variant: 5, at: vec3(0, 0.25, -2.3), turn: quatFromYaw(Math.PI / 2) })
    scene.hands.take(1, vec3(0, 0.3, -0.9))
    scene.go(2)
    let least = Infinity
    scene.go(3, ({ pose }) => {
      scene.player.feet = vec3(0, 0, scene.player.feet.z + 1.2 * scene.hands.slowdown(vec3(0, 0, 1)) * STEP)
      least = Math.min(least, balanceOf(pose))
    })
    expect(scene.player.feet.z).toBeLessThan(0.3)
    expect(least).toBeGreaterThan(0.05)
  })

  it('has the feet below the body while it pulls, however heavy the wood is', () => {
    for (const [variant, size, turn] of [[1, 1, 0], [2, 1, Math.PI / 2], [2, 1.25, 0], [4, 1, 0]] as const) {
      const scene = handScene({ kind: 'log', size, variant, at: vec3(0, 0.25, -0.9), turn: quatFromYaw(turn) })
      scene.hands.take(1, scene.item.body.translation())
      scene.go(2)
      const ahead: number[] = []
      scene.go(4, ({ pose }) => {
        scene.player.feet = vec3(0, 0, scene.player.feet.z + 1.2 * scene.hands.slowdown(vec3(0, 0, 1)) * STEP)
        const [left, right] = SIDES.map((side) => place(pose, `${side}:foot`).z)
        ahead.push((left! + right!) / 2 - centreOf(pose).z)
      })
      const later = ahead.slice(ahead.length / 2)
      expect(later.reduce((sum, value) => sum + value, 0) / later.length, `${scene.item.mass.toFixed(0)} kg, turned ${turn.toFixed(1)}`).toBeLessThan(0.1)
    }
  })
})

describe('somebody who works or throws', () => {
  /** Holds something and has let go of nothing yet. */
  const holding = (kind: Lying['kind'], size: number, pitch: number): ReturnType<typeof handScene> => {
    const scene = handScene({ kind, size, at: vec3(0.1, 0.15, -0.7) })
    scene.hands.take(1, scene.item.body.translation())
    scene.go(2)
    scene.player.pitch = pitch
    scene.go(0.5)
    return scene
  }

  it('keeps the balance while digging, close to the feet and far away', () => {
    for (const pitch of [-0.6, -0.85, -1.1, -1.35]) {
      const scene = holding('shovel', 1, pitch)
      const { eye, direction } = scene.view()
      const spot = add(eye, scale(direction, -eye.y / direction.y))
      let least = Infinity
      for (const action of ['dig', 'heap'] as const) {
        scene.hands.startStroke(action, spot)
        scene.go(action === 'dig' ? 0.7 : 1.7, ({ pose }) => { least = Math.min(least, balanceOf(pose)) })
      }
      expect(least, `${(-spot.z).toFixed(1)} m away`).toBeGreaterThan(0.03)
    }
  })

  it('keeps the balance while drawing back, throwing and following through', () => {
    for (const [kind, size] of [['rock', 0.6], ['rock', 1.5], ['stick', 1]] as const) for (const pitch of [0.3, -0.5]) {
      const scene = holding(kind, size, pitch)
      let least = Infinity
      const watch = ({ pose }: Picture): void => { least = Math.min(least, balanceOf(pose)) }
      scene.go(0.9, (picture) => { scene.player.charge = Math.min(1, scene.player.charge + STEP); watch(picture) })
      scene.hands.throwHeld(scene.view(), 1)
      scene.player.charge = 0
      scene.go(1.2, watch)
      expect(least, `${kind} ${size}, pitch ${pitch}`).toBeGreaterThan(0.03)
    }
  })
})

describe('somebody who bends down', () => {
  it('uses the back for something light, and the knees for a load', () => {
    const bent = { level: vec3(0, 1.05, -0.45), lunge: { side: 'left', by: vec3(0, 0, -0.3), both: vec3(0, 0, -0.2) } } as const
    const [light, load] = [settled({ ...bent, stoop: 1 }), settled({ ...bent, stoop: 0 })]
    expect(backOf(light)).toBeGreaterThan(backOf(load) + 10)
    expect(place(light, 'pelvis').y).toBeGreaterThan(place(load, 'pelvis').y + 0.08)
  })

  it('puts the hips behind the feet while the head goes ahead', () => {
    const pose = settled({ level: vec3(0, 1.1, -0.35), stoop: 1 })
    const [ankle, hips] = [place(pose, 'left:foot').z, place(pose, 'pelvis').z]
    expect(hips).toBeGreaterThan(ankle + 0.08)
    expect(place(pose, 'chest').z).toBeLessThan(hips - 0.1)
  })

  it('puts the left foot forward for something far away, and takes it back', () => {
    const near = settled({})
    const far = settled({ level: vec3(0, 1.05, -0.6), stoop: 1, lunge: { side: 'left', by: vec3(0, 0, -0.4), both: vec3(0, 0, -0.3) } })
    expect(place(far, 'left:foot').z).toBeLessThan(place(near, 'left:foot').z - 0.3)
    expect(sub(place(far, 'right:foot'), place(near, 'right:foot')).z).toBeCloseTo(0, 1)
  })
})

/** Lay a branch across the way, half in the ground like most of them. */
const layBranch = (world: PhysicsWorld, ahead: number, thick: number): void =>
  world.addCapsule(add(START, vec3(ahead, thick * 0.6, -3)), add(START, vec3(ahead, thick * 0.6, 3)), thick, { type: 'wood' })
/** Heights of the eyes in every step. Not a number while the player climbs: that is another movement. */
const heightsOn = (scene: WalkScene, seconds: number, walk: Partial<MoveIntent>): readonly number[] => {
  const heights: number[] = []
  scene.go(seconds, walk, ({ eye }) => { heights.push(scene.player.isClimbing ? NaN : eye.y) })
  return heights
}
const changes = (values: readonly number[]): readonly number[] => values.slice(1).map((value, i) => value - values[i]!)
const mostOf = (values: readonly number[]): number => Math.max(0, ...values.filter(Number.isFinite))
/** By how much the speed of the eyes changes from one step to the next at most, m/s. */
const jerkOf = (heights: readonly number[]): number => mostOf(changes(changes(heights)).map(Math.abs)) / STEP

describe('the head of somebody on the move', () => {
  const PACES: readonly (readonly [name: string, walk: Partial<MoveIntent>])[] = [['walk', { forward: 1 }], ['run', { forward: 1, run: true }]]

  it.each(PACES)('glides over branches and steps when they %s: the knees level them out', (_, walk) => {
    for (const thick of [0.05, 0.08, 0.12]) for (const at of [2.2, 2.6, 3.1]) {
      const scene = walkScene({ build: (world) => layBranch(world, at, thick) })
      scene.go(0.5, walk)
      const start = scene.player.eye().y
      const where = `branch of ${thick} m, ${at} m ahead`
      expect(jerkOf(heightsOn(scene, 3, walk)), where).toBeLessThan(0.8)
      expect(scene.player.eye().y, where).toBeCloseTo(start, 2)
    }
  })

  it.each(PACES)('hardly rises for a branch when they %s: the hips stay between both feet', (_, walk) => {
    for (const thick of [0.05, 0.08]) for (const at of [2.2, 2.6, 3.1]) {
      const scene = walkScene({ build: (world) => layBranch(world, at, thick) })
      scene.go(0.5, walk)
      const start = scene.player.eye().y
      expect(mostOf(heightsOn(scene, 2, walk).map((y) => y - start)), `branch of ${thick} m, ${at} m ahead`).toBeLessThan(thick * 1.6 * 0.45)
    }
  })

  it.each(PACES)('goes on softly when they %s off a ledge, and does not sink before one that is too high for a step', (_, walk) => {
    for (const high of [0.15, 0.3, 0.5, 1]) for (const at of [2.1, 2.5, 2.9]) {
      const ledge = { center: add(START, vec3(at - 5, high - 0.5, 0)), half: vec3(5, 0.5, 3), rotation: quatFromYaw(0), material: 'stone', part: 'wall' } as const
      const scene = walkScene({ build: (world) => world.addRuins([ledge]) })
      scene.player.resume(add(START, vec3(0, high, 0)), false)
      scene.go(0.5, walk)
      const start = scene.player.eye().y
      const [heights, ahead]: [number[], number[]] = [[], []]
      scene.go(1.6, walk, ({ eye }) => { heights.push(eye.y); if (scene.player.feet.y > high - 0.03) ahead.push(eye.y - start) })
      const where = `${high} m down, ${at} m ahead`
      expect(jerkOf(heights), where).toBeLessThan(high < 1 ? 1 : 1.3)
      expect(Math.min(...ahead), where).toBeGreaterThan(high < 0.45 ? -0.6 * high - 0.02 : -0.02)
      expect(scene.player.feet.y, where).toBeLessThan(0.1)
    }
  })

  it.each(PACES)('is down again soon after the feet when they %s off a ledge', (_, walk) => {
    for (const high of [0.3, 0.6, 1]) for (const at of [2.1, 2.5, 2.9]) {
      const ledge = { center: add(START, vec3(at - 5, high - 0.5, 0)), half: vec3(5, 0.5, 3), rotation: quatFromYaw(0), material: 'stone', part: 'wall' } as const
      const scene = walkScene({ build: (world) => world.addRuins([ledge]) })
      const usual = scene.player.eye().y
      scene.player.resume(add(START, vec3(0, high, 0)), false)
      let time = 0
      let down = Infinity
      const late: number[] = []
      scene.go(3.2, walk, ({ eye }) => {
        time += STEP
        if (scene.player.feet.y < 0.05) down = Math.min(down, time)
        if (time > down + 0.35) late.push(eye.y - usual)
      })
      const where = `${high} m down, ${at} m ahead`
      expect(late.length, where).toBeGreaterThan(20)
      expect(Math.max(...late), where).toBeLessThan(0.1)
      expect(Math.min(...late), where).toBeGreaterThan(-0.2)
    }
  })

  const CREEP: (typeof PACES)[number] = ['creep', { forward: 1, crouch: true }]
  it.each([...PACES, CREEP])('is still when they %s against a ledge that is too high, and keep the key pressed', (_, walk) => {
    for (const high of [0.3, 0.38, 0.4, 0.42, 0.44, 0.6]) for (const at of [1.6, 1.69, 1.81]) {
      const ledge = { center: add(START, vec3(at + 1, high - 0.5, 0)), half: vec3(1, 0.5, 3), rotation: quatFromYaw(0), material: 'stone', part: 'wall' } as const
      const scene = walkScene({ build: (world) => world.addRuins([ledge]) })
      scene.go(0.6, { crouch: walk.crouch ?? false })
      const usual = scene.player.eye().y
      scene.go(walk.crouch ? 3 : 1.8, walk)
      const heights = heightsOn(scene, 1.5, walk).map((y) => y - usual)
      const where = `${high} m high, ${at} m ahead`
      expect(jerkOf(heights), where).toBeLessThan(1)
      // Runners bounce against it, and now and then they get up.
      expect(mostOf(heights), where).toBeLessThan(walk.run ? high + 0.15 : walk.crouch ? 0.1 : 0.2)
      expect(mostOf(heights.map((y) => -y)), where).toBeLessThan(0.1)
    }
  })

  it('stands as high on a trunk as on the ground', () => {
    const scene = walkScene({ build: (world) => layBranch(world, 1, 0.12) })
    while (scene.player.feet.x < START.x + 0.98) scene.go(STEP, { forward: 1, slow: true })
    scene.go(1)
    expect(scene.player.feet.y).toBeCloseTo(0.2, 1)
    expect(scene.player.eye().y - scene.player.feet.y).toBeCloseTo(EYES, 1)
  })

  it.each(PACES)('does not sink or rise when they %s, start and stop on a slope', (_, walk) => {
    // Some of these ways lead exactly along the edge between two triangles of the ground, where no ray hits it.
    for (const slope of [0.27, -0.27, 0.5, -0.5]) for (const late of [0, 1, 5]) {
      const scene = walkScene({ groundAt: (ahead) => ahead * slope })
      for (let n = 0; n < late; n++) scene.go(STEP)
      const above = (): number => scene.player.eye().y - scene.player.feetAt(1).y
      const usual = above()
      const seen: number[] = []
      for (const [seconds, intent] of [[1, walk], [0.8, {}]] as const) scene.go(seconds, intent, () => seen.push(above() - usual))
      expect(Math.min(...seen), `slope ${slope}`).toBeGreaterThan(-0.13)
      expect(Math.max(...seen), `slope ${slope}`).toBeLessThan(0.06)
    }
  })
})

describe('a landing', () => {
  it('is caught by the knees: the eyes go down, and come up again without swinging', () => {
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: 54, maxX: 66, minZ: -6, maxZ: 6 }, 0.5)
    world.step()
    const player = new Player(world, 60, 0)
    const go = (seconds: number, jump = false): readonly number[] => {
      const heights: number[] = []
      for (let t = 0; t < seconds; t += STEP) { player.step({ ...IDLE, jump: jump && t === 0 }, STEP); world.step(); heights.push(player.eye(1).y - player.feet.y) }
      return heights
    }
    const upright = go(1).at(-1)!
    go(STEP, true)
    while (!player.isGrounded) go(STEP)
    const after = go(1.2)
    expect(Math.min(...after)).toBeLessThan(upright - 0.04)
    expect(Math.min(...after)).toBeGreaterThan(upright - 0.3)
    expect(Math.max(...after)).toBeLessThan(upright + 0.01)
    expect(after.at(-1)).toBeCloseTo(upright, 2)
  })

  /** Height of eyes and hips, and how far the hips are behind the player, step by step, from three steps before the landing on. */
  const landed = (scene: WalkScene, walk: Partial<MoveIntent>): readonly { readonly eyes: number; readonly hips: number; readonly behind: number; readonly time: number }[] => {
    const seen = [{ eyes: 0, hips: 0, behind: 0, time: 0, grounded: true }]
    const watch = ({ pose, eye }: Moment): void => {
      const { feet, isGrounded } = scene.player
      const hips = place(pose, 'pelvis')
      seen.push({ eyes: eye.y, hips: hips.y, behind: feet.x - hips.x, time: seen.length * STEP, grounded: isGrounded })
    }
    scene.go(1.6, walk, watch)
    const lands = seen.findIndex(({ grounded }, i) => i > 5 && grounded && !seen[i - 1]!.grounded)
    expect(lands).toBeGreaterThan(5)
    return seen.slice(lands - 3, lands + 20)
  }
  const JUMPS: readonly (readonly [name: string, walk: Partial<MoveIntent>])[] = [['stands', {}], ['walks', { forward: 1 }], ['runs', { forward: 1, run: true }]]

  it.each(JUMPS)('of somebody who %s does not jolt the view: the eyes go on as they fell, and are caught softly', (_, walk) => {
    for (const slope of [0, 0.27, -0.27]) for (const late of [0, 3, 7]) {
      const scene = walkScene({ groundAt: (ahead) => ahead * slope })
      scene.go(0.6 + late * STEP, walk)
      scene.go(STEP, { ...walk, jump: true })
      const speeds = landed(scene, walk).map(({ eyes }, i, all) => (i > 0 ? (eyes - all[i - 1]!.eyes) / STEP : 0)).slice(1)
      const fall = -speeds[1]!
      speeds.slice(1).forEach((speed, i) => {
        const where = `slope ${slope}, late by ${late}, step ${i - 1} after the landing`
        expect(-speed, where).toBeLessThan(fall + 0.6)
        expect(Math.abs(speed - speeds[i]!), where).toBeLessThan(0.6 * fall)
      })
    }
  })

  it.each(JUMPS.slice(1))('of somebody who %s on or beside a branch, a trunk or a step does not throw the head about', (_, walk) => {
    for (const thick of [0.05, 0.08, 0.12, 0.18]) for (let at = 2.4; at < 4.6; at += 0.09) {
      const scene = walkScene({ build: (world) => layBranch(world, at, thick) })
      scene.go(0.5, walk)
      if (scene.player.isClimbing) continue
      scene.go(STEP, { ...walk, jump: true })
      // The push of the legs is over after the first of these steps.
      const heights = heightsOn(scene, 1.1, walk).slice(1)
      const where = `branch of ${thick} m, ${at.toFixed(2)} m ahead`
      // Falling, they were never faster than this.
      expect(mostOf(changes(heights).map((by) => -by)) / STEP, where).toBeLessThan(4)
      expect(jerkOf(heights), where).toBeLessThan(1.7)
    }
  })

  it.each(JUMPS)('of somebody who %s leaves the hips below the body', (_, walk) => {
    for (const slope of [0, 0.27, -0.27]) for (const late of [0, 3, 7]) {
      const scene = walkScene({ groundAt: (ahead) => ahead * slope })
      scene.go(0.6 + late * STEP, walk)
      scene.go(STEP, { ...walk, jump: true })
      const behind = landed(scene, walk).map((moment) => moment.behind)
      expect(Math.max(...behind) - Math.min(...behind), `slope ${slope}, late by ${late}`).toBeLessThan(0.08)
    }
  })
})
