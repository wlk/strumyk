# Animals and birds

`sim/fauna` moves them, `render/animals` draws them, `audio/birdsong.ts` lets them be heard.

## Rules

- Animals are background: they move, flee and are heard, but nothing in the forest changes because of them, and they have random numbers of their own.
  Who comes when is one table in `config/fauna.ts`.
  `sim/fauna` plans a whole visit at once (`plans.ts`, `walking.ts`, `flying.ts`, `climbing.ts`) as a list of legs, and `route.ts` moves the animal along them.
  A plan that finds no way out of sight of the player is given up, so nobody appears out of nothing.
- The one exception is the beginning: when the mist opens, deer stand in view already (`sim/fauna/opening.ts`), at the start, where a saved walk goes on, and beside the others in a room, once the place and the season there are known.
  What they do is a fixed list of legs: feed, look up at the player, feed, walk on.
  They look up from feeding when the player moves, and they let the player come nearer than other deer do, however shy they are: otherwise the first steps forward would end the scene.
  The place is searched, not written down, because a saved walk can go on anywhere.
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

## Tests

- `npx vitest run fauna wildlife quietSitter individual animalBodies animalGait insects birdsong concert`
- `npx playwright test animals`
