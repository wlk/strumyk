# Strumyk: design and plan

A first-person walk through a small forest stream, rebuilt from photos of two spots:
location 1 is a ravine with eroded banks and a pale sand bed, location 2 is a flat
floodplain with a meandering muddy stream. Locations 3 to 11 are single places beside the stream (see *Places from
photos*). Invented places continue the walk in the same style in both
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

## Places from photos

- `world/spots/` holds the places of locations 3 to 11. Each has a frame of its own (`places.ts`): one axis leads away
  from the stream, the other runs along it, so a place is described in the metres that were estimated from its photos.
- They are built from the parts the forest already has: `FallenWood` for everything of wood or torn earth, trees with a
  species of their own, and shapes of the ground. So picture, collider and water agree without further work.
- Models made from the photos by photogrammetry were tried and are not used: too few photos, thin branches and mist gave
  smeared ground with holes. They served as plans to measure from.
- `shapeGround` changes the natural ground before anything is dug, so `terrainHeight` stays the only source of heights.
- The side brook has a spring of its own in the water solver, and what lies in it holds it back like anything else. It
  brings `SPRING.share` of the flow, and the stream above its mouth has so much less: below it nothing changes.
- The rest of the forest stays as it was. Loose things are strewn over the ground as it was before
  (`unshapedHeight`). Trees and boulders in the way are left out, things are moved aside and keep their numbers
  (`world/aside.ts`).
- Heights are asked for many thousand times per step, so `createWay` looks up only the near parts of a path or a brook.

## Rules

- `core`, `config`, `world`, `sim`, `physics` and `player` have no DOM or renderer code, so they run in Vitest.
  The one exception is `player/input.ts`, which listens to keyboard and mouse and is covered by the browser tests.
  Fingers are handled in `ui/touchControls.ts`.
- **Controllers.** `ui/controllers.ts` asks the browser for them, once per picture. Every kind becomes the same `PadState`
  (`player/standardPad.ts`, `player/steamController.ts`), all of them together act as one, and `player/padControls.ts`
  decides what a button does. It ends in the same actions as keys and touch.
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
- **The flight over the forest** shows it before the walk: from the lake up to the spring, so that every fall is seen from
  below. `world/tour.ts` lists the places worth a look, in the order of the flight: where the camera passes, how high, how
  fast, and where it looks. `game/flyover` makes the way from that list and from the layout, once, without the browser:
  `floor.ts` keeps it above the ground and all that lies there, `trunks.ts` between all that stands there, and
  `flight.ts` gives it its pace and turns the camera. The forest is the same on every load, and so is the flight.
- Only the camera flies. The player stays where the walk begins, and nothing is found for the map. The simulation makes
  the forest alive where the camera is instead of around the player (`Simulation.watch`): things lie there, the water
  runs, animals show themselves to it. So the flight needs nothing of its own in water, physics or picture. It is only
  for somebody who walks alone and has not begun: others in a room count on this forest being alive around its player.
- Where the camera jumps, to the lake and back, the forest is made at once, but no time passes for it there by itself:
  seconds of water without the things that hold it back would empty the pond behind a dam of an earlier walk. The
  picture stays dark for a moment instead, while the steps go on as always (`game/flyover/show.ts`). The deer that
  waited for the walk to begin lose sight of the camera and leave; they are asked back in the same dark.
- Nobody falls from the tower. That is a rule of the body and not a wall (`player/brink.ts`): in the tower it does not go
  where nothing carries a foot within a metre below the last foothold, so it follows the floors, stairs and walls as they
  are built, and things still fly over every edge. The fallen tree is left out: there one balances.
- Animals are background: they move, flee and are heard, but nothing in the forest changes because of them, and they have
  random numbers of their own. Who comes when is one table in `config/fauna.ts`. `sim/fauna` plans a whole visit at once
  (`plans.ts`, `walking.ts`, `flying.ts`, `climbing.ts`) as a list of legs, and `route.ts` moves the animal along them. A
  plan that finds no way out of sight of the player is given up, so nobody appears out of nothing.
- The one exception is the beginning: when the mist opens, deer stand in view already (`sim/fauna/opening.ts`), at the
  start, where a saved walk goes on, and beside the others in a room, once the place and the season there are known.
  What they do is a fixed list of legs: feed, look up at the player, feed, walk on. They look up from feeding when the
  player moves, and they let the player come nearer than other deer do, however shy they are: otherwise the first steps
  forward would end the scene. The place is searched, not written down, because a saved walk can go on anywhere.
- `sim/fauna/individual.ts` gives every animal its own build, coat, posture and pace. The picture only applies them.
- Bodies are described by rings and joints (`render/animals/shells.ts`) and built once while the game loads. Fur is the
  same body drawn in several layers; how many is part of the picture quality.
- Four-legged animals are carried by their feet, not by a played cycle (`render/animals/stride.ts`, `gait.ts`, `limb.ts`).
  The stride keeps every foot where it stands on the ground while the body moves on, and lifts it when its turn comes: one
  after the other in a walk, two across the body in a trot, hind feet then front feet in a leap. How long a stride is
  follows from speed and leg length by one law for all of them (Alexander 1984), with one number per kind. Then hips and
  shoulders are held above the feet, and every leg is bent until its foot is there. It reads only how far the body moved
  since the last picture (`trail.ts`), so it belongs to the picture and nothing of it is simulated, saved or sent. Visits are rare by
  the table in `config/fauna.ts`: all kinds together about one every two minutes.
- Mushrooms are scenery: they hold no water back, nobody picks them, and nothing about them is saved or sent. `world/mushrooms`
  lists every place where one can come up, with a rank. The season only says how many of each kind are up
  (`EnvironmentState.mushrooms`, table in `config/mushrooms.ts`), so they grow and shrink while the season changes, and everybody
  in a room sees the same ones. They are no part of the layout: changing them ends no saved walk. The places from photos keep
  the bracket fungi that `world/spots/brackets.ts` gives them, and no mushrooms are added there.
- Each mushroom has a shape of its own, worked out from its seed (`render/mushrooms/models.ts`, measures of real ones). The hoofs of
  the tinder fungus follow the photos of a fallen beech.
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
  (`manners.ts`), lands on what is really there, and the boots of all players throw it up like the others. Like those it
  belongs to the view, so in a room everybody sees leaves of their own.
- A splash is worked out by the simulation, drop by drop (`sim/spatter.ts`): where each one leaves the water, how it
  flies and where it comes down. The picture draws exactly these drops, so a wet mark appears where a drop was seen to
  land. The splash event carries them. Only the fine spray around them belongs to the picture alone.
- `WetMarks` keeps the water that landed on dry ground. All marks dry at one pace that follows the weather, so there
  is one reading of how much has dried and every mark knows the reading at which it is gone: nothing is updated mark
  by mark, and the map for the shaders (`render/wetMap.ts`) is only written when a drop lands.
- `Silt` is the mud that a splash churns up. It lives in the cells of the water, drifts with the flow, spreads, sinks,
  and costs nothing while the water is clear. Whatever makes a splash goes through `Simulation.splash`: drops, wet
  marks and silt come from there together.
- The player's body has no animation files, see [The body](#the-body). `PlayerBody` only draws what `Figure` works out.
- `eyesAt` is the only place that knows where the eyes are. Camera and aim both use it, and both go down with a body that bends.
- The body is a closed surface made from distance shapes when the game loads, so all its measures live in `skeleton.ts`.
  Large folds are part of the shape. Creases, seams and grain are drawn in `bodyMaterial.ts`, and how much light reaches a
  gap is worked out once from the same shapes.
- The first pictures are drawn behind the loading screen, because the graphics card builds its programs then.
- The loading screen is not drawn by the game. Growing the forest blocks the page for up to three seconds at a time, so
  nothing that needs JavaScript can move then. The seasons are ready pictures from one place, and the browser gets their
  whole year at once as animations of opacity and size, which it plays without the page (`ui/loading.ts`).
- `opening.ts` is the small start of the page: it shows the loading screen, and only then asks for the game with its
  physics engine, several megabytes. It must not import anything that brings in three.js, Rapier or `game/`.
- **The start screen** asks how to begin once the forest stands, over the forest itself: pictures are drawn and time
  passes, but the walk has not begun (`Game.started`), so no key walks and nothing of the walk is shown. It knows a list
  of choices and nothing of what they do (`ui/startChoices.ts`, `Game.beginnings`). One click has to be enough: a
  choice that needs more, like the address of a room, opens what is there for it already. Nothing is asked where the
  answer is known: a room in the address, `?walk=`, one choice alone, or a walk that was chosen in the settings a
  moment ago (`game/chosenWalk.ts`: the page loads again for it).
- Walking together can be chosen after the forest is built because it opens a room around that forest. Entering the
  room of somebody else cannot: their forest replaces the own one, so it stays with the address of the page (`knockAt`).
- The body throws two shadows: the shadow map while the sun shines, and `skyShade.ts` for the light of the whole sky,
  which is all there is in fog and rain.
- A saved walk holds only what differs from the forest that grows anyway: dug ground and raised water as runs of whole numbers,
  things as one row each. Things come back asleep in the section where they lay, not in the one where the layout put them.
- Changing to another walk loads the page again. So there is one way into a walk, and nothing of the old one can stay behind.
- **Walking together.** Every player still runs the whole simulation; a room only passes on what each of them did
  (`game/shared`). The forest is seeded and never sent. The relay (`server/`, rules in `net/relay.ts`) knows nothing about
  the game: it gives everybody a number from 0 to 3 and passes frames on, those sent to all in one order for everybody.
- What two players could do at once to one thing is an ordered message, and the first one wins: taking, stowing and
  letting go are written into a book that all keep alike (`shared/ledger.ts`). The second one's hands are emptied again.
- Every loose thing has at most one player who says where it is: the one who moved it last. The others follow, and take
  over when they see it move and nobody tells them (`shared/things.ts`). Whoever leads a thing also tells its knocks and
  splashes; for everybody else these are switched off for that thing (`PhysicsWorld.led`), so nothing is heard twice.
- Water is not sent at all. Everybody computes it from the same bed, the same things in it and the same inflow, and it
  comes out alike within a few centimetres. Ground is sent as differences per cell, which add up in any order, so soil
  stays conserved. Where several stand at one dam, only the one with the lowest number lets the stream wash soil away.
  A player tells only their own changes: what another did to a cell in the same moment is taken out of what they tell
  (`Ground.applyEdits`). The limits of digging hold for each shovel, not for the sum of two at one spot.
- Whoever leaves, leaves everything in the forest: what they held falls from where they held it, what was in the backpack
  lies where they stood, and their soil is heaped there by the player with the lowest number who stays.
- Season, weather, wind and flow belong to the room; picture quality, sound and look speed stay personal, and the
  weather of a room is never saved as the player's own.
- A room keeps nothing of the forest, only its password, and forgets itself after 30 days without anybody. Whoever comes
  later is told the differences by the player who is there longest: things touched, ground, season, the shovel.
  The question travels in the same order as everything else. What the newcomer hears before it comes back is in the
  answer already; what comes after it, also that somebody left, is done on top of the answer in the same order.
- What a player did and the room has not passed on yet is kept (`SharedWorld.pending`). If the room is lost, it counts.
- Losing the room never stops the walk: the forest stays as it is and the others are gone from it.
- A splash is told with how the thing went into the water, not with its drops. Everybody who hears of it throws the
  drops up again (`Simulation.hear`), so banks get wet and water muddy for all, alike but not drop for drop. Such a
  message costs more than others (`WORK.splash`), and of each player only a few a second get their drops (`SPRAY`):
  one takes about a millisecond, and 500 at once from one player held everything up for two seconds. The others only
  move the water and are heard. Only water that flew is counted.
- **The others have the same body.** A player tells what the body does and not what it looks like: feet, eyes, steps, a kick,
  and what each hand is on and how it lies there (`WalkerPose`). The same `Figure` makes a body of that for everybody who sees
  it, so their hands really are on the stone that they carry.
- **Only others have a head.** The camera sits in the head of the own body: a face there would be seen from inside. So the
  own `PlayerBody` ends at the collar and throws the shadow of a whole one, and everybody else is seen with a face.
- **Free arms are held in two ways** (`Manner` in `armPose.ts`). The arms of others hang, swing far, and are bent by runners.
  From the eyes nobody would ever see arms like that, so the own ones are carried with the elbows bent. They are never held up
  in the picture, though: that looks like a sleepwalker. Whoever stands and looks ahead sees no hands, a walker sees them touch
  the lower edge where the arms swing ahead, a runner sees the fists, and whoever looks down sees both beside the body.
- **Nobody stops the picture by coming in.** The shapes and the shader of a head take more than a tenth of a second. They are made
  when the player enters a room, with a body for nobody that is drawn as a single point (`CompanionsView.rehearse`).
- **They are seen a tenth of a second in the past**, so that there is always a later pose to move toward. All that they do waits
  just as long (`SharedWorld.whenSeen`), or a stone would fly off before the hand opens. Only who has which thing is written
  down at once, because all have to agree on that. Usually they tell of themselves 15 times a second; a hand that opens, a foot
  that leaves the ground and whatever goes fast in their hands is told in the step in which it happens.
- Fallen leaves are not sent: they belong to the view, and everybody has their own. The boots of the others go through them as
  they are drawn (`sim/litter/othersInLeaves.ts`), so they fly alike but not leaf for leaf, and only within reach. A pose says
  whether a kick goes along the ground. Steps and kicks are told without the depth of the leaves, and everybody who hears of
  one looks how deep they lie there (`Simulation.hear`).
- Deeds are told before events. A rock breaks the ice and then the water comes out: heard the other way round, the
  splash finds the ice whole and throws up nothing.
- Short sounds have a limit of their own (`SOUNDS` in `audio/ambience.ts`), whoever caused them. What one player may
  send was enough for thousands of sounds in one step, and 7500 pieces of breaking ice stood for four seconds.
- **Saved walks and rooms.** Others can only tell how their forest differs from an untouched one. So who is in a room is
  asked before the forest is built (`knockAt`). With others there it begins untouched, and no saved walk is laid under it.
  Alone in the room, the saved walk goes on and is the forest of the room. What an earlier walk moved is in the book from
  the beginning (`Simulation.movedBefore`), or whoever comes later would see it where it grew.
- A visit is saved as a walk of its own that knows its room (`WalkShelf.walkIn`). The walk that the visitor had before
  stays in the list, and coming back into the room goes on in the walk of that room, with its places, sights and time
  (`WalkShelf.remembered`). Nothing is saved before the forest of the room has arrived. Things that others moved where
  this player never was exist here only by word, and are saved from that (`SharedWorld.farThings`). What the others
  carry at that moment lies where it grew when the walk goes on alone.
- A walk stays that of its room after a lost connection, so that loading the page again leads back into it. With the
  first thing the player takes, puts down, digs or heaps up alone it is their own (`Rooms.onApart`): the room would
  write over it otherwise.
- **Names and looks.** A name is a setting, so it stays with the browser and not with a walk or a room. It is the only
  free text that one player shows to another: `cleanName` (`config/playerName.ts`) lets through letters and digits of
  any writing, each with two marks at most, and a few signs, 20 in all. Nothing that could be markup, invisible or turn
  the writing round. Only exactly such a name is believed from others (`isPlayerName`), and it reaches the page as text
  alone (`ui/nameTags.ts`). Names need not differ: two Annas are two Annas.
- What a walker looks like follows from their name (`player/look.ts`), and nothing of it is sent. In a room, the lowest
  number keeps the jacket and the hat of their name and whoever has the same takes the next free one, so with eight jackets
  and five hats four walkers are always told apart, and every computer comes to the same result. A jacket and a hat can
  change when somebody comes or goes, a face never does. The name is told when a room is entered, to each newcomer by all
  who are there, and whenever it changes.
- Names over heads are page elements above the picture (`game/nameTags.ts` says which, `ui/nameTags.ts` shows them):
  sharp at every resolution, and nothing to keep on the graphics card. They fade with distance and where the mist ends,
  and the ground hides them. Trees and boulders do not: a name behind a trunk is still read.
- The map is painted from `terrainHeight` in tiles of 16 metres, a few per frame where the player comes along, so a longer
  stream costs nothing at the start. A new place on the map is one row in `world/landmarks.ts`; a test checks that
  something of its kind really is there. The map shows the original land, not what the player dug out or heaped up.

## The body

Everything follows from what the player does at the moment, so a new action needs a place for the hands and not a new animation.

- **Feet first.** `Gait` puts the feet on the ground and keeps them there, `Hands` says where things are, and `Figure` bends
  the limbs between them. The hips come from the feet, the arms from the shoulders.
- **Walking** has the angles that studies of walking and running give for hip, knee and ankle: the heel lands first, the
  foot rolls over the toes, the hips turn, drop and sway a little, the arms swing against the legs. Steps get longer *and*
  quicker with the speed. People who walk backwards land on their toes.
- **The body follows the way that it really goes**, not the wish of the player. A wall, a trunk or the edge of the forest turns
  them aside: `Player.motion` is what came out of that. Feet, lean, the bob of the head and the speed of what is thrown all use it.
  Only the legs that shove a log along push where the player wants to go (`Player.push`), also when it has stopped them.
- **Steps are counted in one place** (`steps.ts`), for the game and for the tests: feet, footfalls and bob belong together. Walking
  turns into running within about one step, and whoever slows down makes the step shorter instead of ending it in slow motion.
- **A jump on the way is one long step.** The foot whose turn it is reaches ahead and lands first, the other one trails behind with
  the heel up and makes the next step. On the spot both come down together, the toes before the heels. A foot leaves the ground when
  its leg is stretched, and comes down with the body, never ahead of it. The arms go up and out, far enough to be seen.
- **The eyes are in the head of this body.** They are a little lower while the legs are apart, and sink on steep ground, where one
  leg has to be bent. Only smooth curves get through to them, never a single step.
- **The eyes look first, then the head follows** (`headPose.ts`), and the neck bends for a part of it. Up and down the lids go with
  the eyes. Somebody who looks at nothing in particular glances aside now and then, by a few degrees, and blinks every few seconds:
  a face without that is a mask. All of it comes from a seed, not from the player, who only turns the camera.
- **A head is made like the rest of the body** (`headShape.ts`, `eyeShape.ts`). Lips, brows and lashes are painted (`faceMaterial.ts`):
  they are thinner than the net of the shape. The hat hides the line of the hair, and the scarf the bend of the neck. The head
  throws the shadow of a simpler and smaller one, or the nose would lie in its own shadow.
- **The knees level out the ground** (`knees.ts`). A head is heavy and goes on the way it goes. Over a branch, a step or a ledge it
  rises and sinks softly, and less than the feet do, because the hips stay between what is below both of them. The slope is felt
  half a step ahead and behind, not where the capsule of the player touches something: the round side of a branch is no slope. Whoever
  is stopped by something feels no slope, and the shaking of the capsule in front of a ledge that is a bit too high stays in the
  knees. When a jump ends the head falls on for a moment, until the knees have caught it.
- **A knee is a hinge** (`legPose.ts`). It points ahead of a leg that stands, below a foot that comes up behind and above one that
  is lifted onto something. A leg folds until the calf meets the thigh and no further: the foot passes below the hip, or the hips
  rise. With the heel right below the hip a knee could point anywhere, so it takes a moment to swing to the other side.
- **A boot needs a place for its whole sole** (`foothold.ts`). It lies on a slope as far as an ankle bends, stands on one tread of
  a stair and not on its edge, and stops in front of a tree, a trunk or a steep bank. What lies between two such places is stepped
  over: the foot goes up before it and comes down behind it (`stepOver.ts`). Feet see the real steps of a stair, not the smooth
  slope that carries the capsule of the player (`FILTER.boots`).
- **Feet are as fast as feet.** Where one lands follows the walk, but only while the foot can still get there in time: or somebody
  who changes their mind would come down halfway between two steps of a stair. It never flies back. On the ground it stays where it
  is, and turns around its ball when the hips turn away by more than 55 degrees.
- **Climbing onto a trunk** (`ontoTrunk.ts`) puts one foot up, then the body over that foot, and the other foot follows. A foot that
  comes from behind swings past below the hip first. In front of the wood it goes up until its toes are above the middle of the
  trunk, and only then ahead. From 0.7 m on the hands press on the bark first. The head goes ahead over the trunk, and the camera
  with it.
- **Crouching** (`trunk.ts`) bends knees and back. The feet stand further behind, below the weight of the bent body, and the knees
  go outward instead of into the ground.
- **A kick is a whip** (`kickPose.ts`). The thigh goes ahead and slows down before the boot lands, so the shin comes last and is
  the fastest. On ice the knee goes up and the boot stamps down in a straight line. Through leaves it sweeps close to the ground
  and swings up behind them. The back leans away, the other arm swings ahead, and the whole body goes along to what is further
  away.
- **A kick at a loose thing is a push** (`kickedThing.ts`), as in a film of somebody who kicks a piece of wood through leaves. The
  toe cap meets the surface of the thing and stays on it for a tenth of a second. The thing gets half of the push at once and the
  rest meanwhile, and the toes lift its near edge, so it rolls over instead of sliding. What it gets follows from its mass, from
  where it is hit and from the mass of a leg.
- **The leg goes on as far as the thing lets it** (`goesOn`, `kickTimes`). With a thing of up to about 8 kg it swings through until
  it is nearly straight and well up in the air, waits there for a moment and comes back in a third of a second. A heavy stone or a
  trunk stops it, and it is back sooner. A long log that is hit near its end gives way like a lighter one.
- **Whoever kicks stands on one leg.** Somebody who walks makes one last quick step, pushes off with the foot that is behind the
  body then, and swings it through. Until it is back they get no further than the other leg reaches, whatever keys are pressed.
  Steps are only heard when a foot comes down.
- **Gloves are sewn leather, not painted hands** (`gloveShape` in `bodyShape.ts`, `GLOVES` in `bodyMaterial.ts`). Fingers are wider
  than what is in them, a little square and blunt. Around a joint the leather is tight on the back and folded inside. Seams have
  thread, the leather ends in a hem, and a knitted cuff goes on into the sleeve. Patterns that are finer than a pixel fade.
- **Hands touch what they hold.** `touch.ts` lays the palm on the real surface of a stone, of bark or of a shaft and closes each
  finger until it is there. Shapes of the fingers are worked out when they are needed for the first time and kept. A grip belongs
  to the thing: hands follow the thing as it is drawn, never the other way round. The palm that carries a stone is below it.
- **Hands take a thing the way they will carry it.** Then no wrist has to do what people cannot do (`wrist.ts`): the thing turns
  a little in front of the body, or the elbow gives way.
- **The body goes where the hands need it.** `stoop.ts` tells how far the shoulders have to move for what the hands reach, and
  the camera goes with them. For something light people bend the back, for a load the knees.
- **The weight stays above the feet**, that of the body and that of the load. One foot goes forward (`lunge.ts`), the hips go back
  (`trunk.ts`), and the shoulders lean away from a heavy stone.
- **A throw is a way of the hand.** `launch.ts` gives the place of the thing for every moment from the shoulder to the point where
  the hand opens, and there it has just the speed of the throw. So nothing jumps, and the thing turns the way the hand turned it.
  Whoever asks for a throw while they still lift the thing draws it back on the way up, and the swing goes on from there with the
  speed that it has. The arm cannot stop at once either (`followThrough.ts`). That is only true for hands that moved: nobody throws
  a trunk from which they push themselves up.
- **What is put down goes a little toward the crosshair**, instead of falling at the feet. The hands open where they are, and the
  thing gets a small speed toward the point that the player looks at (`setDownFrom` in `launch.ts`), the same point that a throw
  flies to. A stone for both hands gets less. No arm swings for it: it is no more than a turn of the wrist gives.
- **Dragged wood is moved by forces**, and the hands are drawn on it. They take it where it is balanced, if that is close: light
  wood at the height of the elbows, heavy wood with straight arms. Wood that points at the player goes past the hip.
- **Nothing jumps, whatever is broken off.** Players let go, turn round and press the next key at any moment. The body goes on
  from where it is, with the speed that it has, and what is left of the old movement fades away: `Unbroken` does that for the
  bending, `HandMotion` for the hands. Goals that run away, such as a stone that falls into a hole, are followed no faster than
  people move.
- **The body first, then the things.** A step of `Hands` moves every task on, bends the body for all of them together, and then puts
  whatever is held where the hands of *this* body are. So two tasks at once cannot pull an arm off.
- **A hand that would have to turn around on what it holds** lets go and takes hold again, as people do, and goes along with the
  thing meanwhile. There is always one direction in which that happens, whatever the formula for the grip.
- **Two hands are not three.** What needs both hands waits for the left one, which may still be packing something, and the left
  one waits for a stroke of the shovel. Where the player looked when they pressed the key counts, not where they look when the
  hands are free at last. A stone of up to 15 kg rests on one arm for the moment that the other hand needs. A heavier one keeps
  both: it has to be put down or packed before anything else is taken, and a tree is only leaned on.
- **Hands close only on what they reach.** What a trunk or a bank keeps out of reach is not offered, and a thing that stays out of
  reach is given up after a second. Nothing is in the backpack that no hand has had.
- **Speeds are per second, never per picture.** The simulation makes 60 steps, the screen shows 30 to 240 pictures. What `Figure`
  remembers from one picture to the next changes at a rate per second, so the body looks the same on all of them.
- Whatever changes the world waits for the hand: a stone can be thrown once it has been lifted, drops fall when the hands reach
  the trunk, soil comes out when the blade is in the ground.

The angles of hip, knee, ankle, shoulder and elbow, the times of a throw, the order of thigh and shin in a kick and the way hands
open before they grasp come from published studies. How long a boot stays on a thing, how high the leg goes behind it and how long
that takes were read from the pictures of a film. The limits of wrist, forearm, knee and ankle, the shares of the body weight,
the time until a boot lands and the mass behind it, how heavy wood is best pulled, how the body moves over a trunk and through a
jump, how softly the knees carry the head and how quickly somebody changes from walking to running are estimates.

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
| A camera that follows the stream is thrown about: the stream winds a few metres to each side every dozen metres | The way of the flight meets the stream only at its stops and is rounded between them. A search over all ways near it finds the one that keeps away from bark with the fewest turns, speed falls where the way bends, and a test limits the push on the camera, its turning and its tilt |
| The flight leads through a trunk, a log, a wall or the ground | The floor of the way is the highest of ground, banks, logs and boulders within 5 m along it, evened out; a test measures the room to every trunk, log, boulder and wall of the forest for the whole flight |
| A flight before the walk spoils what an earlier walk left: a dam lets its water go, things that float sink | The camera only moves the part of the forest that is alive, as walking there would. No time passes because it jumps: a test counts the steps of water and things |
| The camera flies over a forest where nothing lies and no water runs | The live part of the simulation follows the camera, with three portions of new forest per step instead of one; a test flies at full speed and checks water and things ahead |
| Player walks through logs or gets stuck at them | Thin ones are pushed, thick ones are stepped onto and still roll a little |
| Stones roll ahead of the boots like balls, and whoever walks into their own dam takes it apart | The ground holds a stone with more than twice its weight against a leg (`YIELDING` in `legs.ts`): one of up to about 4 kg is scuffed a hand's width and left behind, all others stay where they lie. Boots stand on every stone, and the body steps up onto those that are thicker than 20 cm like onto a trunk. A kick still moves them. Tests walk, sneak and run into every shape and size |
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
| A hand hovers above a stone, or its fingers go through it | Fingers close until they touch the surface that is drawn; tests measure the gap for every shape |
| A hand is turned further than its bones allow | Grips are chosen for the arm that will carry the thing; tests compare wrists and forearms with human limits, whatever is held and however it lies |
| The body stands in a way that nobody could keep up | Tests weigh the body together with its load in every action: the weight has to stay between heels and toes |
| Hips and camera jerk with every step | The hips follow smooth curves between the steps and never the feet alone; a test limits how fast they change |
| A thing jumps when the hand opens | It is let go with exactly the speed that it had in the hand; a test compares the last step in the hand with the first one in the air |
| Boots sink into slopes, or go through trunks, trees and the edges of steps | Every step looks for a foothold with room for the whole sole and at the ground in between; tests walk against, over and onto all of it, starting with either foot |
| Someone who walks gets stuck at a thin trunk | The round end of the capsule rests on it: after 0.15 s without getting on it is climbed like a thicker one |
| Wood goes through the legs, or a boot steps into it | Its near end is turned past the hip, and whoever grabs it steps beside it; tests try it in every direction |
| Wood that is too heavy tears the arms off | It holds the player back instead, and is pulled before it is lifted |
| Moves that take time make the game feel slow | Keys work at once: what is pressed too early is done as soon as the hand is ready, and walking away gives a pick-up up |
| Head, body or hands jump when somebody does two things at once, or breaks one off | A test plays at random, much wilder than people do, and limits how fast everything moves; the worst cases of longer runs have tests of their own |
| Boots rush around among trunks and in quick turns | A second test at random walks, runs, jumps, turns and climbs there, and measures every boot, knee and hip |
| Boots snap into place on fast screens | Tests draw the same walk at 30, 60, 144 and 240 pictures per second |
| A kick on the move drags the other foot along | It is put down ahead of the body first, and the body waits for the leg; a test kicks in every part of a step |
| Legs walk into the wall while the body slides along it | Everything that moves with the body gets the way that was really covered; tests compare the two along walls and at the edge of the forest |
| The view jolts when a runner is stopped, jumps or starts to walk | Size and kind of the bob change like on a spring, whatever the steps do; a test limits how fast, from every part of a step |
| A landing stops the body within a sixtieth of a second, and hips, legs and view jerk | The eyes keep the speed of the fall and are caught like on a spring, also where rising ground meets a runner; tests limit how fast eyes, hips, feet and knees move there |
| The view jerks over every branch, step and ledge, most of all when a jump ends on the round side of a trunk | The knees follow the ground half a step ahead and behind, and never the normal of what the capsule touches; tests walk, run and jump over, onto and off such things, push against ledges, and limit how suddenly the eyes change their speed |
| Feet stumble along a wall, where the controller stands still for a single step now and then | What the legs get is smoothed as soon as something turns the body aside; a test measures the steps |
| Knees and feet flip to the other side when a heel comes close to the hip | Legs fold only as far as people can. Where a foot goes past the hip all the same, foot and knee change sides at a limited speed; a test lifts a foot right past it |
| The body mirrors as a headless figure | It is hidden while the reflections are drawn |
| Character controller does not climb steps of 20 cm | The player walks on a smooth slope along each flight, things lie on the real steps |
| Somebody walks or jumps off the tower and lands on their feet six metres below, as if nothing had happened | In the tower the body stops at every edge with more than a metre below it, and goes on along it; tests press on over every edge walking, running, jumping and crouching, and measure the deepest fall |
| The edge holds for a moment and then lets go: right at it the same place carries in one step and not in the next | What already hangs over an edge may go back, but whether it does is asked a little wider than whether a step leads over it |
| Somebody comes to the rim from outside, up the stairs or off the fallen tree, stops in those few centimetres and never gets away: no slow step is long enough to reach hold | A boot without hold may go wherever hold lies near ahead, and nowhere else; a test starts every few millimetres around the rim and walks back, also crouching |
| A gap between two planks counts as an edge and bars the way | A boot finds hold 15 cm around: narrower gaps are stepped over. Stubs of beams and the sapling in the hole carry nobody |
| Nobody finds the tower | It shows above the bank between the trees, a trodden trail leads to its door, a short notice |
| From the top one sees only mist and stones | The mist gets thinner for eyes high above the ground; the walls have gaps toward the stream and the pond, and tests look through both |
| Thousands of ivy leaves cost too much | One draw call with 4 triangles per leaf; from far away fewer and larger ones |
| The ruins change the forest that people know | The forest grows as before; only trees in the way are taken out afterwards |
| New things to find move all the old ones | Bark, fungi and moss have a seed of their own and come after everything else in the list |
| Round stones and sawn logs let banks slide and change the falls | Boulders, and everything on slopes and in the stream, keep the shapes they always had (`OLD_SHAPES`); new shapes lie on level, dry ground |
| A finger is lost, for example behind a panel or a phone call, and the player walks on | Losing the window, opening a panel and changing the device all end in `TouchControls.release()` |
| A controller loses its connection while a throw is charged, and the rock flies | A controller that is gone has not let go: everything is cancelled, nothing is released |
| One controller appears twice, for example through Steam, and every button acts twice | All controllers are merged into one state first; a press counts when that state changes |
| Controllers unknown to the browser have their triggers where others have a stick, and the view turns for ever | Only the standard layout is used; for others there is a message |
| A button that closes a panel also acts in the forest | Only new presses count, and what is held stays held across the change |
| Browsers do not see a Steam Controller | It is read through WebHID after one click. The page tells it to stop being mouse and keyboard, and to be them again when it loses the focus |
| The receiver of a Steam Controller refuses orders while its radio is busy | Orders are repeated for a quarter of a second, and those out of date are dropped |
| The screen goes dark in the middle of a walk, because nobody touches mouse or keyboard | The page keeps it on until the controller has not been used for three minutes |
| Phones cannot filter 32-bit textures: shore and dug ground show the cells | `smoothTexel` does it in the shader where the graphics card does not |
| Phones take the graphics card away from pages in the background | The picture is built again, the simulation is not touched |
| Every new surface takes graphics memory, and phones close pages that take too much | Phones and tablets load all surfaces at 768 pixels at most; `tests/quality.test.ts` adds them up |
| Few but dense pixels on phones: *low* was a blur of 590 × 270 | Least number of pixels per quality, fewer again if that makes a slow phone faster |
| Upright phones show a narrow slit of the forest | The vertical angle of view grows until 50 degrees fit across, up to a limit |
| The deer at the beginning stands behind a trunk or down in the bed of the stream, and nobody notices it | All places around the middle of the view are compared: free sight, near, dry, not far below the eyes, also along the way it takes. The narrow view of an upright phone counts |
| Animals walk through trunks, rocks or the tower | Ways are searched step by step in `Habitat`, tests follow whole visits |
| Animals slide over the ground like toys on wheels, and their legs swing like sticks | Feet are planted in the world and legs are bent to reach them; a test measures every sole of every kind in every gait |
| A new gait starts in the middle of a step, and legs jump | Ways of going are mixed over a moment, a foot in the air finishes its step, and who stops puts its feet in order one at a time |
| Animals everywhere make the forest a zoo | One visit every two minutes or so for all kinds together; a test adds the table up for every season |
| A new body makes the picture stutter | All bodies are built and the shader is compiled before the walk begins |
| Fur costs too much | Layers only within 11 m; from further away and in shadows only the skin is drawn |
| Mushrooms stand in trunks, under boulders, in the water or below the leaves | Every place is checked against all that lies or stands there; stems reach into the ground, and the caps are lifted with the depth of the leaves |
| The forest looks like a mushroom farm | Families are counted per 100 metres and per 10 metres in a test, for every season |
| Shaping mushrooms makes the picture stutter | One at a time, and joined in portions: less than 1 ms each. One draw call per 16 metres |
| Every squirrel looks like the last one | Traits are drawn from a bell curve per kind; dark, pale, young and female animals have bodies of their own |
| A pond behind a dam takes four minutes to fill again after loading | Its height above the ordinary stream is saved, one number per column of the grid |
| Piles and dams slip a little with every load | After the first contacts things are laid back exactly as they were, asleep; dams count as clogged |
| The forest changes with a new version, and saved numbers mean other things | `forestMark` is saved with each walk; if it differs, the walk stays in the list and a new one begins |
| A broken save locks the player out for good | Everything is checked when it is read, and a walk that cannot go on is put aside |
| A walk is saved while a hand is still on its way: a thing would be in two places, or in none | What counts as carried is not among the things that lie around, wherever it is at the moment; what is just being thrown falls from there |
| An old tab writes its walk over the one that went on in another tab | A page saves only if nobody else has saved or deleted the walk since it did; numbers of walks are never used again |
| Firefox ends the page of a closed tab in the middle of a step: the physics cannot be read any more, and the storage takes nothing | The walk is saved at `beforeunload`, before that happens; what fails later leaves the saved walk as it is |
| Two players take the same rock | The relay puts both requests in one order; the second is undone before a second has passed |
| Things lie in different places for different players | One player at a time says where a thing is; a thing at rest is sent once more with its exact place |
| A knock or a splash is heard twice, or not at all | Only the player who leads a thing reports what it hits |
| Two simulations wash the same dam away twice as fast | One keeper per stretch: the lowest number within reach |
| Somebody arrives while others dig and carry | Their question travels in the same order as everything else; what came before it is in the answer, what came after is applied on top; soil and broken ice are numbered so nothing counts twice |
| A player with other code walks in another forest | The build time is part of the hello; a room takes only one build |
| Another player sends nonsense, or far too much | Every message is checked value by value before it touches the simulation; the relay limits frames, their length, tries of the password and knocks per address |
| Another player sends allowed messages that are a lot of work | Every kind of message has a price (`shared/hearing.ts`); whoever asks for far more than a walker could is not listened to any more, and a room in which nobody is heard counts as lost. What others do happens a moment after it is heard, so the whole price is taken at once, and no more waits to be seen than can happen in one step |
| Things that do not exist fill the book | Only the loose things of the forest and the shovel can be in it |
| A name is text from a stranger: markup, signs that hide or turn the writing, a name as long as the screen | One rule for what a name is, applied to what is typed, stored, in the address and heard from others; shown as text, in one line, cut off with dots |
| Somebody changes their name without end, and all change jackets | A name costs four times a step (`shared/hearing.ts`); looks are worked out again only when a name or the room changes |
| Two walkers look alike | Jackets and hats are given out by number inside a room, from what everybody knows anyway; no message could disagree with it. Faces are not: somebody whose skin and hair change on the way would be worse than two with the same |
| Somebody takes the name of another, and with a lower number their jacket too | Accepted: names need not differ, and whoever is in a room was let in. The settings show the own name, and a password keeps strangers out |
| A walker who is not listened to any more still holds a jacket for the others | Accepted: on the computer that shut them out their jacket is free again, so one jacket can differ between computers until they leave |
| An answer about the forest that never ends | Each player is told once; the newcomer waits 5 seconds for the next piece and 90 for all of it, then asks somebody else |
| Five wrong passwords shut the room for ten minutes, also for those who know the right one | Accepted: the other way round, guessing would only be slowed by the limit of knocks per address |
| Others see an arm stop short in the middle of a throw | What goes fast in the hands is told with every step, and the step before the hand opens is told as well |
| A player moves what somebody else carries | A thing goes with the hands of the one player who has it in the book, whatever the others say about it |
| The relay costs money | One frame per player 15 times a second, and only for the moment of a throw one per step, with everything in it; rooms sleep when nobody sends; no forest is stored |
| Players stand in each other, or lock each other in | They do not collide: nobody can be pushed off a trunk or shut into the tower by somebody else |
| A saved walk and the forest of a room are laid on top of each other | Who is in the room is asked before the forest is built; with others there it begins untouched |
| The untouched forest of a visitor is saved over a walk | A visit is a walk of its own, and is not saved before the forest of the room has arrived |
| What the host moved in an earlier walk lies where it grew for those who come later | Whatever a saved walk moved is in the book of the room from the beginning |
| Whoever loads the page again in their own room, with a guest in it, loses map and time | The walk of a room remembers places, sights and time; only the forest is told by the others |
| What was done alone after a lost connection is written over on coming back | With the first change alone the walk is no longer that of the room, and the room becomes another walk |
| Two open the address at the same moment; the first is still growing their forest when the second asks | The last one who could tell is waited for 30 seconds, not 5 |
| A place lies beyond the thickets, or where the ground has no collider | `CLEARINGS` widens the way there, up to a limit inside the outer colliders. Tests check it for every place and walk through most of them |
| The nearest part of a path or a brook changes in its bends, and the ground gets a step there | `createWay` blends all parts that are almost as near; a test looks for steps |
| A root plate gets a collider as thick as it is wide | The earth is not solid, thin spokes inside it are |
| Things that were left out renumber all others, and piles elsewhere begin to rattle | Things in the way move to the nearest free place instead |
| Personal data in photos | Textures are new images without EXIF; `resources/` is ignored by git |

## Tests

- Unit: settings, environment, terrain, water solver, rasteriser, tree load, layout, ruins, ivy, jackdaws, daylight, music, sound samples, ice,
  broken ice, boot marks, splashes drop by drop, wet marks and how they dry, silt in the water, falling and fallen leaves, backpack,
  digging, landmarks, saved walks, map, shape of the body, animals and their ways, insects, bodies of animals and how they put their feet, songs,
  mushrooms (where they grow, their season, their shapes).
- The body, headless as well: angles of the legs while walking and running, feet that stay where they are, a head that glides over
  branches and steps, hands in the picture, grips on every shape, wrists within human limits, weight above the feet, boots on slopes
  and stairs and against trees and trunks, jumping, climbing, crouching, kicking, picking up, throwing, dragging, shaking, digging,
  several numbers of pictures per second, and random players for everything at once.
- Integration (headless Rapier): the way from the source to the lake, trunk bounce, floating, dams in the real stream, climbing out, dragging, shovel,
  crossing trunks, a rock that splashes into the real stream, walks that go on after a reload, pushing with the legs, blows, kicks, tracks on different ground, steps, kicks and things in fallen leaves, discoveries, walking up the tower and over the fallen tree, the edges of the tower.
- End to end (Playwright with real input): moving, picking up, throwing, dragging, shaking, backpack, digging, dams, breaking ice,
  tracks in snow, fallen leaves, ruins, map, animals, mushrooms, saved walks, settings, all looks, body in the picture, shadows of the body, two browsers in one room.
- Rooms (headless, two or more whole simulations over a relay without sockets): arriving late, carrying, throwing, two hands on
  one rock, backpack, digging, a dam that holds water for both, weather, leaving, lost connection, password, full room,
  a saved walk as the forest of a room, the saved walk of a visitor, steps and kicks of the other in fallen leaves.
- On imitated phones (Chrome, Safari, Firefox): walking and looking with two thumbs, all buttons, panels, layout on every
  screen, loss of the graphics card, missing texture filtering, keyboard and fingers in turn.
- With imitated controllers: an Xbox controller through a replaced `navigator.getGamepads`, a Steam Controller through a
  replaced `navigator.hid` with reports in the format of a real one. Neither shows how a real one feels: try that by hand.
