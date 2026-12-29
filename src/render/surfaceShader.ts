import { float } from './glsl'
import { FLAT } from './reliefMaps'
import { layerIndex, type Layer } from './surfaces'

/**
 * Skin: a surface from the photos at one point. Its colour, its height 0..1, and how it leans along u and v.
 * skinAt(uv, layer) for surfaces that are drawn as they come. Where the choice of the layer differs from pixel to pixel, take
 * skinAt(uv, dx, dy, layer) and the slopes of uv from outside of the choice: otherwise seams show.
 */
export const GLSL_SKIN = /* glsl */ `
uniform sampler2DArray uAlbedo, uRelief;
struct Skin { vec3 color; float height; vec2 lean; };
vec2 leanOf(vec2 stored){ return stored * ${float(255 / (255 - FLAT))} - ${float(FLAT / (255 - FLAT))}; }
Skin skinAt(vec2 uv, float layer){
  vec4 seen = texture(uAlbedo, vec3(uv, layer));
  return Skin(seen.rgb, seen.a, leanOf(texture(uRelief, vec3(uv, layer)).rg));
}
Skin skinAt(vec2 uv, vec2 dx, vec2 dy, float layer){
  vec4 seen = textureGrad(uAlbedo, vec3(uv, layer), dx, dy);
  return Skin(seen.rgb, seen.a, leanOf(textureGrad(uRelief, vec3(uv, layer), dx, dy).rg));
}
Skin mixSkins(Skin a, Skin b, float t){ return Skin(mix(a.color, b.color, t), mix(a.height, b.height, t), mix(a.lean, b.lean, t)); }
`

/**
 * Cover: the same on something solid, where "lean" is in the axes of the thing.
 * coverAt(q, normal, layer) lays a picture around it from all sides, and blends them where it turns. q is in pictures, not in metres.
 * With the slopes of q, coverAt(q, dx, dy, normal, layer), it may be called where some pixels do not come.
 */
export const GLSL_COVER = /* glsl */ `
struct Cover { vec3 color; float height; vec3 lean; };
Cover coverAt(vec3 q, vec3 dx, vec3 dy, vec3 normal, float layer){
  vec3 share = max(pow(abs(normal), vec3(5.0)) - 0.03, 0.0);
  share /= share.x + share.y + share.z;
  Cover sum = Cover(vec3(0.0), 0.0, vec3(0.0));
  if (share.x > 0.0) { Skin k = skinAt(q.zy, dx.zy, dy.zy, layer); sum.color += k.color * share.x; sum.height += k.height * share.x; sum.lean += vec3(0.0, k.lean.yx) * share.x; }
  if (share.y > 0.0) { Skin k = skinAt(q.xz, dx.xz, dy.xz, layer); sum.color += k.color * share.y; sum.height += k.height * share.y; sum.lean += vec3(k.lean.x, 0.0, k.lean.y) * share.y; }
  if (share.z > 0.0) { Skin k = skinAt(q.xy, dx.xy, dy.xy, layer); sum.color += k.color * share.z; sum.height += k.height * share.z; sum.lean += vec3(k.lean.xy, 0.0) * share.z; }
  return sum;
}
Cover coverAt(vec3 q, vec3 normal, float layer){ return coverAt(q, dFdx(q), dFdy(q), normal, layer); }
`

/** Names of layers for a shader: `{ MOSS: 'moss' }` lets it write MOSS. */
export const glslLayers = (names: Readonly<Record<string, Layer>>): string =>
  Object.entries(names).map(([name, layer]) => `#define ${name} ${layerIndex(layer)}.0\n`).join('')
