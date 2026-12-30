import * as THREE from 'three'
import { float } from './glsl'
import { SHADOW_STEP } from './sunShadow'

/**
 * Trees far away have fewer leaves and simpler wood, but nobody should see how that changes while they walk. So the leaves have no versions: their
 * number follows the distance, one by one, and the fewer there are the larger is each. The wood has versions, and where one takes over from
 * another both are there for a few steps. All of this is found out by the graphics card for every tree in every picture: `versionsAt` only says what it may need.
 */
export const VERSIONS = { near: 0, far: 1, sketch: 2, mirrored: 3 } as const
export type Version = keyof typeof VERSIONS
/** Wood that is not a tree has no versions. */
const NO_TREE = -1

/** Up to this distance a tree has all of its leaves, metres. Beyond, as many as would look equally dense in the picture. */
const ALL_LEAVES = 12
/** A share of the leaves is as dense as all of them if each is larger by this power of the share. */
const GROWS = 0.45
/** The last leaves are still growing: so many of them, as a share of the others. */
const GROWING = 0.3
/** The water and shadows far away show no more than this share of the leaves. It is about what trees have where shadows far away begin. */
const MIRRORED = 0.3

/** Behind this distance only trunks and big limbs are drawn, and beyond the last nothing. Metres. */
const SKETCHED = 46
const LAST = 125
/** Low bushes are lost among the trunks sooner: metres, and as many more for every metre of their height. */
const LOW = { least: 27, perMetre: 22 } as const
/** Metres in which a tree at the end of its distance fades. */
const FADES = 12
/** The next version comes so many metres before the last one ends, and is complete so many before: only then the last one goes. */
const COMES = 3
const COMPLETE = 1.5
/** The finest twigs far away: every third has to do for all, and is so much bolder. They get fewer over so many metres. */
export const TWIGS = 3
const BOLD = 1.8
const TWIGS_GO = 8
/** Thin branches are not in the sketch. They are gone this long before it takes over, one after the other. */
const BRANCHES_GO = 12
/** With so many leaves on a tree nobody sees twigs far away, and with fewer than the first number all of them. */
const LEAFY = { from: 0.5, all: 0.62 } as const

/** The lists of trees are made anew after the eyes have moved by this much, metres: until then a tree may need what is not its turn yet. */
export const REASSIGN_DISTANCE = 1.2
const MARGIN = REASSIGN_DISTANCE + 0.1

/** How far away a tree is, metres: its foot, and the nearest part of its shadow. Without sun that is the same. */
export interface Away { readonly foot: number; readonly nearest: number }

/** Beyond this distance a tree of this height is not drawn, metres. */
export const lastSeen = (height: number): number => Math.min(LAST, LOW.least + LOW.perMetre * height)
export const MOST_AWAY = LAST

/**
 * The versions that a tree needs until the lists are made anew. `near`: up to where trees have all their twigs, metres. `isBush`: further away it is
 * lost among the reflections of trunks.
 */
export const versionsAt = ({ foot, nearest }: Away, near: number, isBush = false): readonly Version[] => {
  const [isNear, isFar] = [foot < near + MARGIN, foot > near - COMES - MARGIN && nearest < SKETCHED + MARGIN]
  return [
    ...(isNear ? ['near' as const] : []),
    ...(isFar ? ['far' as const] : []),
    ...(nearest > SKETCHED - COMES - MARGIN ? ['sketch' as const] : []),
    ...(isNear || (isFar && !isBush) ? ['mirrored' as const] : []),
  ]
}

const leafShare = (foot: number): number => Math.min(1, ALL_LEAVES / foot)
/** The largest share of its leaves that a tree in this version ever shows. `left`: share that the season has left on it. */
export const mostLeaves = (version: Version, near: number, left: number): number => {
  const share = { near: 1, far: leafShare(near - COMPLETE), sketch: leafShare(SKETCHED - COMPLETE), mirrored: MIRRORED }[version]
  return Math.min(1, share * (1 + GROWING) * Math.sqrt(left))
}
export const showsFarTwigs = (left: number): boolean => left < LEAFY.all

/** How much a piece of wood matters: what is always there, branches that are too thin for the sketch, twigs that stand for others, and those others. */
export const WOOD = { always: 0, thin: 1, twig: 2, others: 3 } as const
const TURN = Math.PI * 2
/**
 * How a corner tells the shader how much its wood matters: by whole turns of the phase in which it sways, which make no difference there.
 * Every material that shows trees has all sixteen places for numbers in use otherwise.
 */
export const phaseOf = (phase: number, matters: number): number => Math.min(6.28, ((phase % TURN) + TURN) % TURN) + matters * TURN

/** Shared by all pictures of a moment, also the mirror image and the shadows: they show what the eyes see. */
export const detailUniforms = {
  uSeenFrom: { value: new THREE.Vector3() },
  /** From the foot of a tree to the end of its shadow (x, z), for every metre of its height. */
  uShadowWay: { value: new THREE.Vector2() },
  /** Up to where trees have all their twigs, metres. */
  uNearTrees: { value: 17 },
}
/** `sunny`: 0..1. As the sun comes out, trees whose shadow falls close by get theirs one after the other. */
export const seeTrees = ({ x, y, z }: { readonly x: number; readonly y: number; readonly z: number }, sunny: number, near: number): void => {
  detailUniforms.uSeenFrom.value.set(x, y, z)
  detailUniforms.uShadowWay.value.set(SHADOW_STEP.x, SHADOW_STEP.z).multiplyScalar(sunny)
  detailUniforms.uNearTrees.value = near
}

export interface VersionUniforms { readonly uVersion: THREE.IUniform<number> }
export const versionUniforms = (version?: Version): VersionUniforms => ({ uVersion: { value: version === undefined ? NO_TREE : VERSIONS[version] } })

/**
 * - `awayFrom(foot, height)`: how far away a tree is, see `Away`.
 * - `cardSize(...)`: how large a card with leaves is, compared with how it was made. 0: it is not there. `turn`: its place among all of its tree, 0..1.
 * - `woodAt(...)`: how much there is of a piece of wood, 0..1, or more for a twig that stands for others. `leafing`: share of the leaves that hide it.
 */
export const GLSL_TREE_DETAIL = /* glsl */ `
uniform vec3 uSeenFrom; uniform vec2 uShadowWay; uniform float uNearTrees, uVersion;
vec2 awayFrom(vec3 foot, float height){
  vec2 way = uShadowWay * height, back = uSeenFrom.xz - foot.xz;
  return vec2(length(back), length(back - way * clamp(dot(back, way) / max(dot(way, way), 1e-4), 0.0, 1.0)));
}
float notTheLast(float away, float height){
  float last = min(${float(LAST)}, ${float(LOW.least)} + ${float(LOW.perMetre)} * height);
  return 1.0 - smoothstep(last - ${float(FADES)}, last, away);
}
float cardSize(vec2 away, float height, float turn, float season){
  float near = uNearTrees - ${float(COMPLETE)}, far = ${float(SKETCHED - COMPLETE)};
  bool isMine = uVersion < 0.5 ? away.x < near : uVersion < 1.5 ? away.x >= near && away.y < far : uVersion < 2.5 ? away.y >= far : away.y < far;
  if (!isMine) return 0.0;
  float share = min(uVersion > 2.5 ? ${float(MIRRORED)} : 1.0, ${float(ALL_LEAVES)} / max(away.x, 1.0));
  float there = max(share * season, 1e-4);
  return pow(share, -${float(GROWS)}) * clamp((there * ${float(1 + GROWING)} - turn) / (there * ${float(GROWING)}), 0.0, 1.0) * notTheLast(away.x, height);
}
float woodAt(vec2 away, float height, float phase, float leafing){
  float there = notTheLast(away.x, height), close = 1.0 - smoothstep(${float(SKETCHED - COMPLETE)}, ${float(SKETCHED)}, away.y);
  if (uVersion > 2.5) return there * close;
  float near = uNearTrees, matters = floor(phase / ${float(TURN)} + 1e-4);
  if (uVersion < 0.5) there *= 1.0 - smoothstep(near - ${float(COMPLETE)}, near, away.x);
  else if (uVersion < 1.5) there *= smoothstep(near - ${float(COMES)}, near - ${float(COMPLETE)}, away.x) * close;
  else there *= smoothstep(${float(SKETCHED - COMES)}, ${float(SKETCHED - COMPLETE)}, away.y);
  if (matters < 0.5) return there;
  // One after the other, or all branches of a tree would go at once: a pixel has only a few shades of them.
  float luck = fract(phase * 7.31) * 0.7, stays = 1.0 - smoothstep(${float(SKETCHED - COMES - BRANCHES_GO)}, ${float(SKETCHED - COMES)}, away.y);
  there *= smoothstep(luck, luck + 0.3, stays);
  if (matters < 1.5) return there;
  float few = smoothstep(near - ${float(COMPLETE + TWIGS_GO)}, near - ${float(COMPLETE)}, away.x);
  if (matters > 2.5) return there * smoothstep(luck, luck + 0.3, 1.0 - few);
  return there * mix(1.0, ${float(BOLD)} * (1.0 - smoothstep(${float(LEAFY.from)}, ${float(LEAFY.all)}, leafing)), few);
}
`
