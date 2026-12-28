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
const vector = (...values: readonly number[]): string => `vec${values.length}(${values.map((value) => value.toFixed(3)).join(', ')})`

/**
 * rubbedOn(p, normal, rise, bark): how much mud sticks to a trunk at world position p, so far above its foot. It fills the cracks of the
 * bark first, and is on the side from which the animals come.
 */
export const GLSL_RUBBED = /* glsl */ `
#define RUBBED_MOST ${MUD.most.toFixed(2)}
#define RUBBED_DRY ${vector(...MUD.dry)}
#define RUBBED_WET ${vector(...MUD.wet)}
/** x, z, how high the mud goes. */
const vec3 RUBBED[${trunks.length}] = vec3[](${trunks.map(({ x, z, upTo }) => vector(x, z, upTo)).join(', ')});
/** Where the wallow is, seen from there. */
const vec2 RUBBED_FROM[${trunks.length}] = vec2[](${trunks.map(({ toX, toZ }) => vector(toX, toZ)).join(', ')});
float rubbedOn(vec3 p, vec3 normal, float rise, float bark){
  for (int n = 0; n < ${trunks.length}; n++) {
    vec2 d = p.xz - RUBBED[n].xy;
    if (dot(d, d) > ${(MUD.around ** 2).toFixed(3)}) continue;
    vec2 on = vec2(dot(d, vec2(-RUBBED_FROM[n].y, RUBBED_FROM[n].x)), p.y);
    // It sticks in patches. Flanks go back and forth: they draw it out sideways, and further up there are only single strokes.
    float patches = vnoise(on * vec2(9.0, 7.0)) * 0.5 + vnoise(on * vec2(27.0, 22.0) + 5.0) * 0.5;
    float strokes = vnoise(vec2(on.x * 6.0 + 9.0, on.y * 46.0 + on.x * 11.0)) * 0.7 + vnoise(on * vec2(30.0, 130.0)) * 0.3;
    float bare = clamp(0.5 + ((patches + strokes) * 0.5 - 0.5) * 3.2, 0.0, 1.0);
    float share = rise / RUBBED[n].z;
    float most = mix(${MUD.foot.toFixed(2)}, 1.0, smoothstep(0.0, ${MUD.flank[0].toFixed(2)}, share)) * (1.0 - smoothstep(${MUD.flank[1].toFixed(2)}, 1.25, share));
    most *= smoothstep(-0.75, 0.35, dot(normal.xz, RUBBED_FROM[n]));
    return smoothstep(0.0, 0.25, most * 1.3 - bare - bark * 0.25);
  }
  return 0.0;
}
`
