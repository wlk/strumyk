# Walking together

Read this before you change anything that more than one player can touch.
How the code is divided stands in [CLAUDE.md](../../CLAUDE.md), names are in [names.md](names.md).

## Rules

- **Walking together.**
  Every player still runs the whole simulation; a room only passes on what each of them did (`game/shared`).
  The forest is seeded and never sent.
  The relay (`server/`, rules in `net/relay.ts`) knows nothing about the game: it gives everybody a number from 0 to 3 and passes frames on, those sent to all in one order for everybody.
- What two players could do at once to one thing is an ordered message, and the first one wins: taking, stowing and letting go are written into a book that all keep alike (`shared/ledger.ts`).
  The second one's hands are emptied again.
- Every loose thing has at most one player who says where it is: the one who moved it last.
  The others follow, and take over when they see it move and nobody tells them (`shared/things.ts`).
  Whoever leads a thing also tells its knocks and splashes; for everybody else these are switched off for that thing (`PhysicsWorld.led`), so nothing is heard twice.
- Water is not sent at all.
  Everybody computes it from the same bed, the same things in it and the same inflow, and it comes out alike within a few centimetres.
  Puddles follow from how much rain has gathered: whoever comes later is told that number, and from then on everybody has the same weather.
  Ground is sent as differences per cell, which add up in any order, so soil stays conserved.
  Mud on wood is sent the same way, as differences per lump.
  Where several stand at one dam, only the one with the lowest number lets the stream wash soil away.
  A player tells only their own changes: what another did to a cell in the same moment is taken out of what they tell (`Ground.applyEdits`).
  The limits of digging hold for each shovel, not for the sum of two at one spot.
- Whoever leaves, leaves everything in the forest: what they held falls from where they held it, what was in the backpack lies where they stood, and their soil is heaped there by the player with the lowest number who stays.
- Season, weather, wind, flow and whether the weather changes by itself belong to the room; picture quality, sound and look speed stay personal, and the weather of a room is never saved as the player's own.
- A room keeps nothing of the forest, only its password, and forgets itself after 30 days without anybody.
  Whoever comes later is told the differences by the player who is there longest: things touched, ground, season, the shovel.
  The question travels in the same order as everything else.
  What the newcomer hears before it comes back is in the answer already; what comes after it, also that somebody left, is done on top of the answer in the same order.
- What a player did and the room has not passed on yet is kept (`SharedWorld.pending`).
  If the room is lost, it counts.
- **Whoever is invited and cannot come in reads why before the walk begins** (`ui/closedDoor.ts`), and tries again or walks alone.
  It is not a short message: that fades while the player still looks around, and then they wait for others in an empty forest.
  All other failures stand in the settings, where the room was asked for.
- Losing the room never stops the walk: the forest stays as it is and the others are gone from it.
- A splash is told with how the thing went into the water, not with its drops.
  Everybody who hears of it throws the drops up again (`Simulation.hear`), so banks get wet and water muddy for all, alike but not drop for drop.
  Such a message costs more than others (`WORK.splash`), and of each player only a few a second get their drops (`SPRAY`): one takes about a millisecond, and 500 at once from one player held everything up for two seconds.
  The others only move the water and are heard.
  Only water that flew is counted.
- Stones of a [cheat](cheats.md) come into being when somebody hears of them for the first time, and that costs as well (`WORK.stone`): 800 of them on one spot, as one message can bring them, held everything up for most of a minute.
  Each is paid for once (`SharedThings.newStones`), by whoever looks after it, and a stone that nobody has paid for never comes into being.
  Those that wait in a saved walk for their owner to come near belong to the forest already: what others did with them counts, like with all other things.
- **The others have the same body.**
  A player tells what the body does and not what it looks like: feet, eyes, steps, a kick, and what each hand is on and how it lies there (`WalkerPose`).
  The mud on boots and trousers is told as well, because it comes from the way of the player and not from the name.
  The same `Figure` makes a body of that for everybody who sees it, so their hands really are on the stone that they carry.
- **Only others have a head.**
  The camera sits in the head of the own body: a face there would be seen from inside.
  Nor does it tell what the body wears: that follows from the name and from the weather, which all share.
  So the own `PlayerBody` ends at the collar and throws the shadow of a whole one, with the hood up or down, and everybody else is seen with a face.
- **Free arms are held in two ways** (`Manner` in `armPose.ts`).
  The arms of others hang, swing far, and are bent by runners.
  From the eyes nobody would ever see arms like that, so the own ones are carried with the elbows bent.
  They are never held up in the picture, though: that looks like a sleepwalker.
  Whoever stands and looks ahead sees no hands, a walker sees them touch the lower edge where the arms swing ahead, a runner sees the fists, and whoever looks down sees both beside the body.
- **Nobody stops the picture by coming in.**
  Faces, shapes and shaders of the others take several tenths of a second.
  They are made as soon as the player enters a room (`rehearsal.ts`): the faces are loaded, the shapes made, the shaders built while pictures go on, and then each material is drawn once, with a body for nobody that is a single point.
  Whoever walks already gets one step of that in every picture.
  Behind the loading screen nobody sees how long a picture takes (`Frame.unseen`), so there it is done in as few of them as possible.
  The loading screen waits for it (`isReady`), but not for ever (`warmUp.ts`): then the walk begins, and the rest follows in small steps.
  Nobody is shown before it is done.
  Whoever walks alone needs none of it and loads no faces.
- **Whoever comes in sees at once everybody whose walk has begun** (`SharedWorld.joined`).
  A browser draws nothing in a hidden tab, so its player takes no steps and tells nothing, but still hears the room.
  Whoever opens a room usually leaves the tab to send the address, and guests found an empty forest.
  No time passes for a hidden player, so one pose is enough: they stand where they stood.
  Only sky and rain go on for them by the clock (`game/shared/lostTime.ts`): whoever comes back finds the weather and the puddles that the others have, and whoever asks them meanwhile is told how much rain has fallen.
- **They are seen a tenth of a second in the past**, so that there is always a later pose to move toward.
  All that they do waits just as long (`SharedWorld.whenSeen`), or a stone would fly off before the hand opens.
  Only who has which thing is written down at once, because all have to agree on that.
  Usually they tell of themselves 15 times a second; a hand that opens, a foot that leaves the ground and whatever goes fast in their hands is told in the step in which it happens.
- Fallen leaves are not sent: they belong to the view, and everybody has their own.
  The boots of the others go through them as they are drawn (`sim/litter/othersInLeaves.ts`), so they fly alike but not leaf for leaf, and only within reach.
  A pose says whether a kick goes along the ground.
  Steps and kicks are told without the depth of the leaves, and everybody who hears of one looks how deep they lie there (`Simulation.hear`).
- Water that somebody brushes off twigs is not sent either: everybody sees where the others walk, and lets it fall there (`systems/brushing.ts`).
  Which twigs are empty can differ: nobody follows somebody more than 20 metres away, and for a late player all are full.
  Only drops depend on it, and rain makes it even again.
- Deeds are told before events.
  A rock breaks the ice and then the water comes out: heard the other way round, the splash finds the ice whole and throws up nothing.
- **Saved walks and rooms.**
  Others can only tell how their forest differs from an untouched one.
  So who is in a room is asked before the forest is built (`knockAt`).
  With others there it begins untouched, and no saved walk is laid under it.
  Alone in the room, the saved walk goes on and is the forest of the room.
  What an earlier walk moved is in the book from the beginning (`Simulation.movedBefore`), or whoever comes later would see it where it grew.
- A visit is saved as a walk of its own that knows its room (`WalkShelf.walkIn`).
  The walk that the visitor had before stays in the list, and coming back into the room goes on in the walk of that room, with its places, sights and time (`WalkShelf.remembered`).
  Nothing is saved before the forest of the room has arrived.
  Things that others moved where this player never was exist here only by word, and are saved from that (`SharedWorld.farThings`).
  What the others carry at that moment lies where it grew when the walk goes on alone.
- A walk stays that of its room after a lost connection, so that loading the page again leads back into it.
  With the first thing the player takes, puts down, digs or heaps up alone it is their own (`Rooms.onApart`): the room would write over it otherwise.

## Risks

| Risk | Answer |
| --- | --- |
| Two players take the same rock | The relay puts both requests in one order; the second is undone before a second has passed |
| Things lie in different places for different players | One player at a time says where a thing is; a thing at rest is sent once more with its exact place |
| A knock or a splash is heard twice, or not at all | Only the player who leads a thing reports what it hits |
| Two simulations wash the same dam away twice as fast | One keeper per stretch: the lowest number within reach |
| Two players push the same rock and tear it to and fro | It belongs to the one whose claim comes first, as with everything that moves; the hands of the other let go of it, and nobody can lean on a rock that somebody else moves (`tests/togetherPushing.test.ts`) |
| Somebody arrives while others dig and carry | Their question travels in the same order as everything else; what came before it is in the answer, what came after is applied on top; soil and broken ice are numbered so nothing counts twice |
| A player with other code walks in another forest | The build time is part of the hello; a room takes only one build |
| Another player sends nonsense, or far too much | Every message is checked value by value before it touches the simulation; the relay limits frames, their length, tries of the password and knocks per address |
| Another player sends allowed messages that are a lot of work | Every kind of message has a price (`shared/hearing.ts`); whoever asks for far more than a walker could is not listened to any more, and a room in which nobody is heard counts as lost. What others do happens a moment after it is heard, so the whole price is taken at once, and no more waits to be seen than can happen in one step |
| Somebody asks for a few heaps of stones while the tab of another player is hidden. Nothing comes into being there, so every word about the same stones costs their full price again, and after some seconds the honest player is not listened to any more | What is paid for is remembered until it is there. A test lets three heaps roll in front of a hidden tab |
| Things that do not exist fill the book | Only the loose things of the forest, the shovel and the 800 spare stones can be in it (`isThing`) |
| An answer about the forest that never ends | Each player is told once; the newcomer waits 5 seconds for the next piece and 90 for all of it, then asks somebody else |
| Five wrong passwords shut the room for ten minutes, also for those who know the right one | Accepted: the other way round, guessing would only be slowed by the limit of knocks per address |
| Others see an arm stop short in the middle of a throw | What goes fast in the hands is told with every step, and the step before the hand opens is told as well |
| A player moves what somebody else carries | A thing goes with the hands of the one player who has it in the book, whatever the others say about it |
| Whoever arrives stands a step beside somebody else, and that place is inside a wall when they sit in the hide | `besideFeeder` puts them right beside it ([feeder](feeder.md)) |
| The host is in another tab, sending the address, while the guest arrives | Each player shows themselves to whoever comes in, without waiting for their own next step |
| Every change of the game ends all rooms, because the relay is published with it | The relay is published only when its bundle has changed (`tools/publish_relay.sh`) |
| A blocker of scripts or ads stops the way to the relay, and the player thinks that the rooms are broken | When nobody answers, `net/reach.ts` asks once whether anything at all comes from that address while the page itself still answers. If not, the message names the address to allow |
| The development server has no relay, and every room "cannot be reached" | It starts one of its own on a free port, and the page asks for rooms under its own address (`tools/devRelay.ts`); an address with `localhost` in it would lead a phone to itself |
| The relay costs money | One frame per player 15 times a second, and only for the moment of a throw one per step, with everything in it; rooms sleep when nobody sends; no forest is stored |
| Players stand in each other, or lock each other in | They do not collide: nobody can be pushed off a trunk or shut into the tower by somebody else |
| Two players sit down in the same place | A place where somebody sits is offered to nobody else; two who do it at the same moment sit in each other, as they also stand in each other |
| A saved walk and the forest of a room are laid on top of each other | Who is in the room is asked before the forest is built; with others there it begins untouched |
| The untouched forest of a visitor is saved over a walk | A visit is a walk of its own, and is not saved before the forest of the room has arrived |
| What the host moved in an earlier walk lies where it grew for those who come later | Whatever a saved walk moved is in the book of the room from the beginning |
| Whoever loads the page again in their own room, with a guest in it, loses map and time | The walk of a room remembers places, sights and time; only the forest is told by the others |
| What was done alone after a lost connection is written over on coming back | With the first change alone the walk is no longer that of the room, and the room becomes another walk |
| Somebody guesses the name of a room and walks in | Names have four words, one of 128 each: 268 million. The relay limits knocks per address, and a password keeps everybody else out |
| A link, a saved walk or a password from before has a name of three words | These are still names (`isName`); only new ones have four |
| Two open the address at the same moment; the first is still growing their forest when the second asks | The last one who could tell is waited for 30 seconds, not 5 |

## Tests

- `npx vitest run together room allowance companions seenByOthers`: two or more whole simulations over a relay without sockets. Arriving late, carrying, throwing, two hands on one rock, a dam that holds water for both, weather, leaving, lost connection, password, full room, a saved walk as the forest of a room, the saved walk of a visitor.
- `npx playwright test rooms`: two browsers in one room.
- `npx playwright test invitation`: an invitation that leads into its room, and one that does not.
