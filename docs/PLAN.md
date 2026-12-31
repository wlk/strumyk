# Strumyk: design and plan

A first-person walk through a small forest stream, rebuilt from photos of two spots: location 1 is a ravine with eroded banks and a pale sand bed, location 2 is a flat floodplain with a meandering muddy stream.
Locations 3 to 11 are single places beside the stream ([places](design/places.md)).
Invented places continue the walk in the same style in both directions, from the source between rocks to a lake, 1.1 km in all.
On the floodplain stand the ruins of a tower, overgrown with ivy.
On both sides the forest goes on beside the valley, with a mountain on the right bank ([land](design/land.md)).
On the left bank stand a feeder for deer and a hide to watch it from ([feeder](design/feeder.md)).

## Topics

Every topic has a file of its own, with its rules, the risks that shaped them, and how to test it.
Read it before you change something there: most odd-looking code answers one of these risks.

| Topic | What is in it |
| --- | --- |
| [structure](design/structure.md) | systems, parts of the picture, events, commands: where new code goes |
| [stream](design/stream.md) | the list of places, making the world in pieces, the ground |
| [places](design/places.md) | locations 3 to 11, built after photos, and what grows where |
| [canyon](design/canyon.md) | cliffs with the stream at their foot, and their edge |
| [land](design/land.md) | hills, gullies and the mountain beside the valley |
| [ground](design/ground.md) | earth, leaves, moss, bark and stone from the photos, what digging brings to light, deep mud |
| [water](design/water.md) | solver, dams, splashes, silt, puddles, wet marks |
| [weather](design/weather.md) | how it changes by itself, and what follows from it |
| [trees](design/trees.md) | how trees and bushes grow, fallen wood, twigs and leaves |
| [things](design/things.md) | loose things, physics, coming to rest |
| [building](design/building.md) | wood that stands and leans, mud on it, shelters, what falls when |
| [leaves-and-tracks](design/leaves-and-tracks.md) | fallen leaves, boot marks, mud on boots, tracks of animals, ice |
| [ruins](design/ruins.md) | the tower, its light and its ivy |
| [animals](design/animals.md) | deer, birds, insects, frogs and their songs |
| [feeder](design/feeder.md) | the deer feeder, the hide to watch it from, and who comes to eat |
| [mushrooms](design/mushrooms.md) | where they grow and what they look like |
| [body](design/body.md) | feet, hands, head and the way they move, sitting |
| [joints](design/joints.md) | how far and how fast a body bends, and people who do anything at random |
| [picture-and-sound](design/picture-and-sound.md) | what concerns the whole picture and all sound |
| [lens](design/lens.md) | drops, mud, snow and bits of twigs that stick to the picture |
| [loading](design/loading.md) | the start of the page and the first pictures |
| [start-screen](design/start-screen.md) | alone or together, and when nothing is asked |
| [flyover](design/flyover.md) | the flight over the forest before the walk |
| [lookout](design/lookout.md) | the view from above for whoever sits and does nothing |
| [phones](design/phones.md) | touch, small screens, weak graphics cards |
| [controllers](design/controllers.md) | Xbox and Steam Controllers |
| [saved-walks](design/saved-walks.md) | what is saved and how a walk goes on |
| [cheats](design/cheats.md) | the line for commands, and the heap of stones |
| [rooms](design/rooms.md) | walking together: who decides what, what is sent |
| [names](design/names.md) | names of players and what follows from them |
| [map](design/map.md) | the round map |

## Rules for everything

- `core`, `config`, `world`, `sim`, `physics` and `player` have no DOM or renderer code, so they run in Vitest.
  The one exception is `player/input.ts`, which listens to keyboard and mouse and is covered by the browser tests.
  Fingers are handled in `ui/touchControls.ts`.
- All randomness is seeded: the same forest grows on every load.
- Settings, layout and environment state are immutable.
  Solver, physics and instance buffers are the exception: they are updated in place, inside their own module only.
- A press on the picture beside an open panel closes it, and the walk goes on (`ui/pressBeside.ts`).
  It must also have begun there while the panel was open: a thumb that was still walking does not count.

## Risks for everything

| Risk | Answer |
| --- | --- |
| Personal data in photos | Textures are new images without EXIF; `resources/` is ignored by git |
| Browsers give the captured mouse back a moment after the game has asked for it. Whoever opens the settings and goes on at once is walking again by then, and it looks as if they had pressed Escape: the settings open once more | `PointerLock` remembers that it was the game that gave the mouse back, and captures it again. `tests/pointerLock.test.ts` has a browser that takes its time |

## How to write here

Often several people change these files at once, and whoever comes second has to join both versions.
So that this is seldom work:

- A rule or a risk goes into the file of its topic, next to those that it has to do with, and not simply to the end.
- Every sentence has a line of its own, however long it is.
  Paragraphs that are wrapped change as a whole with every word.
- A new topic is a new file and one line in the table above.
