# Building with wood and mud

Players stand up sticks, lean branches on trees and on each other, and throw mud from the shovel on them: shelters on the banks, dams in the stream.

## Rules

- Nothing snaps together, and there are no parts to choose from.
  What somebody builds is made of the sticks and branches that lie in the forest anyway, and of the soil from the bag.
- Mud is a set of lumps (`world/daub.ts`), and one load of the shovel is one of them.
  A lump never changes: when it grows or shrinks, another one takes its place.
  Its middle in whole millimetres is its name for all players, and changes are differences in volume that add up in any order.
- Everything else follows `Daub.onChange`: colliders (`physics/mudBodies.ts`), the water (`StreamWater.followMud`), the roof (`world/mudRoof.ts`) and the picture (`render/mud`).
- Wood that stands or leans is fast (`PhysicsWorld.setFast`): it does not move at all, costs nothing, and the water treats it like something that is stuck.
  It becomes fast when somebody stands it up, or when mud is thrown on it while it lies still.
- `propOf` (`player/propping.ts`) decides how wood is stood up: a stick stands in the soil by itself, a branch needs something to lean on.
  It turns the wood until it meets something, also around its own length and a little to the sides, because nobody aims exactly at a thin trunk.
  `player/raising.ts` moves it there with the hands on it.
- `unsupported` (`physics/support.ts`) says what falls.
  Ground, trunks, walls and things at rest hold by themselves.
  A lump holds on to what it touches, but only a few of them can hang on each other: upward is cheap, sideways and down cost more.
  Wood needs two points with its middle between them, one below its middle, or a foot deep in the soil.
  A loose thing holds wood that leans on it, but never mud: what mud holds on to it makes fast, and whatever else touches it only lies on it.
- `Holds` (`physics/holds.ts`) remembers what touches what, and where the loose things lay that wood leans on.
- `Building` asks this only where something has changed: wood was taken, mud came off, the ground beside it was dug up, or what it leaned on has moved.
  It never asks merely because a walk was loaded, so nothing falls down between two visits.
- Mud without hold crumbles and becomes soil on the ground below, all of it.
  Wood without hold becomes an ordinary loose thing again.
- A blow, a kick or a hard hit knocks mud off, and brings down wood that has none.
- Mud in the stream: what wood or stones hold stays, except in water faster than 1 m/s.
  What nothing holds goes soft and is gone after one or two minutes (`sim/mudWash.ts`).
  It is not lost: it drifts, makes the water muddy, and settles where that slows down ([ground](ground.md)).
- Mud above keeps rain and snow away (`Building.keepsDry`): no drops are drawn below it, hoods come down, and things there get no snow.
  Boots stay as dirty as they are, and so do prints of mud, and the rain sounds duller, without drops on the hood.
  A hole below a roof gets only the rain of that part of its hollow that lies in the open ([water](water.md)).
  Branches alone keep nothing away.
- Mud is mud wherever it is: lumps squelch below boots and stick to them.
  What crumbles above the stream falls in and clouds it, and so does what is thrown on or scraped off just above the water (`systems/churning.ts`).
- A log or a stone that mud holds is a bench ([body](body.md)): people step over the mud at its foot and sit down beside what sticks on top.
  Nobody sits down while the hands still stand wood up.

## Risks

| Risk | Answer |
| --- | --- |
| Leaning wood trembles and slides, and a shelter falls apart by itself | It is fixed, and only rules decide when it falls |
| Looking for a hold takes 150 ms when there is none | One quick question first whether there is anything at all in that direction: 8 ms |
| Loads look like balls that were glued on | They are flat (`FLAT`), sink into what they land on, and are drawn as one body with dents (`render/mud/mudShape.ts`) |
| Making that body stops the picture for a tenth of a second | It is made in cubes of 80 cm, only those around a changed lump, each lump only adds to the points around it, and no more than 3 ms are spent for one picture |
| Cracks between the cubes | Lumps are added up, which does not depend on their order, and each cube also sees the edge of the next one |
| A load falls through the gaps between sticks | It is thrown as a ball of 14 cm and not as a point |
| Two players let the same mud crumble, and there is twice the soil | Only the keeper of the place decides (`Companions.keeps`), and what they see now they judge at the next look, when the others have told the rest |
| Somebody far away lets fall what others built, because the wood below the mud does not exist for them | Only who is close to it decides (`Building.decides`) |
| Wood that mud holds is loose for those who come later, or a stone that only lies on the mud is fast for them | Whoever throws the mud has that wood from then on (`takeTouched`), so late players are told about it. Mud that was there before them makes nothing fast (`DaubBy`) |
| A stone lies on mud, and the mud hangs on that stone: both stay in the air | Loose things do not hold mud |
| Somebody fills the forest of the others with mud | At most 4000 lumps, and a price for each in `shared/hearing.ts` |
| To find out what a big wall holds on to stops the game | `Holds` (`physics/holds.ts`) looks up a few contacts in each step, remembers them, and forgets only those beside a change |
| Players wall themselves in | Every lump can be scraped off again, and wood can be pulled out |
| A dam washes away in clear water for all but one player, because only one computer looks after it | What that one tells about ground and lumps is enough: soil that was taken from a heap, and mud from a lump in the water, clouds the stream of the others as well (`Sediment.heard`), at 40 places for each message at most |

## Known limits

- The ground under a roof still looks wet in the rain and white in the snow.
- Mud ends above the ground if nobody heaps soil at its foot: loads that land lower than 10 cm go to the ground.
- Soil that is on its way with the water is not saved.
- Two players who scrape the same lump within the same tenth of a second both get its soil.

## Tests

- `npx vitest run daub touching support propping standingUp building shovelOnWood mudInWater mudShape mudRoof togetherBuilding`
- `npx vitest run mudAndRain brownWater sittingDown`: mud together with rain, boots, brown water and seats.
- `npx playwright test building`
