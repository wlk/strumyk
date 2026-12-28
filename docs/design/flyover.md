# The flight over the forest

`world/tour.ts` lists what is shown, `game/flyover` makes the way of the camera and the show, `game/shell/flyover.ts` puts it on the page.

## Rules

- **The flight over the forest** shows it before the walk: from the lake up to the spring, so that every fall is seen from below.
  `world/tour.ts` lists the places worth a look, in the order of the flight: where the camera passes, how high, how fast, and where it looks.
  `game/flyover` makes the way from that list and from the layout, once, without the browser: `floor.ts` keeps it above the ground and all that lies there, `trunks.ts` between all that stands there, and `flight.ts` gives it its pace and turns the camera.
  The forest is the same on every load, and so is the flight.
- Only the camera flies.
  The player stays where the walk begins, and nothing is found for the map.
  The simulation makes the forest alive where the camera is instead of around the player (`game/systems/watching.ts`): things lie there, the water runs, animals show themselves to it.
  So the flight needs nothing of its own in water, physics or picture.
  It is only for somebody who walks alone and has not begun: others in a room count on this forest being alive around its player.
- Where the camera jumps, to the lake and back, the forest is made at once, but no time passes for it there by itself: seconds of water without the things that hold it back would empty the pond behind a dam of an earlier walk.
  The picture stays dark for a moment instead, while the steps go on as always (`game/flyover/show.ts`).
  The deer that waited for the walk to begin lose sight of the camera and leave; they are asked back in the same dark.

## Risks

| Risk | Answer |
| --- | --- |
| A camera that follows the stream is thrown about: the stream winds a few metres to each side every dozen metres | The way of the flight meets the stream only at its stops and is rounded between them. A search over all ways near it finds the one that keeps away from bark with the fewest turns, speed falls where the way bends, and a test limits the push on the camera, its turning and its tilt |
| The flight leads through a trunk, a log, a wall or the ground | The floor of the way is the highest of ground, banks, logs and boulders within 5 m along it, evened out; a test measures the room to every trunk, log, boulder and wall of the forest for the whole flight |
| A flight before the walk spoils what an earlier walk left: a dam lets its water go, things that float sink | The camera only moves the part of the forest that is alive, as walking there would. No time passes because it jumps: a test counts the steps of water and things |
| The camera flies over a forest where nothing lies and no water runs | The live part of the simulation follows the camera, with three portions of new forest per step instead of one; a test flies at full speed and checks water and things ahead |

## Tests

- `npx vitest run flyover flightShow onlooker`: the way keeps away from everything, the show in its order, and a forest that is alive where the camera is.
- `npx playwright test flyover`
