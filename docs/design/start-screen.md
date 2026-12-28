# The start screen

How a walk begins, once the forest has grown.

## Rules

- **The start screen** asks how to begin once the forest stands, over the forest itself: pictures are drawn and time passes, but the walk has not begun (`Game.started`), so no key walks and nothing of the walk is shown.
  It knows a list of choices and nothing of what they do (`ui/startChoices.ts`, `Game.beginnings`).
  One click has to be enough: a choice that needs more, like the address of a room, opens what is there for it already.
  Nothing is asked where the answer is known: a room in the address, `?walk=`, one choice alone, or a walk that was chosen in the settings a moment ago (`game/chosenWalk.ts`: the page loads again for it).
- Walking together can be chosen after the forest is built because it opens a room around that forest.
  Entering the room of somebody else cannot: their forest replaces the own one, so it stays with the address of the page (`knockAt`).

## Tests

- `npx vitest run startChoices`: when nothing is asked, and what there is to choose.
- `npx playwright test start`
