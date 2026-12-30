import * as THREE from 'three'
import { MOST_MARKS, type Mark, type MarkKind } from '../sim/lens'
import { GLSL_DEVELOPED, PICTURE } from './post'
import { shared } from './shaderKit'

/** The numbers by which the shader knows them. */
const KINDS: Readonly<Record<MarkKind, number>> = { water: 0, snow: 1, mud: 2, leaf: 3, twig: 4 }

const VERTEX = /* glsl */ `
attribute vec4 aPlace, aLook; uniform float uAspect;
varying vec2 vAt, vMiddle, vUnit; varying vec4 vLook;
void main(){
  vec2 reach = aPlace.z * vec2(1.0 / uAspect, 1.0);
  // What is turned: leaves and twigs lie on the lens in any direction, drops always hang down.
  float turn = aLook.x > 2.5 ? aPlace.w : 0.0;
  vAt = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * position.xy;
  vMiddle = aPlace.xy * 0.5 + 0.5; vUnit = reach * 0.5; vLook = aLook;
  gl_Position = vec4(aPlace.xy + position.xy * reach, 0.0, 1.0);
}`

/**
 * Everything on the lens is so close that it is out of focus: soft edges, and what is behind it shines through. So all colours come from
 * the picture behind, and the marks are as dark or as bright as the forest is.
 */
const FRAGMENT = /* glsl */ `
uniform sampler2D tColor; uniform float uExposure; uniform vec3 uLeafA, uLeafB;
varying vec2 vAt, vMiddle, vUnit; varying vec4 vLook;
#include <common>
${GLSL_DEVELOPED}
// The mean of a piece of the picture. The sun and its glitter would make single points of it blink.
vec3 seen(vec2 at, vec2 size){
  vec3 sum = vec3(0.0);
  for (int n = 0; n < 16; n++) sum += min(texture2D(tColor, at + (vec2(n & 3, n >> 2) - 1.5) * 0.25 * size).rgb, vec3(2.0));
  return sum / 16.0;
}
vec3 behind(float around){ return seen(vMiddle, around * vUnit); }
void main(){
  float seed = vLook.y, shows = vLook.z, melted = vLook.w, angle = atan(vAt.y, vAt.x);
  float wobble = 0.5 * sin(angle * 2.0 + seed * 40.0) + 0.3 * sin(angle * 3.0 + seed * 71.0) + 0.2 * sin(angle * 5.0 + seed * 97.0);
  vec3 light; float body;
  if (vLook.x < 1.5) {
    // A drop is a lens of its own and has nearly the whole forest in it, upside down: the ground above, the light of the sky below.
    float r = length(vAt * vec2(1.12, 0.96 - 0.12 * vAt.y)) * (1.0 + 0.09 * wobble);
    light = seen(mix(vec2(0.5), vMiddle, 0.4) - vAt * vec2(0.36, 0.44), vec2(0.14));
    // Its rim is dark all around: without that only half of it could be told from a white sky.
    light = mix(light, vec3(dot(light, vec3(0.333))), 0.45) * (1.0 - 0.5 * smoothstep(0.35, 0.8, r));
    body = (1.0 - smoothstep(0.5, 0.95, r)) * 0.66;
    if (vLook.x > 0.5) {
      float flake = (1.0 - smoothstep(0.25, 0.95, length(vAt) * (1.0 + 0.3 * wobble))) * 0.75;
      vec3 around = behind(6.0);
      light = mix(max(around, vec3(dot(around, vec3(0.333)))) * vec3(1.12, 1.18, 1.26) + 0.06, light, melted);
      body = mix(flake, body, melted);
    }
  } else if (vLook.x < 2.5) {
    light = behind(4.0) * vec3(0.3, 0.225, 0.155);
    body = (1.0 - smoothstep(0.25, 0.85, length(vAt) * (1.0 + 0.32 * wobble))) * 0.72;
  } else if (vLook.x < 3.5) {
    float along = vAt.x, half_ = 0.5 * pow(max(1.0 - along * along, 0.0), 0.8), side = vAt.y + 0.16 * along * along - 0.08;
    light = mix(uLeafA, uLeafB, seed) * (0.05 + 2.1 * dot(behind(5.0), vec3(0.333))) * (1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.14, abs(side))));
    body = (1.0 - smoothstep(half_ * 0.3, half_ + 0.06, abs(side))) * (1.0 - smoothstep(0.6, 1.0, abs(along))) * 0.68;
  } else {
    float side = abs(vAt.y - 0.14 * sin(vAt.x * 2.4 + seed * 6.0));
    light = behind(4.0) * vec3(0.24, 0.19, 0.16);
    body = (1.0 - smoothstep(0.0, 0.12, side)) * (1.0 - smoothstep(0.55, 1.0, abs(vAt.x))) * 0.7;
  }
  gl_FragColor = vec4(developed(light, vMiddle), body * shows);
  #include <colorspace_fragment>
}`

/** Drops, specks, flakes and bits of leaves on the lens. They lie on the finished picture, and only cost the few pixels that they cover. */
export class LensView {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(MOST_MARKS * 4), 4).setUsage(THREE.DynamicDrawUsage)
  private readonly look = new THREE.InstancedBufferAttribute(new Float32Array(MOST_MARKS * 4), 4).setUsage(THREE.DynamicDrawUsage)

  constructor() {
    const square = new THREE.PlaneGeometry(2, 2)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setIndex(square.getIndex())
    geometry.setAttribute('position', square.getAttribute('position'))
    geometry.setAttribute('aPlace', this.place)
    geometry.setAttribute('aLook', this.look)
    geometry.instanceCount = 0
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { ...PICTURE, uAspect: { value: 1 }, uLeafA: shared.uLeafA, uLeafB: shared.uLeafB },
    }))
    this.mesh.frustumCulled = false
  }

  /** Without any it stays in the scene: so its shader is ready when the first drop falls. */
  show(marks: readonly Mark[], aspect: number): void {
    const { geometry, material } = this.mesh
    marks.forEach(({ kind, x, y, size, turn, seed, shows, melted }, n) => {
      this.place.setXYZW(n, x, y, size, turn)
      this.look.setXYZW(n, KINDS[kind], seed, shows, melted)
    })
    geometry.instanceCount = marks.length
    this.place.needsUpdate = this.look.needsUpdate = marks.length > 0
    material.uniforms.uAspect!.value = aspect
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
