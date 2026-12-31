# The deer feeder and the hide

A feeder with hay and maize on the land above the left bank, and a hide with a bench from which one watches who comes to eat.
`world/feeder` builds both, `render/fodder.ts` draws the hay, and `sim/fauna/feeding.ts` decides who comes.

## Rules

### The place

- The feeder stands at x −14, z −36, between the dry gully and the hollow way, and the hide 17 m from it at x 1.1, z −28.9.
  Both are 30 to 35 m from the stream and half a minute on foot from where the walk begins.
- The place was looked for in the finished forest: level, nothing stands or lies there, free view from the bench to the tray, and room for deer on all sides.
  Nothing was moved for it.
  Whoever moves the feeder has to look again (`place.ts`): the tests say what is in the way.
- A faint trail leads up from the beginning of the walk to the open end of the hide, and on to the feeder (`trail.ts`).
  It is only worn ground: heights are as before, and nothing that asks where trees may stand knows of it.
  Small plants that stood on it are gone, and all others grow where they grew.
- From there the trail goes on to the footbridge ([trails](places.md#rules-for-trails)), so nobody has to go back the same way.
- On the map it is found from the bench already, not only at the tray.

### Feeder and hide

- Everything of wood is `FallenWood`, as at the other places that people made: picture, collider, seats, snow and the ways of animals agree by themselves.
  All numbers are metres in the axes of the feeder or of the hide, heights are above the ground in its middle (`builtOn`).
- The feeder is known by four posts, a tray and a gable roof.
  The lower edge of the roof is high enough for antlers, the tray low enough for fawns.
- The roof is drawn board by board, but two slabs stop what is thrown onto it.
- Hay and maize are only a picture, so nothing rests on them.
  The hay is a dark core with single stalks around it: fewer and wider ones where the quality is low.
  Snow lies on the roof and on what fell beside the tray, not on the hay below the roof.
- The hide has no way to sit of its own: its log is a seat like any other.
  Whoever sits down lets the legs point to the side on which they stood, so the wall is too close behind the log for anybody to stand there.
  From everywhere else one looks at the feeder.
- The screen of woven sticks is lower than the eyes of a sitter, and hides the rest of them.
- The poles above the bench keep the [view from above](lookout.md) in the head: whoever watches animals for minutes does nothing else either.

### Who comes to eat

- Within 30 m of the feeder those that eat hay and maize come one and a half times as often as elsewhere, and about every second of their visits goes to the tray (`FEEDS`).
  These are roe deer, wild boar, hare, squirrel, tits, jay, blackbird and bullfinches (`MEALS`).
- **Anywhere else nothing of this counts.**
  The factor is exactly 1 and not one random number more is used, so the same animals come at the same moments as if there were no feeder.
  Only its wood is in their way, like any other: a way that would lead through it takes another turn, and from then on others come.
  Ways are up to 48 m long, so that can also happen to somebody who is not near.
  The camera of the flight does not count as being near.
- Whether a visit goes to the tray is made up once, and kept until somebody has come or has looked for a way twelve times (`Guests`).
- A visit is planned as a whole like every other ([animals](animals.md)): out of sight to the tray, half a minute of eating, and off again on another track (`atTray.ts`).
  They notice people, flee and forget who sits still as everywhere.
- Deer and grown boar stand at the tray, one on each side, the one that is seen from the hide first (`stalls.ts`).
  Fawns stand there too, but hares and young boar cannot look over the rim: they eat what fell to the ground around it.
- They stand aslant and leave by walking on in a bend, because nobody can walk backwards ([gait](animals.md)).
  A place only counts if one can also turn away from it.
- Those that eat from the tray lower the head only as far as the hay, whatever their size (`downToTray` in `render/animals/poses.ts`).
- Birds come from twigs down to the rim and go back, each to a place of its own; a squirrel comes down one tree and goes up another (`crumbs.ts`).

### Together, and saved

- Feeder and hide are the same for everybody and never change, so nothing of them is sent or saved.
  Animals are everybody's own, as everywhere.
- `forestMark` leaves out the wood of the feeder: walks from before go on.
- `besideFeeder` moves whoever would stand inside of either to right beside it: a walk that ended there before it was built, and a friend who arrives next to somebody on the bench.

## Risks

| Risk | Answer |
| --- | --- |
| Plants all along the stream grow elsewhere, because those on the trail are left out and take no random numbers any more | They take them before they are left out (`scatter`) |
| New wood in the forest ends all saved walks | It stands where there was room, has random numbers of its own, and does not count for the mark of the forest, which `tests/uprooted.test.ts` pins |
| A log beside the start, far away from the feeder, slips off its trunk and slides through the first picture | It leans there by chance, and every new solid thing changes the order in which the engine solves contacts. With the wood of the feeder first in the list the log holds, in Chrome, Firefox and WebKit (`createLayout`); `settling` looks at the logs around the start |
| Somebody whose walk ended where the tray stands now is stuck for good: nobody gets out of solid wood by walking. The same happens to a friend who arrives inside the wall of the hide | `besideFeeder`. Tests let old walks go on at 50 places in and around both, and let a friend arrive in the wall and in the tray |
| Somebody sits down the wrong way round and looks at the wall | Nobody can stand behind the bench. A test sits down from everywhere around the hide and looks where the eyes point |
| Whoever walks along the bench slides against the log, because the ground slopes, and gets stuck there at the next rise | They walk on an unseen board a few centimetres above the ground, which slopes as the ground does but has no rises |
| People walk up onto the hay, or sit down in it | The rim is higher than a step, and no pole that can be reached from above is as thick as a seat |
| Animals stand in the posts or in each other | Tall ones get their places first, one on each side, and trunks of others are compared from rump to chest; tests follow whole visits |
| A hare walks through the screen of the hide, right before somebody who sits there: ways are looked for in steps of 80 cm, which lead over a wall of sticks | No animal goes into the hide or below the tray: both are closed as a whole (`distanceToFeeder`) |
| Fawns come alone, because there was no room for their mother | Nobody comes without a grown one |
| A squirrel comes down the tree that somebody leans against | Its trees are as far from people as on its usual way |
| The forest is overrun by animals near the feeder | Only one and a half times as many visits, and only of those that eat there; a test counts them through hours |
| Nearly every visit ends at the tray, because who finds no way through the view asks again every moment | The decision is kept for a while instead of being made anew with every try |
| A squirrel never comes to somebody on the bench, because no tree to be seen from there suits its usual way | After twelve tries it thinks again. So from the bench all squirrels come to the tray |
| Who sits in the hide sees nothing of the small ones: they sit behind the tray | Their places lie mostly on the side of the hide |
| Looking for a way to the tray holds up the picture | A test counts the places that a plan looks at: fewer than 3000, and a thousand take a tenth of a millisecond |
| The hay looks like a loaf of bread, or like a bird's nest | A core alone does the one and stalks alone the other, so there are both |

## Tests

- `npx vitest run feeder feeding togetherFeeder`: the place, the bench and the view from it, who comes and how often, whole visits, old walks and friends.
- `npx vitest run animalBodies landmarks uprooted`: heads at the height of the tray, the sign on the map, the mark of the forest.
- `npx playwright test feeder`
