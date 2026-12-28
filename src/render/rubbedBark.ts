import { rubbedTrees, WALLOWS } from '../world/wallow'

/**
 * Mud on the bark of the trees beside a wallow. Metres: how far around the middle of the foot a trunk is looked for, and how high the mud
 * reaches at the very most. `flank`: most of it is between these shares of its height, because there the flanks of a boar are; `foot` is
 * how much is left below, where rain and leaves take it off again. Colours are linear: dried, and in rain.
 */
const MUD = { around: 0.4, most: 1.1, flank: [0.4, 0.5], foot: 0.75, dry: [0.225, 0.178, 0.125], wet: [0.095, 0.072, 0.05] } as const

const trunks = WALLOWS.flatMap((wallow) => rubbedTrees(wallow).map((tree) => {
  const [x, z] = [wallow.frame.x - tree.x, wallow.frame.z - tree.z]
  const away = Math.hypot(x, z)
  return { ...tree, toX: x / away, toZ: z / away }
}))
type Corner = readonly [x: number, z: number]
const corner = (outermost: typeof Math.min, beyond: number): Corner =>
  [outermost(...trunks.map(({ x }) => x)) + beyond, outermost(...trunks.map(({ z }) => z)) + beyond]
/** All of them stand between these two. */
const WITHIN = [corner(Math.min, -MUD.around), corner(Math.max, MUD.around)] as const
const vector = (...values: readonly number[]): string => `vec${values.length}(${values.map((value) => value.toFixed(3)).join(', ')})`

/**
 * rubbedOn(p, normal, rise, bark): how much mud sticks to a trunk at world position p, so far above its foot. It fills the cracks of the
 * bark first, and is on the side from which the animals come. This is a part of the shader of all wood: a table of the trunks and a loop
 * through it made the whole picture slower, also far away from any wallow.
 */
export const GLSL_RUBBED = /* glsl */ `
#define RUBBED_MOST ${MUD.most.toFixed(2)}
#define RUBBED_DRY ${vector(...MUD.dry)}
#define RUBBED_WET ${vector(...MUD.wet)}
float rubbedOn(vec3 p, vec3 normal, float rise, float bark){
  if (any(lessThan(p.xz, ${vector(...WITHIN[0])})) || any(greaterThan(p.xz, ${vector(...WITHIN[1])}))) return 0.0;
  // Seen from the trunk: this place, and the way to the wallow. And how high the mud goes.
  vec2 d, at = vec2(0.0), from = vec2(0.0);
  float upTo = 0.0;
${trunks.map(({ x, z, upTo, toX, toZ }) => `  d = p.xz - ${vector(x, z)}; if (dot(d, d) < ${(MUD.around ** 2).toFixed(3)}) { at = d; from = ${vector(toX, toZ)}; upTo = ${upTo.toFixed(3)}; }`).join('\n')}
  if (upTo == 0.0) return 0.0;
  vec2 on = vec2(dot(at, vec2(-from.y, from.x)), p.y);
  // It sticks in patches. Flanks go back and forth: they draw it out sideways, and further up there are only single strokes.
  float patches = vnoise(on * vec2(9.0, 7.0)) * 0.5 + vnoise(on * vec2(27.0, 22.0) + 5.0) * 0.5;
  float strokes = vnoise(vec2(on.x * 6.0 + 9.0, on.y * 46.0 + on.x * 11.0)) * 0.7 + vnoise(on * vec2(30.0, 130.0)) * 0.3;
  float bare = clamp(0.5 + ((patches + strokes) * 0.5 - 0.5) * 3.2, 0.0, 1.0);
  float share = rise / upTo;
  float most = mix(${MUD.foot.toFixed(2)}, 1.0, smoothstep(0.0, ${MUD.flank[0].toFixed(2)}, share)) * (1.0 - smoothstep(${MUD.flank[1].toFixed(2)}, 1.25, share));
  most *= smoothstep(-0.75, 0.35, dot(normal.xz, from));
  return smoothstep(0.0, 0.25, most * 1.3 - bare - bark * 0.25);
}
`
