# Cheats

`/` opens a line at the edge of the picture (`ui/terminal.ts`), and a command in it does something that no walker could.
`ui/commandLine.ts` has the commands and reads what was typed, `game/shell/cheats.ts` says what becomes of each.

## Rules

- **A new command is one entry in `CHEATS` and one in `DOES`.**
  What it does belongs into a system of the simulation, which knows nothing of the terminal.
- The key is found by what it writes, not by its place on the keyboard: `/` is somewhere else on every layout.
- Whoever cannot type presses the command: on a phone and with a controller the settings lead to the same panel.
- The panel leaves the middle of the picture free, with the crosshair, because some commands do something where the player looks.
  It closes as soon as something has happened, or when the player has to look elsewhere first.
- What a cheat brings is as real as everything else: it is told to the others in the room, and it is in the saved walk.

### A heap of stones

- `SpareStones` keeps 800 stones that nobody sees until somebody asks for some (`world/thingNumbers.ts`).
  Their numbers follow on those of the forest and the shovel, and shape and size follow from the number.
  So the layout does not change, saved walks stay valid, and a room needs to pass on nothing but numbers.
- `findHeapSpot` looks for the place: where the crosshair meets the ground, or at the foot of what it meets.
  If there is no room it goes round in rings, up to two and a half metres.
- A place is good if a ball that is let down at nine points finds firm ground of nearly the same height everywhere, and nothing stands in the way of the falling stones.
  In water up to 0.6 m stones make sense, deeper they would be lost.
  They never come onto a wall of the canyon, beyond the thickets, or closer than 0.9 m to anybody's feet.
- Sixteen stones fall one after the other, from just above the ones before.

## Risks

| Risk | Answer |
| --- | --- |
| Stones that are let down on a slope roll away, one after the other | A heap wants a slope of less than 0.28, and takes the most level place of those that are equally near. For the first two seconds the stones do not spin |
| The heap stands on a thin log and falls apart, or stones lie in a crown of twigs | The ball feels what is really there, not only the ground, and rejects steps of more than 7 cm on stone and wood |
| A twig right in front of the eyes counts as what the player looks at, far too close | The look goes past wood that is thinner than 7 cm |
| Two players in a room ask at the same moment and get the same stones | Every player has a share of their own of the numbers, by their place in the room |
| After a reload the stones of the saved walk lie too far away to exist yet, and the next heap gets their numbers: one number twice, and the walk cannot be read any more | Whatever waits for the player to come near counts as given out as well (`Approach.waiting`), and what exists already is never laid down a second time |
| Somebody asks again and again until the physics has no time left | 200 stones are the share of one player, twelve heaps. Those that float out of the world or fall through it are gone and not used again |
| Letters in the line are keys of the game: `i` opens the backpack, `m` the settings | As long as a text field has the focus only `Escape` still belongs to the game (`isWriting` in `player/input.ts`). The names in the settings had the same fault |
| Firefox opens its own search with `/` | The key is taken before the browser sees it |

## Tests

- `npx vitest run commandLine thingNumbers heapSpot spareStones togetherStones`: what is typed, where a heap finds room, after a reload, for two players.
- `npx playwright test cheats`, and `the settings lead to the cheats` in `phone.spec.ts`.
