# The flight over the forest

`world/tour.ts` lists what is shown, `game/flyover` makes the way of the camera and the show, `game/shell/flyover.ts` puts it on the page.

## Rules

- **The flight over the forest** shows it before the walk: from the lake up to the spring, so that every fall is seen from below, and back again.
  It has no end: `way.ts` joins both ways and the turns to one round, `pace.ts` gives it its speed, `gaze.ts` turns the camera. It goes on until somebody ends it.
  `world/tour.ts` lists the places worth a look, in the order of the flight: where the camera passes, how high, how fast, and where it looks.
  `game/flyover` makes the way from that list and from the layout, once, without the browser: `floor.ts` keeps it above the ground and all that lies there, `trunks.ts` between all that stands there, and `flight.ts` gives it its pace and turns the camera.
  The forest is the same on every load, and so is the flight.
- The camera glides. Its way, its height, its pace and where it looks are each the calmest row that stays within its bounds (`glide.ts`): the free room between trunks (`corridor`), the least height above what lies there, the speed that bends allow.
  So it gives way to a trunk long before it is there, and nothing is patched afterwards.
  It keeps one pace, near enough: 3.5 to 7 m/s, and nobody should notice when it changes.
- It rises and sinks on its way, by a metre and a half or more within every 45 seconds, and never faster than 1.6 m/s.
  What lies flat is shown from 4 to 6 m above the banks: the lake, the islands, the meadow, the ponds of the beaver, the fen.
  What stands or falls is shown from 2 to 3.5 m: boulders, roots, hollow trees, the shelter. Only what is taller or lies across the stream is seen from higher up: the giant, the bent bough and the trunk that is a bridge from 4.4 to 5.6 m.
  Each height was chosen by counting how much of the place is seen from there, not by eye.
- The mountain and the ruins are looked at for long (`turning` in `world/tour.ts`), and the camera passes them as slowly as other places for all that time.
  It leaves the stream for the mountain: up over its foot, about 18 m aside and 9 m above the banks, where nothing is left between the two.
  Such a sight takes the look from every smaller one near it. Those that would be missed then are shown on the other way (`only`).
- Nothing may stand between the stream and what is large: a glade at the foot of the mountain (`isInGlade`, [land](land.md)), and free lines to the front of the tower (`VIEWS`, [ruins](ruins.md)).
- A year passes on each of the two ways (`year.ts`): spring at the lake, summer, autumn, late autumn, winter, and spring again at the spring.
  Every season stands still for a while and then turns slowly into the next. The weather is always clear.
- The year is only looked at. `Environment.guide` puts it in the place of the settings, from moment to moment, and `FlownForest` takes it away again in the dark after the flight.
  It never goes through `Game.change`: the settings of the player are neither changed nor saved.
  Their own weather goes on below it (`Environment.own`), also when it changes by itself, and so does the rain that has gathered on the ground. Whatever is saved or told to others takes that one, whatever is seen or felt takes `now`.
  Water that flows in and warmth stay as the player has them, so nothing happens to a dam of an earlier walk.
  Music, birds, frogs and animals know no season in between: they change once, in the middle of the turn.
- Only the camera flies.
  The player stays where the walk begins, and nothing is found for the map.
  The simulation makes the forest alive where the camera is instead of around the player (`game/systems/watching.ts`): things lie there, the water runs, animals show themselves to it.
  So the flight needs nothing of its own in water, physics or picture.
  Only animals and birds know that it is a camera: it comes by so quickly that they have to be there before it (see [animals](animals.md)).
  And the picture does: shadows have to reach further, and it keeps something of the last pictures, or all leaves and twigs would flicker (see [picture](picture-and-sound.md)).
  It is only for somebody who walks alone and has not begun: others in a room count on this forest being alive around its player.
- Where the camera jumps, to the lake and back, the forest is made at once, but no time passes for it there by itself: seconds of water without the things that hold it back would empty the pond behind a dam of an earlier walk.
  The picture stays dark for a moment instead, while the steps go on as always (`game/flyover/show.ts`).
  The deer that waited for the walk to begin lose sight of the camera and leave; they are asked back in the same dark.

## Risks

| Risk | Answer |
| --- | --- |
| A camera that follows the stream is thrown about: the stream winds a few metres to each side every dozen metres | The way of the flight meets the stream only at its stops. A search over all ways near it finds on which side to pass every trunk with the fewest turns, and `gliding` makes the calmest way of it. Tests limit the push on the camera, its turning and its tilt, and count how often it swings back |
| Steps aside for each trunk, rounded one by one, make a camera that wavers and changes its pace all the time | One solution for the whole way instead, with bounds for all trunks at once. The camera changed its pace 218 times in a flight before, and about 30 times now |
| Of the mountain a sixth is seen, and that for no moment in the middle of the picture: it stands 40 m beside the stream, behind trees and behind its own foot | The camera climbs toward it, and the forest stands back at its foot. A test looks along lines through trunks, branches and leaves at 20 places of its slope: 40 of 100 for more than five seconds on the way up, when the leaves have fallen, and 25 of 100 for more than three on the way down, when they hang on the trees |
| Between two places on both sides of the way the camera looks at something in the middle between them, which is right in front of it, and then flies round | It mixes directions and not places |
| A place that is large turns the head of the camera so far that it whirls back to its way | It lets go of it slowly, over 9 to 40 m, as each place says (`turning` in `world/tour.ts`). A test limits its turning to 0.3 rad/s on both ways and to 0.5 rad/s where it turns round |
| The curve through the planned places jerks at each of them | `bent` is a B-spline: it passes close by them, and its bend has no jumps |
| The flight leads through a trunk, a log, a wall or the ground | The floor of the way is the highest of ground, banks, logs and boulders within 5 m along it, evened out; a test measures the room to every trunk, log, boulder and wall of the forest for the whole flight |
| A flight before the walk spoils what an earlier walk left: a dam lets its water go, things that float sink | The camera only moves the part of the forest that is alive, as walking there would. No time passes because it jumps: a test counts the steps of water and things |
| Snow never lies on trees in clear weather, or stays on them in spring | While the year is guided the trees settle as fast as before a walk (`isGuided`) |
| A shower that comes by itself during the flight brings its music and its animals along | `Game.apply` tells the flight of it at once (`remind`), and `FlownForest` says again which season it shows |
| The first leaves of spring are brown, because their colour is still on its way from winter | They get their colour in the first fifth of the change, while there are next to none |
| The sky does not follow, because it is painted anew only while season or weather change | `soon` is the forest a second later: as long as it differs from now, the sky is painted often |
| The forest is made more slowly than the camera flies, and water and shadows change in view | It flies a tenth slower than at first, up to 7 m/s, and everything it needs lies further ahead than for somebody on foot |
| Leaves, twigs and the ground flicker below a camera that flies past them | Every picture is mixed with the last ones, in which each place is looked up where it was then (`render/steadier.ts`). Measured from picture to picture, the ground changes a third to a fifth as much as before |
| Trees and the forest floor change their shape and colour a few metres ahead of the camera, like a circle that flies along | Trees lose their leaves one by one with the distance ([trees](trees.md)), and the ground takes on the colour of the leaves that are not drawn there ([leaves](leaves-and-tracks.md)) |
| The camera flies over a forest where nothing lies and no water runs | The live part of the simulation follows the camera, with three portions of new forest per step instead of one; a test flies at full speed and checks water and things ahead |

## Tests

- `npx vitest run flyover flightShow flightYear glide onlooker`: the way keeps away from everything and glides, the show in its order, the year, and a forest that is alive where the camera is.
- `npx playwright test flyover`: the show on the page, and that a picture made of the last ones looks like one that is made alone.
