import { AnimalsPart } from './animalsPart'
import { BendingPart } from './bendingPart'
import { BirdsPart } from './birdsPart'
import { BladeSoilPart } from './bladeSoilPart'
import { BouldersPart } from './bouldersPart'
import { CliffsPart } from './cliffsPart'
import { ClodsPart } from './clodsPart'
import { DriftPart } from './driftPart'
import { EffectsPart } from './effectsPart'
import { FeederPart } from './feederPart'
import { FrogsPart } from './frogsPart'
import { GroundCoverPart } from './groundCoverPart'
import { InsectsPart } from './insectsPart'
import { LeafFallPart } from './leafFallPart'
import { LensPart } from './lensPart'
import { LitterPart } from './litterPart'
import { MarksPart } from './marksPart'
import { MudPart } from './mudPart'
import { MushroomsPart } from './mushroomsPart'
import { OthersPart } from './othersPart'
import { PlayerPart } from './playerPart'
import { PortraitsPart } from './portraitsPart'
import { PrecipitationPart } from './precipitationPart'
import { RuinsPart } from './ruinsPart'
import { SelfPart } from './selfPart'
import type { ViewPartType } from './studio'
import { TerrainPart } from './terrainPart'
import { ThingsPart } from './thingsPart'
import { TracksPart } from './tracksPart'
import { TreesPart } from './treesPart'
import { WaterPart } from './waterPart'
import { WoodPart } from './woodPart'

/**
 * Everything in the picture, in the order in which it is brought up to date. A new part is a file in this folder and one line
 * here: after the parts that it reads. Of the surroundings, what stands higher up is made first while the player walks.
 */
export const PARTS: readonly ViewPartType[] = [
  // The forest.
  TerrainPart,
  CliffsPart,
  ClodsPart,
  BouldersPart,
  WoodPart,
  TreesPart,
  GroundCoverPart,
  BendingPart,
  MushroomsPart,
  RuinsPart,
  FeederPart,
  MudPart,
  // Things, and the hands that hold them.
  ThingsPart,
  PortraitsPart,
  PlayerPart,
  SelfPart,
  OthersPart,
  BladeSoilPart,
  // Leaves, after the boots that go through them.
  LitterPart,
  LeafFallPart,
  // Animals.
  AnimalsPart,
  BirdsPart,
  TracksPart,
  FrogsPart,
  InsectsPart,
  // Water, and what falls and flies.
  WaterPart,
  MarksPart,
  DriftPart,
  EffectsPart,
  PrecipitationPart,
  // Before the eyes.
  LensPart,
]
