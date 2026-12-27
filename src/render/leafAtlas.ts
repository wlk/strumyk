import { LEAF_ATLAS } from '../config/leafAtlas'

const { columns, rows } = LEAF_ATLAS

/** `leafUv(kind, uv)`: where a leaf is in the picture of all leaves. A little inside of its cell, because of smaller mipmaps. */
export const GLSL_LEAF_UV = /* glsl */ `
vec2 leafUv(float kind, vec2 at){
  return (vec2(mod(kind, ${columns}.0), floor(kind / ${columns}.0)) + at * 0.96 + 0.02) / vec2(${columns}.0, ${rows}.0);
}
`
