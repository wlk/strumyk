# Fallen leaves, tracks and ice

What boots do to the ground, and what comes down on it.

## Rules

- `BootMarks` records how deep a boot went into snow, earth and leaves.
  The ground shader shows each of them only where that material really is, so a mark on the edge of a snow patch is right on both sides.
  `Footwork` runs a `Gait` like the one that moves the visible boots, so every mark lies under a boot.
- `world/litter.ts` says how deep fallen leaves lie at every place.
  `sim/litter` keeps each leaf around the player: boots and things push it, it flies, comes to rest on the others or floats away.
  The boots are those of the picture, so leaves move once per picture, like the drifting ones on the water, and belong to the view.
  The rest of the simulation knows only how deep they lie (`looseDepth`), for the sound and for the kick.
- `sim/leafFall` brings new leaves down from the trees around the player.
  How many let go follows the season (`EnvironmentState.leafFall`), the leaves that a tree still has, gusts and rain.
  Every leaf swings, tumbles or circles (`manners.ts`), lands on what is really there, and the boots of all players throw it up like the others.
  Like those it belongs to the view, so in a room everybody sees leaves of their own.
- `iceCover` says where water freezes, `IceSheet` how broken the ice is there.
  Everything that breaks ice goes through `Footwork.breakIce`.
  The shader draws the pieces from the same damage and the same limits (`LOOSE`).

## Risks

| Risk | Answer |
| --- | --- |
| Boot marks need a finer picture than any map of the whole walk | The shader computes the shape of the sole; a small repeating map only says which marks are near. The oldest of 2048 marks goes first |
| Thousands of loose leaves cost too much | Only within 5 to 8 m, in squares of 2 m with one draw call each; the graphics card reads the numbers of the simulation as they are. Further away the picture on the ground stands for them |
| One sees where the loose leaves end | The higher a leaf lies in its pile, the nearer to the player it shrinks away: deep piles get lower with the distance until only the ground is left. Kicked leaves go last, or on phones they would vanish where they land |
| Kicked leaves pile up to towers | A leaf counts for the height of the heap as soon as it touches down, and slips down where the heap is steep |
| Falling leaves are too far away to be noticed | Trees nearby lose more than those at the edge of the 26 m; the air is full of them already when the player arrives |
| Leaves that came down vanish, or fill the forest | They lie until their room is needed; the one that lies longest and furthest away goes first, and their colour turns into that of the others |
| A fallen leaf hangs in the air when boots sweep away what is below it | It looks for its bed about ten times a second, and falls again |
| Sticks get lost in deep leaves | Whatever lies there has pressed the leaves around it flat, over a wider strip where they are deeper |

## Tests

- `npx vitest run bootMark litter leaf fallingLeaves Leaves tests/ice footwork tests/steps irregularSteps`
- `npx playwright test leaves ice walking`
