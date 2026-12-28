import { BODY } from '../player/skeleton'
import { HEM } from './bodyShape'
import { CAP_FROM, QUILT, SHIRT_CUT } from './topShape'

const number = (value: number): string => value.toFixed(4)
/** Cloth is this much darker in its folds than where it is worn. */
export const IN_FOLDS = 0.44

/**
 * What tops are made of, besides the waxed cotton of the jacket. All of them take their colour from it: others know a walker by
 * that. `uCoat` says what a jacket and its hood are made of: x thin coated cloth, y nylon full of down, 0 for both is waxed cotton.
 */
export const GLSL_COATS = /* glsl */ `
uniform vec3 uJacket;
uniform vec2 uCoat;
uniform float uRain;
/** Drops stand on cloth that lets no water through. */
float beads(){
  // Seen from the side that the cloth looks to: on a slanting plane they lay in rows.
  vec3 side = abs(cross(dFdx(vRest), dFdy(vRest)));
  vec2 p = (side.y > max(side.x, side.z) ? vRest.xz : side.x > side.z ? vRest.zy + 0.37 : vRest.xy) * 230.0, cell = floor(p);
  float size = 0.18 + 0.26 * hash12(cell);
  return smoothstep(size, size * 0.55, length(fract(p) - 0.5 + (hash22(cell) - 0.5) * 0.4)) * step(0.55, hash12(cell + 3.0)) * smoothstep(0.0016, 0.0006, length(fwidth(vRest)));
}
/** Seams run around the cloth up to this height, metres. */
float gSewnUpTo = 10.0;
/** x: height between the seams of a quilted jacket, 0..1; y: 1 on a seam. */
vec2 quilt(){
  float off = abs(fract((min(vRest.y, gSewnUpTo) - ${number(QUILT.from)}) / ${number(QUILT.each)}) - 0.5) * 2.0;
  return vec2(sqrt(max(0.0, 1.0 - off * off * off)), smoothstep(0.955, 0.985, off));
}
/** Smooth nylon that shines a little, with small wrinkles beside the seams. */
Cloth nylon(float worn){
  vec2 q = quilt();
  float wrinkled = pow(1.0 - abs(vnoise(vec2((vRest.x + vRest.z) * 95.0, vRest.y * 26.0)) * 2.0 - 1.0), 2.0) * (1.0 - 0.7 * q.x);
  vec3 color = (uJacket * 1.3 + 0.012) * (0.78 + 0.22 * worn) * (1.0 - 0.45 * q.y);
  return Cloth(color, 0.46, wrinkled * 0.0016 - q.y * 0.0012 + cloth(170.0) * 0.0002);
}
/** The cloth of a jacket without its seams. */
Cloth coat(float worn){
  float crumpled = cloth(52.0), fine = cloth(150.0);
  Cloth c = Cloth(mix(uJacket * ${number(IN_FOLDS)}, uJacket, worn * 0.7 + crumpled * 0.3), 0.7, crumpled * 0.0017 + fine * 0.0005);
  if (uCoat.x > 0.5) c = Cloth((uJacket * 1.5 + 0.015) * (0.84 + 0.16 * crumpled), 0.34, crumpled * 0.0011 + cloth(23.0) * 0.0026);
  if (uCoat.y > 0.5) c = nylon(worn);
  float wet = beads() * smoothstep(0.02, 0.3, uRain);
  c.height += wet * 0.0007;
  c.rough = mix(c.rough, 0.12, wet);
  return c;
}`

/** How many checks go around the chest and around a sleeve: whole numbers, so that they meet at the back. Rows of them for each metre. */
const CHECKS = { chest: 24, sleeve: 9, rows: 23 } as const
/** A cotton shirt with checks that many washes have made pale. */
export const SHIRT = /* glsl */ `
/** 1 on every other stripe, soft where stripes get smaller than pixels. \`pixel\`: how many of them fit into one. */
float striped(float at, float pixel){
  float wide = clamp(pixel, 0.02, 0.5);
  return mix(smoothstep(0.25 - wide, 0.25 + wide, abs(fract(at) - 0.5)), 0.5, smoothstep(0.35, 0.5, wide));
}
Cloth shirt(float worn){
  float crumpled = cloth(48.0);
  vec3 color = uJacket * 1.55 + 0.055;
  bool isSleeve = vDetail.x > 0.5 && vDetail.x < 1.5, isCollar = vDetail.x > 1.5;
  vec2 middle = isSleeve ? vec2(abs(vRest.x) - ${number(BODY.shoulder.x)}, vRest.z) : vec2(-vRest.z, vRest.x);
  float each = isSleeve ? ${number(CHECKS.sleeve / (2 * Math.PI))} : ${number(CHECKS.chest / (2 * Math.PI))};
  // Taken from the place and not from the angle: that jumps where it has gone around, and a line would show there.
  float pixel = length(fwidth(vRest));
  float along = striped(vRest.y * ${number(CHECKS.rows)}, pixel * ${number(CHECKS.rows)}), across = striped(atan(middle.y, middle.x) * each, pixel * each / max(length(middle), 0.01));
  color *= (1.0 - 0.3 * along) * (1.0 - 0.3 * across);
  Cloth c = Cloth(color * mix(0.66, 1.0, worn * 0.6 + crumpled * 0.4), 0.92, crumpled * 0.0015 + cloth(120.0) * 0.0004);
  float stitch = 0.0036, thread = 0.0;
  if (isSleeve) thread = stitches(vRest.y - ${number(SHIRT_CUT.sleeveEnd + 0.018)}, vRest.z + vRest.x, stitch);
  else if (!isCollar) {
    thread = stitches(vRest.y - ${number(HEM + 0.018)}, vRest.x + vRest.z, stitch);
    if (vRest.z < 0.0) {
      // The strip with the buttons.
      thread += stitches(abs(vRest.x) - 0.0135, vRest.y, stitch);
      c.height += 0.0011 * smoothstep(0.0165, 0.0152, abs(vRest.x));
      float button = length(vec2(vRest.x, (fract((vRest.y - 0.9) / 0.088) - 0.5) * 0.088));
      float isButton = smoothstep(0.0058, 0.0052, button) * step(0.9, vRest.y);
      c.height += 0.0012 * isButton - 0.0006 * smoothstep(0.0036, 0.003, button) * isButton;
      c.color = mix(c.color, vec3(0.34, 0.31, 0.26), isButton);
      c.rough = mix(c.rough, 0.4, isButton);
    }
  }
  c.height -= 0.0004 * thread;
  c.color = mix(c.color, uJacket * 0.8, min(thread, 1.0) * 0.4);
  return c;
}`

/** Down in chambers, with a zip in front. */
export const DOWN = /* glsl */ `
Cloth down(float worn){
  bool isSleeve = vDetail.x > 0.5;
  if (isSleeve) gSewnUpTo = ${number(CAP_FROM)};
  Cloth c = coat(worn);
  if (vRest.z < 0.0 && abs(vRest.x) < 0.03) {
    float zip = abs(vRest.x), teeth = step(0.5, fract(vRest.y * 260.0));
    float isZip = smoothstep(0.0055, 0.0045, zip);
    c.color = mix(c.color, uJacket * 0.4 + 0.008 * teeth, isZip);
    c.height += isZip * (0.0005 * teeth - 0.0016);
  }
  return c;
}`
