import * as THREE from 'three'
import type { Look } from '../../player/look'
import { EYE } from '../../player/skeleton'
import { GLSL_CLOTH, GLSL_PARTS, type Clothes } from '../bodyMaterial'
import { CLOTH } from '../bodyShape'
import { float } from '../glsl'
import { patchMaterial } from '../shaderKit'
import { GLSL_FACE, type OnHead } from './faceShader'

/** Radians from the front of an eye to the rim of the iris (a circle of 11.8 mm in everybody) and to that of the pupil, which is wide in the dusk of a forest. */
const IRIS = Math.asin(0.0059 / EYE.r)
const PUPIL = 0.42

/** Wet and smooth. Nobody has white eyes: they are a warm grey, redder toward the corners, and lie in the shade of lids and brows. */
const EYES = /* glsl */ `
uniform vec3 uEyes;
Cloth eye(){
  vec3 e = (onFace() - vec3(${float(EYE.x)}, 0.0, ${float(EYE.ahead)})) / ${float(EYE.r)};
  float out_ = acos(clamp(e.z / length(e), -1.0, 1.0)) / ${float(IRIS)};
  vec2 way = normalize(e.xy + 1e-5);
  // Threads run to the middle. The iris is lighter and warmer around the pupil, and ends in a dark, soft ring.
  float threads = vnoise(way * 10.0 + out_ * 0.5) * 0.55 + vnoise(way * 27.0 - out_ * 0.8 + 5.0) * 0.45;
  vec3 iris = uEyes * (0.45 + 1.15 * threads) * mix(vec3(1.5, 1.3, 1.05), vec3(0.95), smoothstep(0.45, 0.72, out_)) * mix(1.0, 0.28, smoothstep(0.74, 1.0, out_));
  vec3 ball = vec3(0.5, 0.455, 0.42) * mix(vec3(1.0), vec3(0.95, 0.66, 0.6), 0.7 * smoothstep(1.5, 3.1, out_));
  ball *= 1.0 - 0.1 * smoothstep(0.62, 0.8, vnoise(vec2(e.x * 5.0, e.y * 38.0) + 3.0)) * smoothstep(1.4, 2.4, out_);
  vec3 color = mix(iris, ball, smoothstep(0.92, 1.12, out_));
  // The clear front stands out like a watch glass: it catches the light of the sky on its own.
  float glass = 0.0011 * (1.0 - smoothstep(0.0, 1.15, out_));
  return Cloth(mix(vec3(0.004), color, smoothstep(${float(PUPIL - 0.05)}, ${float(PUPIL + 0.05)}, out_)), 0.09, glass);
}`

/** The scarf is wound around the hood: only what of it is nearer to the middle of the neck than this, metres, lies in the shade of the hood. */
const SCARF = { inside: 0.078, outside: 0.1 } as const
/** Stitches of hat and scarf: how many ribs go up around the hat, how many rows go around the scarf, and their size along the wool, metres. */
const KNIT = { ribs: 90, row: 0.0046, rib: 0.0075, rows: 108 } as const
/** Ribbed knitting: columns of small V-shaped stitches that run up the hat, and along the scarf. */
const WOOL = /* glsl */ `
uniform vec3 uHat, uScarf;
/** at counts ribs and rows. size: the smaller side of a stitch, metres. */
Cloth knitted(vec3 color, vec2 at, float size){
  float rib = abs(fract(at.x) - 0.5) * 2.0;
  float row = fract(at.y + rib * 0.55);
  float close = near(size);
  float round = sqrt(max(0.0, 1.0 - rib * rib)), knot = 1.0 - abs(row - 0.5) * 2.0;
  float height = (round * 0.0011 + knot * round * 0.0005) * close + cloth(75.0) * 0.0007;
  float deep = mix(0.8, (0.5 + 0.5 * round) * (0.72 + 0.28 * knot), close);
  return Cloth(color * deep * (0.85 + 0.4 * cloth(210.0)) * 1.2, 0.95, height);
}
/** The fibres that stand out from wool catch the light where one looks along it. */
vec3 fluffy(vec3 color, vec3 n){ return color * (1.0 + 0.55 * pow(max(0.0, 1.0 - abs(dot(n, normalize(vFromEye)))), 3.0)); }
/** 0..1 around the head, with the ends of the knitting at the back. */
float around(){ return atan(vRest.x, -vRest.z) / 6.28319; }
Cloth hat(){
  // The ribs meet at the top, and the rows are counted along the wool: down the sides, and then level toward the middle.
  float out_ = max(length(vRest.xz), 0.0001), down = atan(out_, vRest.y - ${float(EYE.y + 0.045)}) * 0.098;
  return knitted(uHat, vec2(around() * ${float(KNIT.ribs)}, (down + 0.2 * vRest.z * smoothstep(0.05, 0.09, out_)) / ${float(KNIT.row)}), min(${float(KNIT.row)}, out_ * ${float((2 * Math.PI) / KNIT.ribs)}));
}
/** Six pieces of cotton that meet below a button, and a peak with rows of stitches that follow its edge. */
Cloth cap(){
  vec3 p = onFace();
  float crumpled = cloth(60.0), out_ = max(length(vRest.xz), 0.0001);
  Cloth c = Cloth((uHat * 1.45 + 0.02) * (0.72 + 0.28 * crumpled), 0.93, crumpled * 0.0008 + cloth(260.0) * 0.0002);
  bool isPeak = p.z > 0.1 && p.y < 0.042 + 0.1 * (0.1 - p.z);
  float seam = (abs(fract(around() * 6.0) - 0.5) - 0.5) * out_ * 1.0472;
  float rows = length(vec2(p.x * 1.1, p.z - 0.093));
  float thread = isPeak ? stitches(abs(fract(rows / 0.0085) - 0.5) * 0.0085, atan(p.x, p.z - 0.093) * 0.06, 0.004) : stitches(abs(seam) - 0.0032, p.y + out_, 0.004);
  c.height -= (isPeak ? 0.0 : 0.0011 * line(seam, 0.0011)) + 0.0003 * thread * near(0.002);
  c.color *= 1.0 - 0.25 * min(thread, 1.0) * near(0.002);
  return c;
}
Cloth scarf(){ return knitted(uScarf, vec2((vRest.y - 0.25 * vRest.z) / ${float(KNIT.rib)}, around() * ${float(KNIT.rows)}), 0.0058); }`

/** Hat or cap, scarf and eyes: what others see of a walker above the collar besides the skin. As with the clothes, everybody has a material of their own. */
export const createFace = (onHead: OnHead): Clothes => {
  const [eyes, hat, scarf] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const wear = ({ face, wool }: Look): void => { eyes.set(...face.eyes); hat.set(...wool.hat); scarf.set(...wool.scarf) }
  const material = patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0 }), 'face', {
    unshaded: true,
    uniforms: { uEyes: { value: eyes }, uHat: { value: hat }, uScarf: { value: scarf }, ...onHead },
    vertexHead: 'attribute float aCloth, aOpen; varying vec3 vRest; varying float vCloth, vOpen; varying vec4 vDetail;',
    vertexLocal: 'vRest = position; vCloth = aCloth; vOpen = aOpen; vDetail = vec4(0.0);',
    fragmentHead: `${GLSL_PARTS}${GLSL_CLOTH}${GLSL_FACE}${EYES}${WOOL}`,
    surface: /* glsl */ `
      Cloth c;
      if (vCloth < ${CLOTH.hat}.5) c = hat();
      else if (vCloth < ${CLOTH.cap}.5) c = cap();
      else if (vCloth < ${CLOTH.scarf}.5) c = scarf();
      else c = eye();
      bool isEye = vCloth > ${CLOTH.scarf}.5, isScarf = !isEye && vCloth > ${CLOTH.cap}.5;
      vec3 place = onFace();
      float shade = isScarf ? mix(hooded(place), 1.0, smoothstep(${float(SCARF.inside)}, ${float(SCARF.outside)}, length(place.xz))) : hooded(place);
      sNormal = relief(gNormal, c.height);
      float open = smoothstep(0.1, 0.95, vOpen);
      // Brows and lids keep the light of the sky away from the upper half of an eye.
      sOcclusion = (isEye ? mix(0.8, 0.22, smoothstep(-0.15, 0.3, gNormal.y)) * mix(1.0, 0.75, uPeak) : mix(0.25, 1.0, open)) * shade;
      sAlbedo = isEye ? c.color : fluffy(c.color, gNormal) * mix(0.55, 1.0, open) * mix(1.0, 0.7, uWet);
      sRough = isEye ? c.rough : c.rough * mix(1.0, 0.72, uWet);`,
  })
  return { material, wear }
}
