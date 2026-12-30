import { Adrift } from './adrift'
import { Animals } from './animals'
import { Approach } from './approach'
import { Bending } from './bending'
import { Birdlife } from './birdlife'
import { Blows } from './blows'
import { Boots } from './boots'
import { Brushing } from './brushing'
import { Building } from './building'
import { Churning } from './churning'
import { Clock } from './clock'
import { Collisions } from './collisions'
import { Company } from './company'
import { Digging } from './digging'
import { Discoveries } from './discoveries'
import { Environment } from './environment'
import { Erosion } from './erosion'
import { Flock } from './flock'
import { Footsteps } from './footsteps'
import { Frogs } from './frogs'
import { Gaze } from './gaze'
import { Handiwork } from './handiwork'
import { Logbook } from './logbook'
import { LostThings } from './lostThings'
import { Paddling } from './paddling'
import { Puddles } from './puddles'
import { Pushing } from './pushing'
import { Rainwater } from './rainwater'
import { Settling } from './settling'
import { ShovelPlace } from './shovelPlace'
import { Sightseeing } from './sightseeing'
import { Sitting } from './sitting'
import { Skies } from './skies'
import { SnowOnThings } from './snowOnThings'
import { SpareStones } from './spareStones'
import type { SystemType } from './stage'
import { Stream } from './stream'
import { Treading } from './treading'
import { Walking } from './walking'
import { Woods } from './woods'

/**
 * Everything that happens in one step, in this order. A new part of the game is a file in this folder and one line here. Put
 * the line where the part belongs in the order: what it reads should have been brought up to date before.
 */
export const SYSTEMS: readonly SystemType[] = [
  Clock,
  Skies,
  Environment,
  Company,
  // The player: first what a held key is for, then the body, then the eyes, then what hands and feet do.
  Pushing,
  Walking,
  Gaze,
  Handiwork,
  SpareStones,
  Footsteps,
  Treading,
  Paddling,
  Boots,
  Sitting,
  Logbook,
  // The stream, and everything that can move.
  Adrift,
  Stream,
  Rainwater,
  Collisions,
  Settling,
  Building,
  // What weather, water and time do to the forest.
  Woods,
  Brushing,
  Bending,
  SnowOnThings,
  Puddles,
  Erosion,
  // What the player comes across.
  Sightseeing,
  Flock,
  Discoveries,
  Animals,
  Birdlife,
  Frogs,
  // Out of sight.
  ShovelPlace,
  LostThings,
  Approach,
  // These do nothing in a step. They wait for something to happen.
  Blows,
  Churning,
  Digging,
]
