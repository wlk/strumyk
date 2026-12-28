# Animals and birds

`sim/fauna` moves them, `render/animals` draws them, `audio/birdsong.ts` lets them be heard.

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
- Deer, boar, fox and hare freeze and look at the player for up to a second before they run, unless they are surprised close by.
  Then they run away as far as the forest allows, and again if somebody goes after them.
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
| A new body makes the picture stutter | All bodies are built and the shader is compiled before the walk begins |
| Fur costs too much | Layers only within 11 m; from further away and in shadows only the skin is drawn |
| Every squirrel looks like the last one | Traits are drawn from a bell curve per kind; dark, pale, young and female animals have bodies of their own |

## Tests

- `npx vitest run fauna wildlife flight opening individual animalBodies animalGait insects birdsong concert`
- `npx playwright test animals`
