# Joints and their limits

What the player's body can do and what it cannot: how far each joint bends, how fast, and how a body that is told to do something else gets out of it.
How it walks, digs and throws is in [body](body.md).

## Rules

- **No joint should go further than that of a healthy adult.**
  `tests/anatomy.ts` measures every pose as a doctor would, and has all limits in one table (`LIMITS`), see [How far and how fast](#how-far-and-how-fast).
  Whatever people do every day keeps to them on level ground and on slopes; what somebody does who presses all keys at once is under [Lives at random](#lives-at-random).
- **Limbs have muscles, not switches.**
  A knee, an elbow or a foot that should suddenly be somewhere else gets there with a highest speed and a highest push (`driven` in `core/math.ts`).
  Two places for a knee are often as good as each other, and without that it flipped between them from one picture to the next.
- **Knees and elbows are hinges.**
  The knee cap is where the knee bends to, and the inside of both halves of an arm looks to where the elbow bends.
  All other turning is done by hip and shoulder.
  A foot that points elsewhere than the knee is turned by half of that in the shin and by the other half in the ankle.

### Legs

- A knee points where the foot does, as far as the hip turns, and a little further outward.
  Somebody who crouches turns the feet outward by 26 degrees, and the knees go outward all the more before they meet the ground or the chest that comes down to them (`KNEES` and `CHEST` in `legPose.ts`).
- **The heel comes up before the ankle breaks**: when the shin leans over a foot that stands by more than 40 degrees, as it does in a crouch and on the way down a slope (`ANKLE`).
  A foot in the air is held straighter, and comes along from 17 degrees on.
  Its toes stay where they are, and those of a foot on its way stay above the ground.
- A foot on the ground turns around its ball when the leg would be twisted by more than 43 degrees outward or 29 inward (`TWISTED` in `gait.ts`).
- A foot that is too close to the hip goes around it on the outside.
  Nobody folds a leg further than the calf lets them.
- A knee does not snap straight when a foot is left behind: the leg opens more slowly before it is stretched (`OPENS`).
- **The hips of somebody who crouches stay above what is behind them**: above a bank, and above their own heels (`ABOVE_BANK` in `trunk.ts`, `aboveFolded`).
  The back bends further ahead instead.
  Before that they sat in the bank, with their feet as high as the hips.
- Whoever crouches climbs no step that is higher than 20 cm, and lifts the feet less.
- **Nobody goes down twice.**
  Somebody who bends down for something and crouches at the same time bends the knees only as the back straightens (`bent` in `player.ts`), or the head would be in the grass.
- After a sudden change of the way a foot hurries to its new place, up to 5 m/s, and lifts itself and its heel out of a step that is suddenly in the way as softly as a leg can (`broughtTo` in `stepOver.ts`).
  What it cannot reach in time it gives up, and makes the next step there.
- A kick on a bank swings no higher than one on level ground, and one that is given up ends within a quarter of a second, softly at both ends.

### Trunk and head

- The chest is turned by no more than 63 degrees away from the hips: the hips lag behind a view that turns, and from there on the chest waits for them.
  Once a flick of the mouse has taken the view past what is behind the hips, the chest comes round by the front (`twistedOn`), and free arms come with it.
  Without that everything above the hips would change sides from one picture to the next.
- Somebody who bends down to a place right beside them can turn either way: they go on with the one that they have begun.
- A back that leans back, as in a kick with a stone in the arms, turns toward nothing: chest and hips would turn round to there, each its own way.
- A shoulder that goes along with its hand does not flip when the thing passes the side opposite to it (`reachWith`).
- The head is turned by no more than 86 degrees away from the chest, and stays level only as far as the neck tilts, 34 degrees.
  What is exactly behind the back is as far away over one shoulder as over the other: there the head comes back to the front instead of flipping.

### Arms

- **A hand behind the back has its elbow behind it as well**, and out to the side (`behindBack.ts`).
  With an elbow that hangs down the forearm would have to point backwards, as it did whenever something was packed.
- **Somebody who crouches reaches ahead between the knees** (`FOLDED` in `armPose.ts`).
  Both hands are some centimetres apart, out of the thighs on the whole way down, and in the lower half of the picture for whoever looks for something on the ground.
- **A hand that does nothing stays outside of what is solid** (`freeHand.ts`).
  It goes along the surface of a slope that somebody creeps up, of a boulder that they stand at and of a tree that they walk up to.
  One ray from the shoulder to the tips of the fingers finds all of them.
  Thin stems, which bend aside for the walker, do so for the hand as well, and loose things are not looked for.
- **A wrist does what it can, and no more** (`possible` in `wrist.ts`): rather than break, a hand lies a few degrees askew on what it holds.
  It turns by up to 30 radians per second in a throw, and by half as many when it has let go.
  Whoever has turned a wrist all the way goes back all the way: it never jumps from one end to the other.

### How far and how fast

The first number is the limit of the tests, the second what studies found.
Most limits are a little wider, for boots and clothes, and because one joint here does what several do in a real body.
Those of the back are narrower: nobody here has to bend or twist it that far.
Degrees; where there is no second number the limit is an estimate.

| Joint | Limit | Found in people |
| --- | --- | --- |
| Hip, thigh ahead | 195, together with a bent back | 135 |
| Hip, thigh behind, inward, outward, turned | 40, 32, 52, 66 | |
| Knee | 158 | 142 |
| Ankle, toes down and up | 60 and 46 | 40 and 30 |
| Back, turned | 69 | 78 (40 in the chest, 38 below it) |
| Back, bent | 69 | 91 (21 in the chest, 70 below it) |
| Neck, turned | 86 | 71 to 78 |
| Neck, down, up and to the side | 63, 66 and 40 | 58, 59 and 42 |
| Shoulder, arm up | 178 | 180 |
| Shoulder, arm behind, across, turned in and out | 63, 52, 109 and 92 | |
| Elbow | 152 | 140 to 145 |
| Forearm, turned each way | 100 | 80 |
| Wrist, back and toward the palm | 77 and 74 | about 60 |

| Bone, against the one that it hangs on | Limit, rad/s | Found in people |
| --- | --- | --- |
| Shin | 35 | 15 to 30 when somebody kicks a football, 33 when the foot meets it |
| Thigh | 27 | 9 to 10 in the same kick |
| Head | 12 | 13.6 when 20 people turned it as fast as they could, 1.6 while they walked |
| Forearm | 20 | 27 to 28 when a ball is thrown |
| Hand, with the turn of the forearm | 31 | 24 to 34 in the same throw |
| Foot, upper arm, chest | 27, 16, 9 | |

The thigh may be faster than in a kick, because a stretched leg that is pulled up turns it that fast for a moment.

These numbers come from what a web search showed of the studies: their pages could not be opened by the tool that was used.

- Joints: [Physiopedia](https://www.physio-pedia.com/Range_of_Motion_Normative_Values), [WikEM](https://wikem.org/wiki/Joint_ROM_(Table)), [CDC](https://archive.cdc.gov/www_cdc_gov/ncbddd/jointrom/index.html), neck and back [1](https://pmc.ncbi.nlm.nih.gov/articles/PMC10904216), [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC3418115), [3](https://bmcmusculoskeletdisord.biomedcentral.com/articles/10.1186/s12891-017-1889-2/tables/2), [4](https://pmc.ncbi.nlm.nih.gov/articles/PMC7805781).
- Speeds: [kicks](https://pmc.ncbi.nlm.nih.gov/articles/PMC3786235), [heads](https://jamanetwork.com/journals/jamaotolaryngology/fullarticle/483036), throws [1](https://pmc.ncbi.nlm.nih.gov/articles/PMC3737958/table/table003), [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC3938059).

## Lives at random

Tests of single movements show what somebody thought of.
What goes wrong between two of them is found by people who do anything at any moment.

- `tests/randomLife.ts` is such a life: walking, running, crouching, jumping, looking around, picking things up, throwing, digging, kicking, pushing, sitting and climbing, at one of 26 places with everything that is hard to stand on.
  It is played twice at once, as the players see themselves and as others see them.
- `tests/bodyWatch.ts` looks at every step: joints beyond their limits, bones that turn too fast, parts of the body inside each other, places that change their speed at once, feet that slide, hang in the air or sink in, hands in the ground or in a tree, and weight that is not above the feet.
- `tests/naturalBody.test.ts` allows each kind of fault for one twentieth of the time, and all of them together for a third.
  Nobody who falls off a trunk with a stone in the arms looks like a dancer.
  But nothing flips round, not even once.
- With `LIVES=56 npx vitest run naturalBody --silent=false` it prints how often there is each fault, and where the worst one was.

When this began, 65 of 100 pictures of these people had some fault, and in 40 of them it was plain to see: a joint more than 20 degrees too far, or limbs 5 cm inside each other.
Now 23 have one, and in 6 it is plain to see.
What is left are mostly people who turn round in the middle of something: legs that still stand where they looked before while the back bends down behind them, or an arm that lifts something from an awkward side.
Whoever crouches in the moment of landing, or in a ditch as steep as a roof, does not look well either.

## Risks

| Risk | Answer |
| --- | --- |
| A limb is turned further than any joint allows, and no test sees it, because each of them looks at one movement | One table of limits for every pose, and lives at random; `anatomy` shows with a doll that each joint is measured the right way round |
| Limits and muscles make hands late, or keep them away from what they hold | Hands go first, joints follow; `wrists` limits how far a hand lies askew, `handMotion` and `strokes` where it is |
| A new limit for one joint moves the fault to the next one | Compare the whole table of `LIVES=56` before and after a change, not one line of it |
| The test of random lives fails for a stumble, or passes although everybody stumbles | It counts shares of the time; only flips count one by one |
| A body that is watched costs time in every step | The tests watch it, the game does not; the limits themselves cost 0.02 ms for each body in each picture |
| Hips that follow what somebody bends down for, and not their view, look like the answer to the legs that are left behind | They were tried: the hips are better and the feet slide more, and as many pictures are wrong as before |

## Tests

- `npx vitest run anatomy joints knees trunk behindBack hangingArms wrists`: each joint by itself, quick turns, and what arms do behind the back, in a crouch, on a slope and in front of a tree.
- `npx vitest run naturalBody randomPlayer randomWalker`: lives at random.
  `FIRST=56 LIVES=8 SECONDS=45` before the command asks `naturalBody` for other and longer ones.
- `npx vitest run crouching roughGround irregularSteps turningOnTheWay bodyInView`: crouching on banks, steps over rough ground and after sudden turns, and what of the own body is in the picture.
