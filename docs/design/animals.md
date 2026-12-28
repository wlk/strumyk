# Animals and birds

`sim/fauna` moves them, `render/animals` draws them, `audio/birdsong.ts` lets them be heard.
Frogs are no visitors but live here: `sim/frogs` and `render/frogs`.

## Rules

- Animals are background: they move, flee and are heard, but nothing in the forest changes because of them, and they have random numbers of their own.
  Who comes when is one table in `config/fauna.ts`.
  `sim/fauna` plans a whole visit at once (`plans.ts`, `walking.ts`, `flying.ts`, `climbing.ts`) as a list of legs, and `route.ts` moves the animal along them.
  A plan that finds no way out of sight of the player is given up, so nobody appears out of nothing.
- The one exception is the beginning: when the mist opens, deer stand in view already (`sim/fauna/opening.ts`), at the start, where a saved walk goes on, and beside the others in a room, once the place and the season there are known.
  What they do is a fixed list of legs: feed, look up at the player, feed, walk on.
  They look up from feeding when the player moves, and they let the player come nearer than other deer do, up to 12 m, however shy they are: otherwise the first steps forward would end the scene.
  The place is searched, not written down, because a saved walk can go on anywhere.
- Animals are wild (`sim/fauna/alarm.ts`): a deer notices somebody who walks up to it 25 m away, a hare 15 m, a blackbird 7 m.
  Who runs is noticed from further away, who sneaks late, and who stands still hardly at all, so patience is what brings animals close.
  Who passes by or walks away frightens them less than who comes straight up to them.
  The camera of the flight frightens nobody: nobody stands there.
- Deer, boar, fox and hare freeze and look at the player for up to a second before they run, unless they are surprised close by.
  Then they run away as far as the forest allows, and again if somebody goes after them.
  Who finds no way out goes on watching and looks for one again a second later; it never forgets how far it had come on its way.
  Birds and squirrels are gone at once, and the hedgehog curls up.
- `sim/fauna/individual.ts` gives every animal its own build, coat, posture and pace.
  The picture only applies them.
- Bodies are described by rings and joints (`render/animals/shells.ts`) and built once while the game loads.
  Fur is the same body drawn in several layers; how many is part of the picture quality.
- Four-legged animals are carried by their feet, not by a played cycle (`render/animals/stride.ts`, `gait.ts`, `limb.ts`).
  The stride keeps every foot where it stands on the ground while the body moves on, and lifts it when its turn comes: one after the other in a walk, two across the body in a trot, hind feet then front feet in a leap.
  How long a stride is follows from speed and leg length by one law for all of them (Alexander 1984), with one number per kind.
  Then hips and shoulders are held above the feet, and every leg is bent until its foot is there.
  It reads only how far the body moved since the last picture (`trail.ts`), so it belongs to the picture and nothing of it is simulated, saved or sent.
  Visits are rare by the table in `config/fauna.ts`: all kinds together about one every two minutes.
- **Whoever sits still is forgotten.**
  `Sitting.stillness` (`game/systems/sitting.ts`) goes from 0 to 1 while somebody sits, and animals get it with the place of the player (`Watcher.stillness`).
  With it they plan to pass closer, take flight later, come twice as often, and choose among several places one that nothing hides (`sim/fauna/trust.ts`): about one visit every minute instead of every two.
  A hedgehog walks up to the boots, and no bird flies through a face.
  For everybody who does not sit all of these factors are exactly 1, and the same animals come at the same moments as ever.
- Songs are lists of notes (`audio/birdsong.ts`), written so that they can be tested without a browser.
  `audio/concert.ts` decides who sings when.

### Frogs

- `config/frogs.ts` says who is there: moor frogs in spring, with some of the males blue, green water frogs in summer, now and then a brown one in a wet autumn, nobody in late autumn and winter.
  Rain brings more of them.
- They belong to this player alone, like all animals, with three sequences of random numbers of their own: nothing of them is saved or sent, and a frog that leaps into the water is an event of its own (`plop`), because a `splash` would be told to the others.
- They sit at the edge of water that stands still and is deep enough to hide in, a few steps around the player (`shore.ts`).
  That is the pond, the beaver pond and the lake today; every other water that `WaterSim` knows will do, also a hollow full of rain.
  The slow brook is no home for them, they are only heard there: it is 5 cm deep and runs with 0.2 m/s, so nobody could hide in it.
- `habits.ts` is what one frog does: it sits, leaps, swims down, hides in the mud, comes up, looks out of the water, swims to the bank and climbs out.
  `pondlife.ts` keeps as many of them around the player as the season has.
- Nobody appears in view: a frog is already there when its place comes into view, or it hides in the water and comes up after a while.
- How near somebody may come depends on how they move (`alarm.ts`): five metres when they run, one when they stand, less when they crouch.
  Whatever splashes into the water scares them as well.
  Somebody who has been sitting still for a while is minded half as much, as by all animals (`fauna/trust.ts`).
  How long others in the room have been sitting nobody tells, so frogs trust them as soon as they sit.
- Most of the chorus is only heard (`chorus.ts`): singers sit at fixed places of the still waters and of the slow brook, sing in bouts, and fall silent when somebody walks near them.
  They begin again one by one, each after a patience of its own.
- Spawn lies in the same shallows for everybody: every three metres of the stream have a sequence of their own (`spawn.ts`), and the water decides whether there is a place for it.
- In the picture a frog sits on the ground as it is drawn, not as it is reckoned (`drawnGround.ts`), and on flat leaves: loose ones are as large as a frog and would cover it.
- Its body has stiff limbs on joints of their own, placed one behind the other (`frogFigure.ts`): a soft skin cannot follow legs that fold together completely.
  Poses are lists of directions (`frogPoses.ts`), and the body goes softly from one to the next.

## Risks

| Risk | Answer |
| --- | --- |
| The deer at the beginning stands behind a trunk or down in the bed of the stream, and nobody notices it | All places around the middle of the view are compared: free sight, near, dry, not far below the eyes, also along the way it takes. The narrow view of an upright phone counts |
| Animals walk through trunks, rocks or the tower | Ways are searched step by step in `Habitat`, tests follow whole visits |
| Animals slide over the ground like toys on wheels, and their legs swing like sticks | Feet are planted in the world and legs are bent to reach them; a test measures every sole of every kind in every gait |
| A new gait starts in the middle of a step, and legs jump | Ways of going are mixed over a moment, a foot in the air finishes its step, and who stops puts its feet in order one at a time |
| Animals everywhere make the forest a zoo | One visit every two minutes or so for all kinds together; a test adds the table up for every season |
| Whoever sits down is overrun by animals, or has a deer on the lap | Visits are only twice as many and keep about half of the usual distance; a test counts them and measures how near they come to the head |
| Whoever sits waits for animals that pass behind a trunk | The middle of their way is a place that can be seen from the seat; a test compares the seconds in which they are really seen |
| A new body makes the picture stutter | All bodies are built and the shader is compiled before the walk begins |
| Fur costs too much | Layers only within 11 m; from further away and in shadows only the skin is drawn |
| Every squirrel looks like the last one | Traits are drawn from a bell curve per kind; dark, pale, young and female animals have bodies of their own |
| Frogs in the brook look out of place, and spawn would be washed away | Only water below 6 cm/s counts for frogs, and for spawn only such that is slow all around, because behind every stone in the brook there is a quiet spot |
| The chorus gets on the nerves of somebody who stays at the pond | It is soft, sings in bouts with rests between them, and stops when somebody walks about |
| Nobody ever sees a frog, because all are gone before one is near enough | They stay for somebody who comes slowly or crouches, come up again after less than a minute, and are large ones of their kind |
| The colour of the water hides the spawn just below its surface | It is drawn after the water and has a sheen of its own |
| The seams of a body as small as a frog burst open | The slope at a seam is measured over a quarter of its width at most, not over a whole millimetre (`shells.ts`) |
| Spawn drifts in the current, because it was looked for while the water of that stretch had only begun to flow | Every stretch is looked through again for the first ten seconds; with the same numbers, only other water can bring other places |
| Frogs of the last season stay on, or everybody who moves a slider in the settings calls new ones | `isTimeOf` also asks for the blue of the males, and the wait for the next frog begins anew only when the season has another number for it |
| Looking for places at the water costs time in every step | One place is tried eight times a second, only while frogs are missing, and nothing at all happens in a season without them |

## Tests

- `npx vitest run fauna wildlife quietSitter flight opening individual animalBodies animalGait insects birdsong concert frog`
- `npx playwright test animals frogs`
