/**
 * Leaves that the shader draws on a flat sheet, so that they have an outline and veins without a texture.
 *
 * ivyPicture(at, seed): colour and outline of an ivy leaf with five lobes. `at` runs from its foot to the tip along y, 1 long, and about
 * 0.55 to both sides. Pale veins run into the lobes.
 */
export const GLSL_IVY = /* glsl */ `
vec4 ivyPicture(vec2 at, float seed){
  vec2 p = at - vec2(0.0, 0.34);
  float angle = atan(p.x, p.y), r = length(p);
  float lobes = pow(abs(cos(angle * 2.86)), 1.4);
  float edge = mix(0.25, 0.56, lobes * (0.55 + 0.45 * cos(angle))) * (0.86 + 0.14 * cos(angle));
  float outline = (edge - r) / max(fwidth(edge - r), 0.004) + 0.5;
  // Too small on the screen for an outline: a dot that is as dark as a leaf is wide.
  float tiny = smoothstep(0.18, 0.5, fwidth(at.y));
  float vein = (1.0 - smoothstep(0.0, 0.028 + fwidth(at.x), abs(sin(angle * 2.86)) * r)) * step(0.15, lobes) * (1.0 - tiny);
  float young = smoothstep(0.72, 1.0, fract(seed * 5.1));
  vec3 color = mix(vec3(0.028, 0.066, 0.018), vec3(0.075, 0.145, 0.032), fract(seed * 3.3));
  color = mix(color, vec3(0.16, 0.25, 0.055), young * 0.75);
  // A few leaves are old and turn yellow or red.
  color = mix(color, mix(vec3(0.24, 0.13, 0.03), vec3(0.16, 0.035, 0.025), fract(seed * 17.0)), step(0.955, fract(seed * 11.7)));
  color = mix(color, color * 1.7 + 0.035, vein * 0.6);
  return vec4(color * (0.8 + 0.5 * r), clamp(mix(outline, 0.75, tiny), 0.0, 1.0));
}
`

/**
 * beechPicture(at): brightness and outline of a beech leaf, an oval with a short point. `at` runs from -1 to 1 across it, and from 0 at the
 * stalk to 1 at the tip. Between two side veins the leaf is folded: one half of each fold is in the light.
 */
export const GLSL_BEECH = /* glsl */ `
vec2 beechPicture(vec2 at){
  float t = clamp(at.y, 0.001, 0.999), x = abs(at.x);
  float edge = min(pow(sin(3.1416 * pow(t, 0.85)), 0.7), (1.0 - t) * 3.4) * 0.96 + 0.035 * sin(t * 46.0) - x;
  float outline = edge / max(fwidth(edge), 0.02) + 0.5;
  float folds = t * 7.0 - x * 0.95;
  float clear = 1.0 - smoothstep(0.15, 0.5, fwidth(folds));
  float fold = fract(folds);
  float shade = 1.0 + clear * (0.34 * (fold - 0.5) - 0.3 * smoothstep(0.8, 1.0, abs(fold - 0.5) * 2.0));
  shade *= 1.0 - 0.3 * clear * (1.0 - smoothstep(0.03, 0.09, x));
  return vec2(shade * (at.x > 0.0 ? 1.08 : 0.92), clamp(outline, 0.0, 1.0));
}
`
