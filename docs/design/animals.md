# Animals and birds

`sim/fauna` moves them, `render/animals` draws them, `audio/birdsong.ts` lets them be heard.
Frogs are no visitors but live here: `sim/frogs` and `render/frogs`.

## Rules

- Animals are background: they move, flee and are heard, but nothing in the forest changes because of them, and they have random numbers of their own.
  Who comes when is one table in `config/fauna.ts`.
  `sim/fauna` plans a whole visit at once (`plans.ts`, `visit.ts`, `walking.ts`, `flying.ts`, `climbing.ts`) as a list of legs, and `route.ts` moves the animal along them.
  A plan that finds no way out of sight of the player is given up, so nobody appears out of nothing.
- **They come for something** (`sim/fauna/errands.ts`).
  A visit is a row of errands: to a trunk, a log or a rock to smell it, to even ground to feed, dig or wash, to the edge of the water to drink.
  What a kind does, how often and for how long is one table, `ERRANDS`; a new habit is a new row, and a new kind of rest needs its pose.
  They come at a trot, slow down and look around before they step into the open, go from one errand to the next with as little turning as possible, and leave by their own way.
- **A herd is a file and then a circle** (`company.ts`, `visit.ts`).
  They come one behind the other as far apart as they are long, spread out to places of their own, each with a few steps of room, and leave one after the other.
  Whoever has another one in front of its nose waits for it (`giveWay.ts`), and of two that meet the first one goes on. Nobody waits in the air or on a trunk.
  Where one runs, those within 14 m run too, a moment later.
- **Nobody bumps into a trunk and turns there** (`walking.ts`).
  A way is looked for step by step, looks a few metres ahead, and is pulled tight like a rubber band afterwards, so it passes trunks in wide bends.
  Speeds in a bend follow from how tight it is (`BENDS` in `route.ts`): who runs slows down for a corner.
- The one exception is the beginning: when the mist opens, deer stand in view already (`sim/fauna/opening.ts`), at the start, where a saved walk goes on, and beside the others in a room, once the place and the season there are known.
  What they do is a fixed list of legs: feed, look up at the player, feed, walk on.
  They look up from feeding when the player moves, and they let the player come nearer than other deer do, up to 12 m, however shy they are: otherwise the first steps forward would end the scene.
  The place is searched, not written down, because a saved walk can go on anywhere.
- Animals are wild (`sim/fauna/alarm.ts`): a deer notices somebody who walks up to it 25 m away, a hare 15 m, a blackbird 7 m.
  Who runs is noticed from further away, who sneaks late, and who stands still hardly at all, so patience is what brings animals close.
  Who passes by or walks away frightens them less than who comes straight up to them.
  The camera of the flight frightens nobody: nobody stands there.
- The camera of the flight is past every place after a few seconds, and hardly ever would somebody come by just then.
  So it meets animals that are there already (`sim/fauna/alongTheWay.ts`): a group every five to eight seconds, 80 to 92 m ahead of it.
  They know its whole way and where it will look (`Watcher.passes`), and stand beside the middle of its picture, also on the side of a hill.
  Twenty places are tried for a group, one every twentieth of a second: at first only one that is in the picture from five points of the way, and in the end one that is there from two.
  They feed and look up, and every third group of deer, foxes or hares crosses its way in front of it.
  Where the camera turns round they stand behind it, while it looks the other way.
  Nobody turns up or vanishes in view, and somebody on foot meets nobody that way.
- Deer, boar, fox and hare freeze and look at the player for up to a second before they run, unless they are surprised close by.
  Then they run away as far as the forest allows (`escape.ts`), and again if somebody goes after them.
  A hare throws hooks, deer and foxes stop when they are safe and look back.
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
- **No foot drags the body along.**
  A foot that would stand in a hole or on a ledge looks for better ground beside it (`foothold.ts`), hips and shoulders give only so much for a foot (`GIVES` in `gait.ts`), and what is still out of reach is not reached.
  The ground below a body is felt at five places, and one that is far off the others is not believed (`footing.ts`).
  When pictures are so far apart that a foot could land and leave between two of them, feet are put where the gait has them at that moment instead of being followed.
- **A head has a weight** (`posture.ts`).
  What somebody does at rest changes from one picture to the next, the body follows as on a soft spring: down to the grass in most of a second, up in less than half of that when somebody is heard.
  Small quick movements such as nibbling, sniffing or heaving soil are added on top and fade in and out by themselves.
- Paws that dig are feet that are lifted ahead and pulled back (`scrape` in `stride.ts`), so digging works on every slope that somebody can stand on.
  Every stroke of a paw and push of a snout, and every step in the leaves, is a `stir` event (`sim/fauna/stirring.ts`): soil or snow flies, leaves rustle softly, water makes a ring.
  Nobody tells the others of it, everybody has animals of their own.
- On a slope legs stand upright, not square to the ground (`render/animals/footing.ts`).
  Along its back a body goes with the hill, sideways it stays nearly upright: legs on the upper side bend, feet lie flat, and neck and head keep the eyes level.
  How much of a slope legs can make up for depends on how far they fold, so a hedgehog tips further than a deer.
  Who sits or rolls up lies on a slope as on a meadow.
  Feet stand on the ground as it is drawn (`render/frogs/drawnGround.ts`), because half a hand of difference shows below a hoof.
- Uphill and downhill they are slower (`LOST_ON_SLOPES` in `sim/fauna/route.ts`), and where it is steeper than they like (`easy` in `walking.ts`) they go slantwise.
  Who flees minds a slope less and loses hardly any speed, but goes around trunks and rocks in bends that its legs can run.
- **They are as fast as real ones.** The numbers are in [How fast animals are](#how-fast-animals-are); a test compares the table in the code with what is known.
- Visits are rare by the table in `config/fauna.ts`: all kinds together about one every two minutes.
- **Whoever sits still is forgotten.**
  `Sitting.stillness` (`game/systems/sitting.ts`) goes from 0 to 1 while somebody sits, and animals get it with the place of the player (`Watcher.stillness`).
  With it they plan to pass closer, take flight later, come twice as often, and choose among several places one that nothing hides (`sim/fauna/trust.ts`): about one visit every minute instead of every two.
  A hedgehog walks up to the boots, and no bird flies through a face.
  For everybody who does not sit all of these factors are exactly 1, and the same animals come at the same moments as ever.
- **Near the deer feeder some come more often, and every second of them to eat** ([feeder](feeder.md)).
  `Wildlife.summon` asks `Guests` before the usual plan, and everywhere else gets no answer from it.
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

### Birds in the air

- Birds in the air are only seen from afar: nothing depends on them, nothing of them is saved or sent, and everybody in a room sees birds of their own.
  `config/skyBirds.ts` says who flies in which season and weather, and in which manner: over the crowns, between the trunks, along the stream, or in circles.
- `sim/birds` plans a whole way at once (`passages.ts`, `circling.ts`, `hunting.ts`) from out of sight to out of sight, across the view of whoever looks.
  Where a bird is follows from the time alone (`flight.ts`), so the picture asks for any moment between two steps.
- Somebody on foot sees a flock about once a minute, a camera on its flight one every few seconds.
- Those that hunt over water fly the same round again and again (`hunting.ts`): up and down it, with a half turn at every end.
  It is put together half turn by half turn, each of them tried until it touches nothing, and one try is enough for one step.
- `render/birds` draws them: shapes and colours are data in `figures.ts`, one mesh per kind, and the wings beat in the shader.

## How fast animals are

Metres per second. *Slow* is on the way from one mouthful to the next, *quick* on the way through the forest, *in flight* away from somebody on foot, which is far below what the animal can do.
Values with an *e* are estimates from films and from the length of the legs, because nobody seems to have measured them.

| | Slow: known, game | Quick: known, game | In flight: known, game | At most |
| --- | --- | --- | --- | --- |
| Roe deer | walk 1–1.4 e, **0.95** | trot 2.5–3.5 e, **2.7** | 6–9 e, **7.5** | 16.7 [1] |
| Wild boar | 0.28 with all stops, **0.75** | trot 1.7–2.8 [2], **2.2** | 5–7 e, **5.8** | 11.1 [2] |
| Fox | walk 0.8–1.2 e, **0.9** | trot 1.7–3.6 [3], **2** | 6–8 e, **6** | 13.3 [3] |
| Hare | 0.5–1 e, **0.6** | rabbit 1.5–3 e, hare 3–5 e, **1.9** | rabbit 6–8 e, hare 8–10 e, **7** | rabbit 15.6 [1], hare 20 [1, 4] |
| Squirrel | below 0.7 [5], **0.8** | 1.5–3 e, **2.2** | 2–6 [5], **4** | 5.6 [1] |
| Hedgehog | 0.03–0.07 with all stops, 0.13 on its way [6], **0.12** | **0.35** | 1 [6], **0.6** | 2 [6] |
| Blackbird on foot | **0.9** | 1–1.5 e, **1.3** | **1.6** | |
| Mallard on the water | 0.2–0.4 e, **0.3** | 0.5 [7], **0.5** | **0.6** | 0.7 [7] |

Birds in the air (`config/skyBirds.ts`) have the speeds that radar measured [8]: swallow 10, rook 12, fieldfare 12.7, white-tailed eagle 13.6, crane 14, starling 14, raven 14.3, stork 16, wood pigeon 16.3, goose 17, mallard 18.5, heron 11.8.
Under the crowns, along the stream and in circles they are slower, by `PACES`. Those that hunt over open water are as fast as under the open sky.

What they do is known as well: roe deer spend about 70 % of their time in the open feeding and 20 % with the head up [9], boars root for about three quarters of their time of feeding in autumn and winter [2], squirrels smell for what they buried, dig holes of 3 cm and sit up to eat [10], foxes stand motionless before they jump and dig [11], and deer that flee stop and look back [12].

Read at: [1] Garland 1983, *The relation between maximal running speed and body mass in terrestrial mammals* ([pdf](https://biologyfiles.ucr.edu/people/faculty/Garland/Garl1983_JZL.pdf)).
[2] [Wild boar](https://www.wildlifeonline.me.uk/animals/species/wild-boar), [3] [activity of the red fox](https://www.wildlifeonline.me.uk/animals/article/red-fox-activity), [5] [how squirrels move](https://www.wildlifeonline.me.uk/animals/article/squirrel-behaviour-locomotion), [6] [activity of hedgehogs](https://www.wildlifeonline.me.uk/animals/article/european-hedgehog-activity), [9] [roe deer](https://www.wildlifeonline.me.uk/animals/species/roe-deer), [10] [what squirrels bury](https://www.wildlifeonline.me.uk/animals/article/squirrel-food-feeding-larders) and [11] [how foxes hunt](https://www.wildlifeonline.me.uk/animals/article/red-fox-diet-hunting-strategies-behaviour), all on Wildlife Online.
[4] *Scared as a hare*, on hares that are disturbed ([pdf](https://pure.au.dk/ws/files/229257859/wlb.00840.pdf)). [7] Prange and Schmidt-Nielsen 1970 on [swimming ducks](https://cob.silverchair.com/jeb/article-pdf/53/3/763/3179623/jexbio_53_3_763.pdf). [8] Alerstam and others 2007, [table of flight speeds](https://doi.org/10.1371/journal.pbio.0050197.sd001). [12] De Boer and others 2004 on [flight distance of deer](https://bioone.org/journals/wildlife-biology/volume-10/issue-1/wlb.2004.007/Flight-distance-in-roe-deer-Capreolus-capreolus-and-fallow-deer/10.2981/wlb.2004.007.full).

## Risks

| Risk | Answer |
| --- | --- |
| One foot over a ledge, a hole or the bank of the stream pulls the whole body down after it, legs turn over, and an animal at rest stays like that for as long as it rests | No foot gets more of the body than `GIVES`, feet look for better ground beside a hole, and a place that is far off the others is not believed. Tests put six kinds on holes, steps and banks and measure legs, backs and soles |
| On a slow computer a foot lands and leaves between two pictures, is left behind and pulls the body with it | Feet are then put where the gait has them (`keepTime`). The tests of the gaits also run with twelve pictures a second |
| Whoever has walked through the forest once has seen everything animals do: they only walk through | Errands. A test demands that they are busy at what is there, with the nose at it, and not in it |
| A herd walks through itself | Places of their own, a file with room, waiting for whoever is in front. A test measures how near they get to each other over whole visits |
| A bird is told to wait or to look up while it is in the air, and hangs there for seconds | Only who has feet on the ground can stop (`canStop`). A test frightens whole flocks and looks at every bird that flies |
| A group beside the flight stands on a slope where nothing is even enough for another stop, and half of it is missing | They stop on ground as steep as that on which they stand, and who still finds nothing walks off in the end |
| Digging and washing need new joints for everybody | Both are bends of the joints that are there; where the nose is at the ground is measured by a test, because errands place animals by it |
| Rustling animals sound like a storm, or like steps of another player | They are softer than a step, are heard up to 26 m, and only the heavier kinds make any sound |
| The deer at the beginning stands behind a trunk or down in the bed of the stream, and nobody notices it | All places around the middle of the view are compared: free sight, near, dry, not far below the eyes, also along the way it takes. The narrow view of an upright phone counts |
| Animals walk through trunks, rocks or the tower | Ways are searched step by step in `Habitat`, tests follow whole visits |
| Animals slide over the ground like toys on wheels, and their legs swing like sticks | Feet are planted in the world and legs are bent to reach them; a test measures every sole of every kind in every gait |
| On a slope one side of a body sinks into the ground and the other hangs in the air | The body stays upright and every leg gets a foot on the ground of its own. Tests measure every sole of six kinds on five kinds of ground |
| Uphill the back nods at every step, because the feet behind and below get out of reach | Feet are put down a little further uphill, steps are shorter, the body is carried lower, and it comes down before a foot is out of reach, not when it is |
| Looking for gentle ways makes them go in a zigzag, or cut the corner of a cliff | A change of direction counts as well as the steepness, and a wall is looked for in the middle of a step too |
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
| The camera leaves the stream for the mountain, and half of those that wait for it beside the water are never in its picture | They are placed by its real way and look. A test counts for how long each of them is seen there |
| Hardly any animal is seen during the flight: a visit is planned for somebody who walks, and the camera is gone before it begins | Those beside its way are there before it comes. A test flies the real way and demands somebody within 48 m, in sight, for more than half of the time in every season |
| Animals stand on the walls of the canyon | For them a wall is in the way like a trunk (`habitat.ts`) |
| Birds over the crowns are never noticed: too small, too far, hidden by twigs or mist | Only large birds and great flocks fly there; small ones keep to the stream or fly between the trunks, and in mist nearly all do |
| Birds fly through trunks | `threading.ts` compares all lanes beside the planned way and takes the calmest one; only trunks near the onlooker count, from further away nobody can tell. A flock makes itself as narrow as its way is, and nobody in it drifts further aside than that (`Way.beside`) |
| Looking for ways takes time in every step: whole rounds at random nearly always touched something, and large birds over the lake kept the game busy for seconds | Half turns are found at once, birds that are missing are looked for one after the other, and who finds no way gives up for some seconds. A test counts how often somebody looks |
| A bird flies into the face of the player or the camera | It gives way a little, across its way of flight |

## Tests

- `npx vitest run fauna wildlife giveWay alongTheWay quietSitter flight opening individual animalBodies animalGait animalRenderer animalSpeeds animalWays errand roughGround steepGround stirring insects birdsong concert frog skyLife birdTrack`
- `npx playwright test animals frogs birds`
