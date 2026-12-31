# Loose things and physics

`PhysicsWorld` wraps the engine (Rapier).
`Gear` says who has a thing, `Settling` lets it come to rest.

## Rules

- `Gear` owns hands, backpack and shovel.
  A thing is in exactly one place: the world, the hand or the backpack.
  Soil is never created or lost: bag plus heaps plus the mud on wood equals holes.
  Only the finest part of what the stream carries is gone for good.
- What sleeps costs nothing, and one stone that is awake costs more than hundreds that sleep.
  So whatever keeps things awake, or wakes them, needs a good reason.
- A push or a pull has a limited strength (`player/pushForce.ts`): 400 N, with both hands or with a leg.
  So weight, slope, water and whatever lies in the way decide how fast a rock goes, up to 0.9 m/s for a light one.
  What the strength cannot break loose on level ground does not move at all: that is 48 kg, more than any loose rock of the forest weighs.
- **What lies there holds still until somebody goes on pushing** (`player/legs.ts`).
  Every thing at the legs has its own `strain`: how many metres the walker has tried to go on against it.
  Below a limit that grows with its thickness and weight it does not move, and thick wood stops the body as well.
  From then on the push grows, the thing goes along slower than the walker, and brakes as soon as nobody pushes.
  The strain is forgotten within a moment, so many short steps move nothing.
  Whoever runs brings some of it along: a small log gives way at once.
- **The ground says how firmly it holds** (`world/bedding.ts`): leaves count 1, bare or dug-up earth 1.5, mud and the bed of the stream up to 2.6.
  That multiplies both the limit and the force that is lost to the ground, so a thick log in mud cannot be moved with the legs at all, and the walker steps onto it.
  What floats is not held.
- **The body walks on a ground of its own**, with cells of 20 cm instead of 10 (`BODY_GROUND` in `physics/physicsWorld.ts`).
  In every step the engine goes several times through all triangles around the body, and that was a third of a millisecond.
  Things lie on the fine ground, and the boots that are drawn follow it as well.
- Put things to sleep with `PhysicsWorld.rest` and `layStill`, never with `body.sleep()`: see the risks below.
  `tools/check_rules.sh` looks for it.

## Risks

| Risk | Answer |
| --- | --- |
| Item released inside a trunk | Release point is ray-tested first |
| The only shovel floats away | It returns to its place |
| Player walks through logs or gets stuck at them | Thin ones are pushed, thick ones hold for a moment and then roll ahead of the legs. What has not come along after 0.9 m of trying counts as firm (`IN_VAIN`), and the body steps onto it |
| A log rolls away for a metre when somebody only comes close to it | It lies in its bed until somebody has really pushed for a while, and the legs brake it when they stop (`GIVES`, `BRAKE`). Tests nudge wood of every weight and look that it stays within 3 cm |
| Somebody is held for ever by a log that moves a tenth of a millimetre in every step | What counts is how far it came along for how far they tried to go, and not whether it moved |
| A short thick log weighs three times as much as its wood, hardly moves when it is kicked, and sinks | The capsules of a limb reach into each other with their round ends, so every piece of a log weighs what its wood weighs and not what its capsule holds; tests weigh, float and kick logs of every shape. Thin wood keeps what this adds, a tenth for most of it: hands, wrists and throws are made for it |
| With their real weight as dry wood, the old logs in the shallow stream of location 2 float out of the photo | Logs weigh 800 kg per cubic metre, like wood that has lain in the wet for years; a test watches the two in the water for a minute |
| Stones roll ahead of the boots like balls, and whoever walks into their own dam takes it apart | The ground holds a stone with more than twice its weight against a leg (`YIELDING` in `legs.ts`): one of up to about 4 kg is scuffed a few centimetres and left behind, all others stay where they lie. Boots stand on every stone, and the body steps up onto those that are thicker than 20 cm like onto a trunk. A kick or a push still moves them. Tests walk, sneak and run into every shape and size |
| A rock that is pushed rolls over at every bump, and out of the hands | It is pushed where the ground holds it, not at its middle, and hands or boot take its spin; what leans by more than 6 degrees they set upright |
| A round rock rolls back to the feet when the hands let go, or on ahead | Hands and boot stop it, and it rests as if it had lain there for a while (`Settling.letLie`) |
| Drag overshoots on light sticks | Impulse capped at matched velocity |
| Things wedged under water thud all the time | Impact strength is the real change of speed, not the contact force |
| New things to find move all the old ones | Bark, fungi and moss have a seed of their own and come after everything else in the list |
| Round stones and sawn logs let banks slide and change the falls | Boulders, and everything on slopes and in the stream, keep the shapes they always had (`OLD_SHAPES`); new shapes lie on level, dry ground |
| Stones tremble on rough ground for minutes, and never sleep | What has not left its place for half a second loses its spin, and after a second it is put to sleep (`Settling`) |
| A thing that is put to sleep sinks into the ground | The engine only sets whole groups aside that touch each other, one step later or several. So only whole groups are put to sleep, they weigh nothing until then, and if one of them wakes before, all of them do (`physics/slumber.ts`) |
| Things of a saved walk fall through the ground | The engine finds what a thing touches only while that is awake. So new things are awake for one step in which no time passes, and sleep afterwards |
| A thing sleeps in the air, because what held it up is gone | Only what is slower than trembling is put to sleep: whatever has lost its hold is faster after one step (`HELD` in `Settling`). What slept on the water wakes when the water sinks. After a step without time only what touches the new things sleeps again |
| Everything takes its time to calm down when the game loads | Meanwhile the engine looks less far ahead for things that will touch (`HASTY`). Never during play: rocks that are kicked would go up to 13 % further, sticks up to 70 % |

## Tests

- `npx vitest run physics bodyGround settling comingBack tests/carrying backpack gear finds pickUp lettingGo throwing strike runs dragging pushing shaking treeLoad snowCaps`: floating, bouncing off trunks, coming to rest, also in piles.
- `npx playwright test things backpack pushing`
