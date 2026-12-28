import { BODY } from '../player/skeleton'

const number = (value: number): string => value.toFixed(4)

/**
 * Light goes into skin and comes out again beside the place where it went in, red light furthest of all. So the edge between the
 * sunny and the shady side of a face is soft and reddish. The numbers tell how far each colour gets around that edge. `gSkin` is 1
 * on skin and 0 on whatever else the same material draws.
 */
export const GLSL_SKIN_LIGHT = /* glsl */ `
#undef RE_Direct
#define RE_Direct RE_Direct_Skin
#define LIT_FROM -0.2
float gSkin = 0.0;
void RE_Direct_Skin(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight){
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  const vec3 around = vec3(0.2, 0.1, 0.07);
  float facing = dot(geometryNormal, directLight.direction);
  vec3 beyond = max(saturate((facing + around) / (1.0 + around)) - saturate(facing), 0.0) * gSkin;
  reflectedLight.directDiffuse += beyond * directLight.color * BRDF_Lambert(material.diffuseContribution);
}
`

/** From where on a finger is the nail: in joints along it, and half its width as a share of the radius of the finger. */
const NAIL = { from: 2.4, to: 2.95, wide: 0.7 } as const
/**
 * Bare hands and arms. Hands have worked: red knuckles, wrinkles over the joints, folds inside, and a little earth. The palm is paler
 * than the back, most of all on dark skin. The outside of an arm has seen more sun than the inside.
 */
export const BARE_SKIN = /* glsl */ `
uniform vec3 uSkin;
/** A soft hill around a joint of a finger. */
float at(float along, float joint, float wide){ float d = (along - joint) / wide; return exp(-d * d); }
Cloth bareSkin(){
  float along = vDetail.x, across = vDetail.y, aside = vDetail.z;
  float down = ${number(BODY.wrist)} - vRest.y, x = abs(vRest.x) - ${number(BODY.shoulder.x)};
  float pixel = length(fwidth(vRest)), close = smoothstep(0.0019, 0.0007, pixel), middling = smoothstep(0.0032, 0.0012, pixel);
  float fair = smoothstep(0.07, 0.34, dot(uSkin, vec3(0.3, 0.6, 0.1)));
  float finger = smoothstep(0.05, 0.25, along), back = smoothstep(-0.0045, 0.0045, aside), hand = smoothstep(0.0, 0.03, down);
  vec3 color = uSkin * (0.9 + 0.2 * cloth(31.0)) * mix(vec3(0.94, 0.88, 0.84), vec3(1.0), smoothstep(0.012, -0.02, x));

  float palm = hand * mix(smoothstep(0.003, -0.007, x), 1.0 - back, finger);
  color = mix(color, mix(uSkin * 2.1 + vec3(0.05, 0.025, 0.018), uSkin * vec3(1.04, 0.86, 0.82), fair), palm * 0.8);
  float knuckles = finger * back * max(at(along, 1.0, 0.24), at(along, 2.0, 0.24)) + (1.0 - finger) * smoothstep(0.004, 0.01, x) * line(down - 0.094, 0.011);
  float tips = smoothstep(2.2, 2.8, along);
  color = mix(color, uSkin * mix(vec3(0.72, 0.62, 0.6), vec3(1.0, 0.68, 0.62), fair), min(0.6 * knuckles + 0.45 * tips, 0.75));

  // Wrinkles run across the joints: many fine ones on the back, two folds inside.
  float height = (cloth(430.0) * 0.00012 + cloth(190.0) * 0.00016) * close, side = vRest.z * 95.0 + vRest.x * 70.0;
  float fine = 1.0 - abs(vnoise(vec2(along * 21.0, side * 0.35)) * 2.0 - 1.0);
  for (int n = 1; n < 3; n++) {
    float joint = float(n), near = at(along, joint, 0.2) * finger * back * middling;
    height -= 0.0004 * near * fine * fine;
    color *= 1.0 - 0.16 * near * fine * fine * fine;
    float bent = along + (vnoise(vec2(joint * 5.0, side * 0.5)) - 0.5) * 0.09 - joint;
    float folds = max(at(bent, 0.0, 0.035), 0.6 * at(bent, 0.14, 0.03)) * finger * (1.0 - back) * middling;
    height -= 0.0006 * folds;
    color *= 1.0 - 0.28 * folds;
  }
  // Lines of the palm, and the cords that move the fingers under the skin on the back.
  float lines = 1.0 - abs(vnoise(vec2(vRest.y * 60.0 + vRest.z * 34.0, vRest.z * 21.0)) * 2.0 - 1.0);
  color *= 1.0 - 0.2 * smoothstep(0.93, 1.0, lines) * palm * (1.0 - finger) * middling;
  float spread = 0.6 + 0.4 * smoothstep(0.02, 0.09, down), onBack = (1.0 - finger) * smoothstep(0.004, 0.011, x) * smoothstep(0.015, 0.045, down) * smoothstep(0.098, 0.08, down);
  height += 0.0009 * onBack * (line(vRest.z + 0.0315 * spread, 0.0028) + line(vRest.z + 0.0105 * spread, 0.0028) + line(vRest.z - 0.0105 * spread, 0.0028) + line(vRest.z - 0.031 * spread, 0.0026));

  // The nail lies in the end of the finger, with a pale moon and a paler edge.
  vec2 n = vec2(across / ${number(NAIL.wide)}, (along - ${number((NAIL.from + NAIL.to) / 2)}) / ${number((NAIL.to - NAIL.from) / 2)});
  float off = pow(pow(abs(n.x), 3.0) + pow(abs(n.y), 3.0), 1.0 / 3.0);
  float nail = smoothstep(1.03, 0.95, off) * back * middling;
  height += (0.0004 * nail - 0.0005 * at(off, 1.06, 0.07) * back) * middling;
  vec3 plate = mix(uSkin, vec3(0.6, 0.42, 0.36), 0.35) * vec3(1.06, 0.92, 0.88);
  plate = mix(plate, vec3(0.62, 0.55, 0.48), 0.6 * max(smoothstep(0.7, 0.86, n.y), 0.6 * smoothstep(-0.55, -0.75, n.y)));
  color = mix(color, plate, nail);

  float earth = smoothstep(0.62, 0.9, (1.0 - cloth(38.0)) * 0.55 + cloth(105.0) * 0.3 + 0.24 * tips + 0.12 * knuckles) * hand;
  color = mix(color, vec3(0.075, 0.052, 0.035), 0.4 * earth);
  return Cloth(color, mix(mix(0.6, 0.38, nail), 0.9, earth * 0.6), height);
}`
