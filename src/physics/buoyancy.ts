import { add, clamp01, length, rotate, scale, vec3, type Vec3 } from '../core/math'
import type { Item } from './physicsWorld'

export interface WaterField {
  /** Water surface height, or null where it is dry. */
  surfaceAt(x: number, z: number): number | null
  velocityAt(x: number, z: number): { readonly x: number; readonly z: number }
}

const WATER = 1000
const G = 9.81
/** Push per square metre and (m/s)^2, and a smaller part that also works at low speed. */
const DRAG = 620
const VISCOUS = 90

export interface WaterContact {
  readonly itemId: number
  /** 0 = dry, 1 = fully under water. */
  readonly submerged: number
  readonly position: Vec3
  readonly speed: number
}

/**
 * Lift and drag for items in the stream. Drag is capped at the impulse that would match the
 * flow within this step, so light sticks follow the water and never overshoot it.
 */
export const applyWater = (items: Iterable<Item>, water: WaterField, dt: number): readonly WaterContact[] => {
  const contacts: WaterContact[] = []
  for (const item of items) {
    const { body } = item
    if (!body.isEnabled() || !body.isDynamic()) continue
    const position = body.translation()
    const rotation = body.rotation()
    let wetVolume = 0
    let volume = 0
    const pushes: { impulse: Vec3; at: Vec3 }[] = []
    const share = item.mass / item.floats.length
    for (const point of item.floats) {
      volume += point.volume
      const at = add(position, rotate(rotation, point.local))
      const surface = water.surfaceAt(at.x, at.z)
      if (surface === null) continue
      const under = clamp01((surface - (at.y - point.radius)) / (2 * point.radius))
      if (under === 0) continue
      wetVolume += point.volume * under
      const flow = water.velocityAt(at.x, at.z)
      const v = body.velocityAtPoint(at)
      const relative = vec3(flow.x - v.x, -v.y, flow.z - v.z)
      const speed = length(relative)
      const area = Math.min(0.12, point.volume / point.radius) * under
      const wanted = (DRAG * speed + VISCOUS) * area * dt
      const matched = share * 0.5
      const lift = WATER * G * point.volume * under * dt
      const drag = scale(relative, Math.min(wanted, matched))
      pushes.push({ impulse: vec3(drag.x, drag.y + lift, drag.z), at })
    }
    if (wetVolume === 0) continue
    const submerged = wetVolume / volume
    const floats = (WATER * wetVolume) / item.mass > 0.75
    const v = body.linvel()
    contacts.push({ itemId: item.id, submerged, position: vec3(position.x, position.y, position.z), speed: length(v) })
    // A sleeping body only wakes when the water could move it.
    if (body.isSleeping() && !floats) continue
    for (const { impulse, at } of pushes) body.applyImpulseAtPoint(impulse, at, floats)
  }
  return contacts
}
