/** Where the player stands and looks, on the map. */
export interface Sight { readonly x: number; readonly z: number; readonly yaw: number }

/** Wide enough for the corners of a very wide screen, and for turning a little before the lists are renewed. */
const HALF_ANGLE_COS = Math.cos((66 * Math.PI) / 180)

/** Whether something can be in the picture. Closer than `always` everything counts: it casts shadows and is mirrored. */
export const isInSight = ({ x, z, yaw }: Sight, atX: number, atZ: number, always: number): boolean => {
  const [dx, dz] = [atX - x, atZ - z]
  const distance = Math.hypot(dx, dz)
  return distance < always || dx * -Math.sin(yaw) + dz * -Math.cos(yaw) > distance * HALF_ANGLE_COS
}
