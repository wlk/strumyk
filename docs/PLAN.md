# Strumyk: design and plan

A first-person walk through a small forest stream, rebuilt from photos of two spots:
location 1 is a ravine with eroded banks and a pale sand bed, location 2 is a flat
floodplain with a meandering muddy stream. Invented places continue the walk in the same style in both
directions, from the source between rocks to a lake, 1.1 km in all. On the floodplain stand the ruins of a tower,
overgrown with ivy.

## The long stream

- `world/places.ts` is the list of places. Each is a set of numbers (slope, width, banks, trees, meadow, wet ground)
  that blend into the next one; terrain, plants, trees and water all read from it. Single things (mill, beaver dam,
  footbridge, jetty) are in `world/structures.ts`.
- Nothing exists for the whole length at once except the list of what lies where. Ground, colliders, pictures of
  terrain and plants are made in pieces around the player: `core/rolling.ts` follows the player and spends a limited
  time per picture. A jump to another place makes everything at once.
- The water solver has one grid for the whole stream, but only a window around the player moves. Water outside stands
  still and keeps its state, and loose things there sleep. Water at the upper end of the window is fed with
  the flow the stream has there.
- Positions are computed relative to the camera on the graphics card. With absolute ones, 32-bit numbers
  are too coarse 600 m away from the origin and fine patterns flicker.

## Rules

- `core`, `config`, `world`, `sim`, `physics` and `player` have no DOM or renderer code, so they run in Vitest.
  The one exception is `player/input.ts`, which listens to keyboard and mouse and is covered by the browser tests.
  Fingers are handled in `ui/touchControls.ts`.
- All randomness is seeded: the same forest grows on every load.
- Settings, layout and environment state are immutable. Solver, physics and instance buffers are the
  exception: they are updated in place, inside their own module only.
- `terrainHeight(x, z)` is the single source of truth for the original ground. `Ground` adds what the player dug
  out or heaped up, on the same 10 cm grid as the water. Water bed, colliders and the picture (as a texture that
  shifts the terrain) all follow `Ground.onChange`.
- The ruins are described once, in `world/ruins`: walls with openings give both the colliders and the single stones
  that are drawn. `world/site.ts` says where they stand and levels the ground for them.
- `daylightAt(p)` tells how much light of the sky gets into the tower. The shaders use the same formula and numbers
  (`render/daylightShader.ts`), so light, haze, snow, rain and the exposure of the eye agree with each other.
- Ivy, ferns and grass of the ruins belong to `world/ruins` too (`ivy.ts`, `growth.ts`): they know the walls, their broken
  edges and their doors, and stay out of the way of people and of the view from the top.
- The jackdaws on the tower are a function of the time since they were startled (`sim/jackdaws.ts`). The picture only reads it.
- Animals are background: they move, flee and are heard, but nothing in the forest changes because of them, and they have
  random numbers of their own. Who comes when is one table in `config/fauna.ts`. `sim/fauna` plans a whole visit at once
  (`plans.ts`, `walking.ts`, `flying.ts`, `climbing.ts`) as a list of legs, and `route.ts` moves the animal along them. A
  plan that finds no way out of sight of the player is given up, so nobody appears out of nothing.
- `sim/fauna/individual.ts` gives every animal its own build, coat, posture and pace. The picture only applies them.
- Bodies are described by rings and joints (`render/animals/shells.ts`) and built once while the game loads. Fur is the
  same body drawn in several layers; how many is part of the picture quality.
- Songs are lists of notes (`audio/birdsong.ts`), written so that they can be tested without a browser. `audio/concert.ts`
  decides who sings when.
- `Gear` owns hands, backpack and shovel. A thing is in exactly one place: the world, the hand or the backpack.
  Soil is never created or lost: bag plus heaps equals holes, except for what the stream washes away.
- `iceCover` says where water freezes, `IceSheet` how broken the ice is there. Everything that breaks ice goes through
  `Footwork.breakIce`. The shader draws the pieces from the same damage and the same limits (`LOOSE`).
- `BootMarks` records how deep a boot went into snow, earth and leaves. The ground shader shows each of them only where
  that material really is, so a mark on the edge of a snow patch is right on both sides. `Footwork` runs a `Gait` like
  the one that moves the visible boots, so every mark lies under a boot.
- `world/litter.ts` says how deep fallen leaves lie at every place. `sim/litter` keeps each leaf around the player: boots
  and things push it, it flies, comes to rest on the others or floats away. The boots are those of the picture, so leaves
  move once per picture, like the drifting ones on the water, and belong to the view. The rest of the simulation knows only
  how deep they lie (`looseDepth`), for the sound and for the kick.
- `sim/leafFall` brings new leaves down from the trees around the player. How many let go follows the season
  (`EnvironmentState.leafFall`), the leaves that a tree still has, gusts and rain. Every leaf swings, tumbles or circles
  (`manners.ts`), lands on what is really there, and boots throw it up like the others. Like those it belongs to the view, so
  in a room everybody sees leaves of their own.
- A splash is worked out by the simulation, drop by drop (`sim/spatter.ts`): where each one leaves the water, how it
  flies and where it comes down. The picture draws exactly these drops, so a wet mark appears where a drop was seen to
  land. The splash event carries them. Only the fine spray around them belongs to the picture alone.
- `WetMarks` keeps the water that landed on dry ground. All marks dry at one pace that follows the weather, so there
  is one reading of how much has dried and every mark knows the reading at which it is gone: nothing is updated mark
  by mark, and the map for the shaders (`render/wetMap.ts`) is only written when a drop lands.
- `Silt` is the mud that a splash churns up. It lives in the cells of the water, drifts with the flow, spreads, sinks,
  and costs nothing while the water is clear. Whatever makes a splash goes through `Simulation.splash`: drops, wet
  marks and silt come from there together.
- The player's body has no animation files. `Gait` places the feet, `grips.ts` the hands, and `Figure` bends the limbs
  between them; `PlayerBody` only draws the result. Hands follow the thing they hold as it is drawn, never the other way round.
- `eyesAt` is the only place that knows where the eyes are. Camera and aim both use it.
- The body is a closed surface made from distance shapes when the game loads, so all its measures live in `skeleton.ts`.
  Large folds are part of the shape. Creases, seams and grain are drawn in `bodyMaterial.ts`, and how much light reaches a
  gap is worked out once from the same shapes.
- The first pictures are drawn behind the loading text, because the graphics card builds its programs then.
- The body throws two shadows: the shadow map while the sun shines, and `skyShade.ts` for the light of the whole sky,
  which is all there is in fog and rain.
- A saved walk holds only what differs from the forest that grows anyway: dug ground and raised water as runs of whole numbers,
  things as one row each. Things come back asleep in the section where they lay, not in the one where the layout put them.
- Changing to another walk loads the page again. So there is one way into a walk, and nothing of the old one can stay behind.
- The map is painted from `terrainHeight` in tiles of 16 metres, a few per frame where the player comes along, so a longer
  stream costs nothing at the start. A new place on the map is one row in `world/landmarks.ts`; a test checks that
  something of its kind really is there. The map shows the original land, not what the player dug out or heaped up.

## Risks that shaped the design

| Risk | Answer |
| --- | --- |
| Water solver blows up at depth | Substeps from the deepest cell, smoothed fluxes, Froude cap |
| Drying cells create water | Outflow of each cell is limited to what it holds; mass balance is tested |
| Dam never fills or never overflows | Blockage per 5 cm layer, small leaks, gaps clog over time |
| Floating sticks block the flow that moves them | Only items that lie still hold back water |
| Collider differs from the mesh | Raycast test against `terrainHeight` |
| Player trapped in the ravine | Test climbs out from several spots |
| Item released inside a trunk | Release point is ray-tested first |
| Dams leak because the table of blocked cells is full | Capacity test on the full world |
| The only shovel floats away | It returns to its place |
| Pieces of the world appear late or make the picture stutter | Pieces are made beyond the visible range, 2.5 ms per picture at most; a test runs along the stream and checks the ground ahead |
| Player walks through logs or gets stuck at them | Thin ones are pushed, thick ones are stepped onto and still roll a little |
| Long stream costs too much time | Water beyond 48 m runs at a quarter of the pace; far trees are sketches. Price: while the flow changes, water crossing that border is not balanced exactly. Near the player the stream behaves the same, which is tested |
| Drag overshoots on light sticks | Impulse capped at matched velocity |
| Boot marks need a finer picture than any map of the whole walk | The shader computes the shape of the sole; a small repeating map only says which marks are near. The oldest of 2048 marks goes first |
| Thousands of loose leaves cost too much | Only within 5 to 8 m, in squares of 2 m with one draw call each; the graphics card reads the numbers of the simulation as they are. Further away the picture on the ground stands for them |
| One sees where the loose leaves end | The higher a leaf lies in its pile, the nearer to the player it shrinks away: deep piles get lower with the distance until only the ground is left. Kicked leaves go last, or on phones they would vanish where they land |
| Kicked leaves pile up to towers | A leaf counts for the height of the heap as soon as it touches down, and slips down where the heap is steep |
| Falling leaves are too far away to be noticed | Trees nearby lose more than those at the edge of the 26 m; the air is full of them already when the player arrives |
| Leaves that came down vanish, or fill the forest | They lie until their room is needed; the one that lies longest and furthest away goes first, and their colour turns into that of the others |
| A fallen leaf hangs in the air when boots sweep away what is below it | It looks for its bed about ten times a second, and falls again |
| Sticks get lost in deep leaves | Whatever lies there has pressed the leaves around it flat, over a wider strip where they are deeper |
| Wet marks are smaller than the cells of the ground, and hundreds dry at once | A map of 2 cm cells around the player holds for each cell the reading of `dried` at which it is dry. Drying is one number for the shaders; the oldest of 2048 marks goes first |
| Marks of a splash lie where no drop fell | The drops are simulated, not drawn at random: picture and marks use the same flights. Price: a hundred flights are followed in the step of the splash |
| Silt would have to be moved in every cell of a stream of 1.1 km | Only the cells between the first and last muddy one of each column are looked at, 15 times a second, and none while the water is clear |
| LOD change loses snow or shake | State is keyed by tree id, not by instance slot |
| Thin twigs shimmer in fog | Minimum pixel width in the vertex shader plus alpha to coverage |
| Double tone mapping | Scene renders to a half-float target, one final pass converts |
| Climbing onto a trunk jerks the view or ends inside a tree | A climb needs free room on top; the eye follows smoothly; a test crosses every trunk both ways |
| Things wedged under water thud all the time | Impact strength is the real change of speed, not the contact force |
| Sound starts late when the main thread is busy | Fades are part of the samples; bubbles are planned 0.3 s ahead |
| Looking down shows the inside of the chest | The eyes turn around the neck: ahead of the body and lower when the head nods; head and backpack are drawn into the shadow map only |
| Feet slide over the ground | A foot on the ground keeps its place; steps follow the way that is covered, and land when they are heard |
| An arm is torn off by a thing out of reach | Limbs stretch toward it and stop at their full length |
| The body mirrors as a headless figure | It is hidden while the reflections are drawn |
| Character controller does not climb steps of 20 cm | The player walks on a smooth slope along each flight, things lie on the real steps |
| Nobody finds the tower | It shows above the bank between the trees, a trodden trail leads to its door, a short notice |
| From the top one sees only mist and stones | The mist gets thinner for eyes high above the ground; the walls have gaps toward the stream and the pond, and tests look through both |
| Thousands of ivy leaves cost too much | One draw call with 4 triangles per leaf; from far away fewer and larger ones |
| The ruins change the forest that people know | The forest grows as before; only trees in the way are taken out afterwards |
| A finger is lost, for example behind a panel or a phone call, and the player walks on | Losing the window, opening a panel and changing the device all end in `TouchControls.release()` |
| Phones cannot filter 32-bit textures: shore and dug ground show the cells | `smoothTexel` does it in the shader where the graphics card does not |
| Phones take the graphics card away from pages in the background | The picture is built again, the simulation is not touched |
| Few but dense pixels on phones: *low* was a blur of 590 × 270 | Least number of pixels per quality, fewer again if that makes a slow phone faster |
| Upright phones show a narrow slit of the forest | The vertical angle of view grows until 50 degrees fit across, up to a limit |
| Animals walk through trunks, rocks or the tower | Ways are searched step by step in `Habitat`, tests follow whole visits |
| A new body makes the picture stutter | All bodies are built and the shader is compiled before the walk begins |
| Fur costs too much | Layers only within 11 m; from further away and in shadows only the skin is drawn |
| Every squirrel looks like the last one | Traits are drawn from a bell curve per kind; dark, pale, young and female animals have bodies of their own |
| A pond behind a dam takes four minutes to fill again after loading | Its height above the ordinary stream is saved, one number per column of the grid |
| Piles and dams slip a little with every load | After the first contacts things are laid back exactly as they were, asleep; dams count as clogged |
| The forest changes with a new version, and saved numbers mean other things | `forestMark` is saved with each walk; if it differs, the walk stays in the list and a new one begins |
| A broken save locks the player out for good | Everything is checked when it is read, and a walk that cannot go on is put aside |
| An old tab writes its walk over the one that went on in another tab | A page saves only if nobody else has saved or deleted the walk since it did; numbers of walks are never used again |
| Personal data in photos | Textures are new images without EXIF; `resources/` is ignored by git |

## Tests

- Unit: settings, environment, terrain, water solver, rasteriser, tree load, layout, ruins, ivy, jackdaws, daylight, music, sound samples, ice,
  broken ice, boot marks, splashes drop by drop, wet marks and how they dry, silt in the water, falling and fallen leaves, backpack, digging, landmarks, saved walks, map, posture of the body (feet, limbs, grips, eyes), shape of the body,
  animals and their ways, insects, bodies of animals, songs.
- Integration (headless Rapier): the way from the source to the lake, trunk bounce, floating, dams in the real stream, climbing out, dragging, shovel,
  crossing trunks, a rock that splashes into the real stream, walks that go on after a reload, pushing with the legs, blows, kicks, tracks on different ground, steps, kicks and things in fallen leaves, discoveries, walking up the tower and over the fallen tree.
- End to end (Playwright with real input): moving, picking up, throwing, dragging, shaking, backpack, digging, dams, breaking ice,
  tracks in snow, fallen leaves, ruins, map, animals, saved walks, settings, all looks, body in the picture, shadows of the body.
- On imitated phones (Chrome, Safari, Firefox): walking and looking with two thumbs, all buttons, panels, layout on every
  screen, loss of the graphics card, missing texture filtering, keyboard and fingers in turn.
