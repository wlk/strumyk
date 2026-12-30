# The body

Everything follows from what the player does at the moment, so a new action needs a place for the hands and not a new animation.

## Rules

- The player's body has no animation files.
  `PlayerBody` only draws what `Figure` works out.
- `eyesAt` is the only place that knows where the eyes are.
  Camera and aim both use it, and both go down with a body that bends.
- The body is a closed surface made from distance shapes when the game loads, so all its measures live in `skeleton.ts`.
  Large folds are part of the shape.
  Creases, seams and grain are drawn in `bodyMaterial.ts`, and how much light reaches a gap is worked out once from the same shapes.
- The body throws two shadows: the shadow map while the sun shines, and `skyShade.ts` for the light of the whole sky, which is all there is in fog and rain.
- **Feet first.**
  `Gait` puts the feet on the ground and keeps them there, `Hands` says where things are, and `Figure` bends the limbs between them.
  The hips come from the feet, the arms from the shoulders.
- **Walking** has the angles that studies of walking and running give for hip, knee and ankle: the heel lands first, the foot rolls over the toes, the hips turn, drop and sway a little, the arms swing against the legs.
  Steps get longer *and* quicker with the speed.
  People who walk backwards land on their toes.
- **The body follows the way that it really goes**, not the wish of the player.
  A wall, a trunk or the edge of the forest turns them aside: `Player.motion` is what came out of that.
  Feet, lean, the bob of the head and the speed of what is thrown all use it.
  Only the legs that shove a log along push where the player wants to go (`Player.wish`), also when it has stopped them: how far that would have been decides when the log gives way ([things](things.md)).
- **Nobody crosses the legs to walk to the side.**
  The hips turn all the way toward the way that is walked, the chest half as far, and the head looks over the shoulder; back and to the side they walk backwards.
  Straight to the side both are as far from the view: there the shorter turn of the hips wins, so whoever goes right and left in turns walks back the way they came instead of turning round.
  That choice is made once, with the steps of the simulation (`facing.ts`, `Steps`), and travels with the stride: the body in the picture, the feet that leave marks and the eyes of the others must not each choose for themselves, at their own picture rate.
  The hips do not turn across feet that stand (`uncrossed.ts`): they wait for the step that sets the feet right, but no longer than a step takes, and never when they only follow a view that has turned.
  Whoever sets off to one side does so with the foot of that side.
  Whoever kicks, climbs or bends down for something faces it.
  A sharp turn at full speed still costs one step across, as it does for people, and whoever crouches cannot turn the hips all the way.
  Hands that are free stay before the eyes: only the shoulders go along.
- **Steps are counted in one place** (`steps.ts`), for the game and for the tests: feet, footfalls and bob belong together.
  Walking turns into running within about one step, and whoever slows down makes the step shorter instead of ending it in slow motion.
- **A jump on the way is one long step.**
  The foot whose turn it is reaches ahead and lands first, the other one trails behind with the heel up and makes the next step.
  On the spot both come down together, the toes before the heels.
  A foot leaves the ground when its leg is stretched, and comes down with the body, never ahead of it.
  The arms go up and out, far enough to be seen.
- **The eyes are in the head of this body.**
  They are a little lower while the legs are apart, and sink on steep ground, where one leg has to be bent.
  Only smooth curves get through to them, never a single step.
- **The eyes look first, then the head follows** (`headPose.ts`), and the neck bends for a part of it.
  Up and down the lids go with the eyes.
  Somebody who looks at nothing in particular glances aside now and then, by a few degrees, and blinks every few seconds: a face without that is a mask.
  All of it comes from a seed, not from the player, who only turns the camera.
- **Faces are those of people** (`render/head/`).
  A face made of distance shapes looked like a mannequin, and everybody had the same one.
  The heads come from MakeHuman, whose mesh and targets are in the public domain (CC0).
  `tools/build_heads.py` mixes ten people of different age, sex and origin, gives all of them the same skull below the hat and the same neck in the scarf, lids that lie on the eyes, and measures as studies give them, and writes one small file.
  No face is the same on both sides: one that is looks like a mask.
  The file holds a coarse mesh, which is made finer once when the game loads (`subdivision.ts`).
- **All faces are painted at once.**
  They have the same corners, so lips, brows, lashes, beard, freckles and hair are painted on the head that all have in common (`aRest` in `skinMaterial.ts`) and fit every one of them.
  Light that goes into skin comes out again beside that place, red light furthest: without the soft red edge between sun and shade skin looks like plaster.
- **Hat, cap, scarf and hood are made like the rest of the body** (`headShape.ts`, `hoodShape.ts`).
  Hat and cap end at the same height and hide the line of the hair.
  The scarf hides the bend of the neck; without one a collar hides where the neck ends.
  Head and hood throw the shadow of simpler and smaller ones, or the nose would lie in its own shadow.
- **People dress for the weather** (`player/clothing.ts`).
  Season and weather give the air a temperature (`TEMPERATURES` in `config/environment.ts`), and what is worn follows from that and from what falls: a shirt with short sleeves and a cap in summer, a thin raincoat over it in the rain, a jacket when it is mild, with hat, gloves and then a scarf when it gets cold, and down in frost.
  Late autumn in mist, as in the photos, is the look that everything began with.
  Boots stay: everybody walks through the stream.
- Clothes are a rule, not a message, and so are the hoods on them.
  A room has one weather and everybody knows the looks, so all computers come to the same clothes.
  The look says how much colder than others somebody feels (`Look.chilly`), so not all of a room change at the same degree, and `Dressing` waits until the weather has settled: a season that comes passes through the numbers of others.
- Whatever somebody wears keeps the colour of their jacket on the chest and that of their hat on the head: others know them by it.
- **All clothes share one shader, and only shapes are exchanged** (`wardrobe.ts`).
  A shader of its own for each would stop the picture when the season changes.
  Shapes are made once for everybody (`patterns.ts`): behind the loading screen at once, and during a walk by a worker (`tailor.ts`), because one jacket takes longer than several pictures.
  The old clothes stay on until all of the new ones are there.
- Bare skin shows every fault of a joint that a sleeve hides.
  So an arm has joints that only the picture knows (`ARM_JOINTS`): they spread the bend of the elbow and the turn of the hand over some length, as the two bones of a forearm do.
- **A hood is a rule, not a message** (`player/hood.ts`).
  The look says who always has it up, and rain or snow puts up everybody else's, each after a time of their own.
  A room has one weather, so all see the same.
  There are two shapes, over the head and behind the neck.
  On its way the first one turns on a joint at the nape that only the picture has: no pose has to tell of it.
- **The knees level out the ground** (`knees.ts`).
  A head is heavy and goes on the way it goes.
  Over a branch, a step or a ledge it rises and sinks softly, and less than the feet do, because the hips stay between what is below both of them.
  The slope is felt half a step ahead and behind, not where the capsule of the player touches something: the round side of a branch is no slope.
  Whoever is stopped by something feels no slope, and the shaking of the capsule in front of a ledge that is a bit too high stays in the knees.
  When a jump ends the head falls on for a moment, until the knees have caught it.
- **A knee is a hinge** (`legPose.ts`).
  It points ahead of a leg that stands, below a foot that comes up behind and above one that is lifted onto something.
  A leg folds until the calf meets the thigh and no further: the foot passes below the hip, or the hips rise.
  With the heel right below the hip a knee could point anywhere, so it takes a moment to swing to the other side.
- **A boot needs a place for its whole sole** (`foothold.ts`).
  It lies on a slope as far as an ankle bends, stands on one tread of a stair and not on its edge, and stops in front of a tree, a trunk or a steep bank.
  What lies between two such places is stepped over: the foot goes up before it and comes down behind it (`stepOver.ts`).
  Feet see the real steps of a stair, not the smooth slope that carries the capsule of the player (`FILTER.boots`).
- **Feet are as fast as feet.**
  Where one lands follows the walk, but only while the foot can still get there in time: or somebody who changes their mind would come down halfway between two steps of a stair.
  It never flies back.
  On the ground it stays where it is, and turns around its ball when the hips turn away by more than 55 degrees.
- **Climbing onto a trunk** (`ontoTrunk.ts`) puts one foot up, then the body over that foot, and the other foot follows.
  A foot that comes from behind swings past below the hip first.
  In front of the wood it goes up until its toes are above the middle of the trunk, and only then ahead.
  From 0.7 m on the hands press on the bark first.
  The head goes ahead over the trunk, and the camera with it.
- **Crouching** (`trunk.ts`) bends knees and back.
  The feet stand further behind, below the weight of the bent body, and the knees go outward instead of into the ground.
- **A seat is found and not listed** (`seats.ts`).
  Rays look at what is in front of the player, and then right behind them: trunks, logs, stumps, boulders and rocks that lie still, 24 to 78 cm above the ground (stones from 30 cm on), level, with room for the legs, the upper body and the way of the head.
  Loose things that are lighter than 20 kg (logs) or 30 kg (rocks) are no seats: they would tip or roll.
  The water has its own rule (`drySeat.ts`): the boots stand in 10 cm of it at most, the seat is 20 cm above it all around, and what it belongs to does not lie out in it.
  For whoever stands on it already only the first two count: a deck and a trunk over the stream are dry, however deep the water below them is.
  Who sits already stays until the water is at the knees or at the seat.
  On a thick trunk the hips are in front of its middle and on a stone near its edge, and the legs point away from it.
  Boots stand on the ground, or hang where it is too far below.
  Nobody is told of a seat that they could not take.
  A seat in deep water does not end the search (`Wishes`): the next one may be dry. One that is taken does.
- **People also sit down where they stand** (`Search.below` and `Search.onGround`): with the legs over an edge ahead of them, across the trunk below them, or on the ground of a bank.
  What they look at goes first, then the edge, then what is right behind them, and the ground last.
  An edge is found with rays from above in three lines (`ledge.ts`), so the legs hang square to it.
  Every height there is the highest of three: a single ray falls through the gaps between the poles of a deck.
  Wood a little below the floor does not count: the bearers of the jetty stick out past its last pole.
  There must be nothing in front of the chest: nobody sits with the legs under the rail of the footbridge.
- **The ground is a seat only beside water, and only for whoever looks at it** (`BANK` in `game/systems/sitting.ts`).
  Otherwise the hint would be there all the time.
  Right at the water it is none: the rule for dry seats holds here as well, and closer than about 30 cm the ground is hardly higher than the stream.
- **On a seat like that the hips go down first and the legs come after** (`before` of a `Seat`), and it takes a third longer: it is twice as far down as to a chair.
  Over an edge the boots follow the body (`hangs`), even where they reach the ground there: looking for a foothold on the way they would jump.
- **Sitting down is a plan and a share of it** (`sitting.ts`), as a climb is.
  The boots take their places, the body turns and the hips follow in an arc, and standing up is the same way back: it can begin at any moment, and ends where the player stood.
  The view turns along once, as far as the player does not turn round themselves, and they can look elsewhere meanwhile (`game/shell/turnToSeat.ts`).
- **Whoever sits turns the head, half as far the chest, and the hips not at all** (`lookingAround.ts`).
  The camera may turn further than a neck does.
  What they hold stays where the arms of a sitter reach, and free hands rest on the thighs (`lap.ts`).
- **Nobody digs, throws or kicks from a seat.**
  There is no weight behind the arms, and no room for a leg: whoever kicks, walks, jumps or crouches gets up first.
  They also get up when the water rises, or when what they sit on is taken away (`game/systems/sitting.ts`).
  Whoever stood on ice stands on ice again, also where it is so thin that it would not take a newcomer.
- **A kick is a whip** (`kickPose.ts`).
  The thigh goes ahead and slows down before the boot lands, so the shin comes last and is the fastest.
  On ice the knee goes up and the boot stamps down in a straight line.
  Through leaves it sweeps close to the ground and swings up behind them.
  The back leans away, the other arm swings ahead, and the whole body goes along to what is further away.
- **A kick at a loose thing is a push** (`kickedThing.ts`), as in a film of somebody who kicks a piece of wood through leaves.
  The toe cap meets the surface of the thing and stays on it for a tenth of a second.
  The thing gets half of the push at once and the rest meanwhile, and the toes lift its near edge, so it rolls over instead of sliding.
  What it gets follows from its mass, from where it is hit and from the mass of a leg.
- **The leg goes on as far as the thing lets it** (`goesOn`, `kickTimes`).
  With a thing of up to about 8 kg it swings through until it is nearly straight and well up in the air, waits there for a moment and comes back in a third of a second.
  A heavy stone or a trunk stops it, and it is back sooner.
  A long log that is hit near its end gives way like a lighter one.
- **Whoever kicks stands on one leg.**
  Somebody who walks makes one last quick step, pushes off with the foot that is behind the body then, and swings it through.
  Until it is back they get no further than the other leg reaches, whatever keys are pressed.
  Steps are only heard when a foot comes down.
- **A rock is pushed with the hands** (`shoving.ts`, `againstRock.ts`), because hands and arms are what the player sees of the body.
  The palms lie on the upper edge behind, as far down as a wrist bends back, beside each other and never on each other.
  The body goes down behind them until the arms are nearly straight, leans into it, and only then the force comes up.
  How hard it is, 0..1, is the share of the strength that the rock takes: with it the body heaves about once a second, and from half of it on the arms tremble.
  The feet follow the rock, not the keys, and the hips stay toward it: small steps to the side would swing the bent body around.
  Meanwhile nobody climbs onto what is in the way (`isLed`), as somebody would who walks on by themselves.
- **The keys to walk say where a rock goes** (`leading.ts`): ahead it is pushed, back or to the side it is pulled along.
  Without any key it is pushed, because one key has to be enough, but after a pull the hands only hold it.
  Between the two is a gap, so that a thumb that trembles there does not make the hands let go and take hold again.
  For a pull they go around both sides of the rock (`gripsAroundRock`), the hips go back as if a weight hung in front of the body, and the feet go wherever the rock goes.
  It gets no closer to the feet than half a metre, and it waits for feet that are stopped or wade: otherwise it would slip out of the hands.
  A pull needs two hands: a boot gives a small rock over to them, and whoever has something in the hands lets go of it.
  While they take hold anew the rock only slides and does not roll (`keepFromRolling`): small ones rolled ahead, and the hands ran after them.
- Hands and boot push and pull with up to 400 newtons, enough for 48 kg.
  No loose rock of the forest weighs more, so all of them can be moved.
- **Or with a boot** (`game/bootPush.ts`, `bootOnRock.ts`): rocks up to 6 kg, for which nobody bends down, and every rock while the hands hold something.
  It is a kick that stops where the boot lands (`from: 'against'` of a `Swing`), so gait, balance and the messages to others are those of a kick.
  The sole goes to the middle of the rock, toes up all the more the higher that is.
  The leg pushes until it is nearly straight, the foot goes back, the walker steps up, and the next push begins.
- **One key kicks and pushes** (`game/systems/pushing.ts`).
  In front of a rock the leg swings back at once and waits there.
  Whoever lets go within a fifth of a second kicks, no later than ever, and whoever does not puts the foot down again and pushes.
  Everywhere else the kick waits for nothing.
  A log, a branch or another rock at the boots is meant itself, whatever the player looks at.
  Sticks, bark, fungi and moss are not (`LITTER`): they lie everywhere, so a tap kicks them, and who holds the key moves the rock behind them, or leans against the wall.
  Two keys can do this, and only the one that began a push ends it.
- **Gloves are sewn leather, not painted hands** (`gloveShape` in `handShape.ts`, `GLOVES` in `bodyMaterial.ts`).
  Fingers are wider than what is in them, a little square and blunt.
  Around a joint the leather is tight on the back and folded inside.
  Seams have thread, the leather ends in a hem, and a knitted cuff goes on into the sleeve.
  Patterns that are finer than a pixel fade.
- **Hands touch what they hold.**
  `touch.ts` lays the palm on the real surface of a stone, of bark or of a shaft and closes each finger until it is there.
  Shapes of the fingers are worked out when they are needed for the first time and kept.
  A grip belongs to the thing: hands follow the thing as it is drawn, never the other way round.
  The palm that carries a stone is below it.
- **Hands take a thing the way they will carry it.**
  Then no wrist has to do what people cannot do (`wrist.ts`): the thing turns a little in front of the body, or the elbow gives way.
- **The body goes where the hands need it.**
  `stoop.ts` tells how far the shoulders have to move for what the hands reach, and the camera goes with them.
  For something light people bend the back, for a load the knees.
- **The weight stays above the feet**, that of the body and that of the load.
  One foot goes forward (`lunge.ts`), the hips go back (`trunk.ts`), and the shoulders lean away from a heavy stone.
- **A throw is a way of the hand.**
  `launch.ts` gives the place of the thing for every moment from the shoulder to the point where the hand opens, and there it has just the speed of the throw.
  So nothing jumps, and the thing turns the way the hand turned it.
  Whoever asks for a throw while they still lift the thing draws it back on the way up, and the swing goes on from there with the speed that it has.
  The arm cannot stop at once either (`followThrough.ts`).
  That is only true for hands that moved: nobody throws a trunk from which they push themselves up.
- **What is put down goes a little toward the crosshair**, instead of falling at the feet.
  The hands open where they are, and the thing gets a small speed toward the point that the player looks at (`setDownFrom` in `launch.ts`), the same point that a throw flies to.
  A stone for both hands gets less.
  No arm swings for it: it is no more than a turn of the wrist gives.
- **Whoever crouches lays things down instead** (`layingDown.ts`), exactly where they look: that is how a dam or a wall is built stone by stone.
  It is a pick-up the other way round: the body goes down with the thing, and the hands open when it lies.
  The physics engine tells how far a thing can be let down there, so it lies on the ground or on other stones and never in them.
  In front of a trunk it lies beside it.
  Right beside another stone, where it has no room, it goes to the closest place on the ground that has.
- **What is further away than the arms get, the feet go to** (`comingCloser.ts`), up to 3.8 m.
  Somebody who crouches mostly looks at places one and a half to three metres away: laid down at the end of the arms, things came down more than a metre short of the crosshair.
  The place is the one that they looked at when they pressed the key, whatever they look at on the way.
  Their own steps go before; whoever walks away or jumps keeps the thing.
  From further away it is laid as far toward the place as the arms get, as before.
- **A stone is laid on a side on which it can rest** (`atRest.ts`): it is turned the way it would roll until its middle is as low as it gets.
  Laid down as it was held it rolled off as soon as the hands opened, up to a third of a metre.
  On the round side of a stone it would slip off, so it goes further up to where it is balanced.
  Round stones on round ones still roll off: nothing is glued.
  The hands do that before anything else that was asked for later, and after what the left one is picking up.
  The shovel and dragged wood are just let go.
- **A stroke of the shovel is one movement** (`strokes.ts`, `strokePose.ts`), and takes nearly a second.
  Whoever digs drives the blade in with the weight of the body, levers until the soil breaks loose, lifts it, and tosses it into the bag beside the body.
  Whoever heaps soil up swings a loaded blade ahead from there, slows down over the spot, turns the handle until the soil slides off, gives it a small shake, and goes back.
  The trunk turns along with the blade.
- **The way of the blade is a list of places and times** (`WAYS`), and between them it moves without a stop or a corner.
  A stroke begins wherever the blade is at that moment: so one follows on the other, also when digging turns into heaping.
  It passes the body in an arc and not through the legs.
  Close to the feet and on a slope, where there is no room for a blade that is held up, it goes further ahead or lower.
- The higher the spot, the less the body bends for it: hardly at all for mud on a trunk.
  Hands stay below the shoulders and elbows below the hands wherever that is possible, or the arms would be in front of the eyes.
- **Soil lies on the blade** from the moment it breaks loose until it slides off or is in the bag (`Hands.soilOnBlade`), as much as the stroke has to do with.
  Others see it too (`onBlade` in `WalkerPose`).
  `render/clods/bladeSoil.ts` makes clods of it, which fall down as one mass with crumbs around it.
- A fist cannot turn a handle over by itself: for that the right forearm goes on in the direction of the handle (`along`).
- **Dragged wood is moved by forces**, and the hands are drawn on it.
  They take it where it is balanced, if that is close: light wood at the height of the elbows, heavy wood with straight arms.
  Wood that points at the player goes past the hip.
- **Wood that is taken by its end slopes** (`byItsEnd.ts`), as in reality.
  This end comes up, the other one stays on the ground, and the friction there turns the wood until it follows whoever pulls it.
  Nobody carries more than about 30 kg.
  Of a heavier trunk people lift one end with legs and back, with up to 1750 newtons: a log of 70 kg comes up to the hips, and one of 200 kg can be dragged, which is as heavy as they lie around in the forest.
  At about 250 kg the end hardly comes up any more, and the trunk stays where it is.
  Whoever drags one of these goes at a good half of the usual pace, and hardly slower than with 30 kg: nobody enjoys creeping.
  Wherever somebody aims at such a trunk, they take it up to 0.3 m closer to its end, but not further: they would have to lean far to the side.
- **On the way it trails.**
  Only the hands move it, and its other end follows them over the ground.
  Hands beside the hip leave it exactly the room that it needs to go past, so it lies straight behind somebody who walks ahead.
- **Hands slide around wood that slopes** (`easyGrip.ts`) to where it is easy for the wrist, and stay there until it gets hard again.
  Only on wood that really hangs by its end: otherwise they stay on top of it, where the player sees them.
- **Nothing jumps, whatever is broken off.**
  Players let go, turn round and press the next key at any moment.
  The body goes on from where it is, with the speed that it has, and what is left of the old movement fades away: `Unbroken` does that for the bending, `HandMotion` for the hands.
  Goals that run away, such as a stone that falls into a hole, are followed no faster than people move.
- **The body first, then the things.**
  A step of `Hands` moves every task on, bends the body for all of them together, and then puts whatever is held where the hands of *this* body are.
  So two tasks at once cannot pull an arm off.
- **A hand that would have to turn around on what it holds** lets go and takes hold again, as people do, and goes along with the thing meanwhile.
  There is always one direction in which that happens, whatever the formula for the grip.
- **Two hands are not three.**
  What needs both hands waits for the left one, which may still be packing something, and the left one waits for a stroke of the shovel.
  Where the player looked when they pressed the key counts, not where they look when the hands are free at last.
  A stone of up to 15 kg rests on one arm for the moment that the other hand needs.
  A heavier one keeps both: it has to be put down or packed before anything else is taken, and a tree is only leaned on.
- **Hands close only on what they reach.**
  Aiming asks what the hands ask: whether the arm that would come gets to its grip (`isInReach` in `player/pickUp.ts`).
  So what is offered is taken, and what is too far away, or behind a trunk or a bank, is not offered.
  The exact grip on a stone takes milliseconds to find, too long for every picture: there a guess on the safe side decides, about ten centimetres short of what the arm could do.
  A thing that gets out of reach afterwards is given up after a second.
  Nothing is in the backpack that no hand has had.
- **Speeds are per second, never per picture.**
  The simulation makes 60 steps, the screen shows 30 to 240 pictures.
  What `Figure` remembers from one picture to the next changes at a rate per second, so the body looks the same on all of them.
- Whatever changes the world waits for the hand: a stone can be thrown once it has been lifted, drops fall when the hands reach the trunk, soil comes out when the blade is in the ground, and a heap grows when the soil lands on it.
  Until it lands it counts as soil in the bag: whoever drops the shovel in the middle of a stroke loses none.
- Somebody who has stood for a second is looked at every sixth step only (`RESTS` in `player/player.ts`).
  Every key ends that at once.

The angles of hip, knee, ankle, shoulder and elbow, the times of a throw, the order of thigh and shin in a kick and the way hands open before they grasp come from published studies.
How long a boot stays on a thing, how high the leg goes behind it and how long that takes were read from the pictures of a film.
The limits of wrist, forearm, knee and ankle, the shares of the body weight, the time until a boot lands and the mass behind it, how heavy wood is best pulled, how the body moves over a trunk and through a jump, how softly the knees carry the head, how quickly somebody changes from walking to running and the way of a shovel with its times are estimates.
So are the temperatures of the seasons, what is worn at which of them, and how long somebody waits before they change.

## Risks

| Risk | Answer |
| --- | --- |
| Climbing onto a trunk jerks the view or ends inside a tree | A climb needs free room on top; the eye follows smoothly; a test crosses every trunk both ways |
| Whoever sits down ends inside a tree, over the edge of the forest or behind a wall | A seat needs free room for the body and for the head at several places of its way, and boots no further away than a step; the way back ends where it began. A test sits down on real seats all along the stream and looks where eyes and feet are |
| Boots go through the edge of a deck on the way over it | The hips come down above it first, then the boots go out, and down last; a test follows both ways on decks, stones, steps, trunks and banks |
| Somebody sits in the air because the bank below them was dug away | They get up when the ground there is 9 cm higher or lower than it was |
| A wave of the stream drives somebody from their seat | It has to come up to the knees or to the seat, much higher than for somebody who wants to sit down there |
| Looking for a seat in every step costs time | It is looked for ten times a second by somebody who moves slowly, and hardly ever by somebody who stands |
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
| Heavy logs slide along flat, and short ones float level in front of the body, though they are held by one end | The strength of the hands is that of somebody who lifts one end, wrists hardly hold wood level there, and only the inner half of a log is taken where it is balanced; tests drag logs from 7 to 260 kg by their ends |
| Wood is dragged along askew, with its other end sweeping sideways over the ground | The hands are as far beside the body as hip and wood need; a test turns around with logs from 7 to 150 kg, walks on, and limits the angle and how far the end slips |
| Hands shake on wood that is hard to hold, between two places that are as bad | A palm stays unless another place is clearly better; a test takes logs from every side and counts jerks |
| Wood that slopes spins around itself like a top when it is turned past the hip | It is turned at right angles to itself only; a test limits how fast it turns |
| Wood that is too heavy tears the arms off | It holds the player back instead, and is pulled before it is lifted |
| What is laid down is pushed away by what it lies in | The place comes from the shapes of the physics, with 2 mm of air; tests lay things onto the ground, onto stones and in front of a trunk and look where they are three seconds later |
| The shoulder jumps when the hands go from one thing on the ground to the next without coming up in between | It keeps to the first place until it has let go of it (`turnedChest` in `figure.ts`); a test limits how suddenly the hands change their speed |
| A slower stroke makes digging a chore | A scoop is as much larger as it takes longer: about 30 litres a second come out, as before |
| Shovel, hands or body jump when a stroke is broken off, when the next one is somewhere else, or when digging turns into heaping | Every stroke goes on from the place and the depth of the one before; `strokes` lets both follow on each other and limits how fast the blade is and how suddenly that changes, and the player who presses keys at random breaks them off |
| Body and shovel jump when somebody digs while they walk or turn: several depths fit one spot, close to the feet of somebody who crouches and as far away as arms get | The depth is part of the stroke and goes after what is needed (`followSpot`), at most 3 m/s; it is looked for only once, at the first stroke. `interrupted` creeps up to a spot, `randomPlayer` does it everywhere |
| Soil is lost or counted twice when somebody lets go of the shovel, walks away or packs it | What has left the blade lands by itself (`Pour` in `game/gear.ts`), everything else stays in the bag; `heapingUp` adds all of it up |
| A sleeve comes so close to the eyes that it is cut open, and the player looks into it | `strokes` measures the room in front of the eyes on level ground, at a trunk and from a crouch |
| Whoever crouches and works right at their feet has no room for a handle this long: the left forearm turns further than it can, and a sleeve is cut open for a moment | Accepted. Standing, and further ahead, all of it stays within human limits |
| Moves that take time make the game feel slow | Keys work at once: what is pressed too early is done as soon as the hand is ready, and walking away gives a pick-up up |
| Head, body or hands jump when somebody does two things at once, or breaks one off | A test plays at random, much wilder than people do, and limits how fast everything moves; the worst cases of longer runs have tests of their own |
| Boots rush around among trunks and in quick turns | A second test at random walks, runs, jumps, turns and climbs there, and measures every boot, knee and hip |
| Boots snap into place on fast screens | Tests draw the same walk at 30, 60, 144 and 240 pictures per second |
| Legs cross with every step to the side, and go through each other | The hips turn all the way toward the way, forward or backward, and not across feet that stand; tests walk in all eight directions, change the way from every part of a step, and measure ankles and knees seen from the hips |
| Feet that never get out of the way hold the hips back for a whole walk, or the body in the picture walks forward while its footprints walk backward | Feet hold the hips back for one step at most; forward or backward is decided by the step counter and sent with the pose; a test walks the same keys at 30, 60 and 144 pictures a second |
| A kick on the move drags the other foot along | It is put down ahead of the body first, and the body waits for the leg; a test kicks in every part of a step |
| Every kick at a rock comes late, because the key could mean a push | The leg is drawn back while the game waits, which takes as long anyway; a test measures when a tap lands |
| Hands on a rock that rolls would be torn around with it | The wrists hold it level, and when it has turned by more than 23 degrees all the same the hands take hold anew |
| A boot that looks right from the side is a stump for its owner, who sees a kick from above with the foot in line with the shaft | The foot is low and widest at the ball, wider than the ankle, on a sole that shows around it, and mud leaves the rubber on top of it free. Its ends stay where steps, footholds and kicks count on them (`BOOT_SIZE`); a test measures the net |
| Legs walk into the wall while the body slides along it | Everything that moves with the body gets the way that was really covered; tests compare the two along walls and at the edge of the forest |
| The view jolts when a runner is stopped, jumps or starts to walk | Size and kind of the bob change like on a spring, whatever the steps do; a test limits how fast, from every part of a step |
| A landing stops the body within a sixtieth of a second, and hips, legs and view jerk | The eyes keep the speed of the fall and are caught like on a spring, also where rising ground meets a runner; tests limit how fast eyes, hips, feet and knees move there |
| The view jerks over every branch, step and ledge, most of all when a jump ends on the round side of a trunk | The knees follow the ground half a step ahead and behind, and never the normal of what the capsule touches; tests walk, run and jump over, onto and off such things, push against ledges, and limit how suddenly the eyes change their speed |
| Feet stumble along a wall, where the controller stands still for a single step now and then | What the legs get is smoothed as soon as something turns the body aside; a test measures the steps |
| Knees and feet flip to the other side when a heel comes close to the hip | Legs fold only as far as people can. Where a foot goes past the hip all the same, foot and knee change sides at a limited speed; a test lifts a foot right past it |
| The picture stops while the clothes of a new season are made | A worker makes them; what somebody may wear in the weather of the moment is made before others are shown |
| The worker does not start, for instance because a new version was published during the walk | It is reported once, and clothes are made in the walk itself, one garment in a picture: that stops it for a tenth of a second now and then |
| Clothes change back and forth while one season turns into the next | Somebody changes when the right clothes have been the same for a while; a test goes from winter to summer |
| A coat is gone with its hood still over the head | It comes off when the hood is down, and is put on before the hood goes up |
| A wrist gets as thin as the paper around a sweet when the hand turns | The turn is spread over the forearm; a test turns a bare hand over and measures the wrist |
| Trousers, hair, neck or the peak of a cap come through other clothes | Tests look at every top over the trousers, at hat and cap over every head, at what is under the hood, and at where each neck ends |
| The body mirrors as a headless figure | It is hidden while the reflections are drawn |
| The controller of the engine lets the capsule tremble by a tenth of a millimetre, and where a walk ends depends on it | Accepted. Tests of single steps begin less than a second after somebody has stopped: standing longer changes the trembling, and with it their last centimetres |

## Tests

- `npx vitest run body posture tests/legs facing sideways knees foothold ontoTrunk walking standing footwork jumping climbing crouching`: angles of the legs, feet that stay where they are, a head that glides over branches and steps, boots on slopes and stairs and against trees and trunks.
- `npx vitest run seats drySeat sitting turnToSeat sitHere`: seats that are found and those that are not, hips, knees and eyes of a sitter on low, high, thin and thick seats, on edges and on banks, and what makes them stand up.
- `npx vitest run hand grasp fist wrist reaching pickUp throwing dragging shaking digging kick pushing twigAtTheBoot pullingRocks leading lettingGo layingDown layingFurther bothHands carrying`: hands in the picture, grips on every shape, wrists within human limits, weight above the feet.
- `npx vitest run strokes digging heapingUp shovelOnWood`: the way of the shovel in both strokes, how one follows on the other, and when soil leaves the blade and lands.
- `npx vitest run head hood subdivision playerBody`: faces that are people's and fit the paint, hat, cap, scarf and hood without gaps, who has the hood up and when, and what comes before others are shown.
- `npx vitest run cloth surfaceNets tailor`: what is worn in which weather, when somebody changes, and clothes that fit over each other.
- `npx vitest run pictureRates random interrupted unbroken inTheWay turn oddPoses`: several numbers of pictures per second, and random players for everything at once.
- `npx playwright test body walking sitting`
