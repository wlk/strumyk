# Saved walks

`game/savedWalk.ts` is what is saved, `systems/memory.ts` collects it and brings it back.

## Rules

- A saved walk holds only what differs from the forest that grows anyway: dug ground and raised water as runs of whole numbers, things and lumps of mud as one row each.
  Things come back asleep in the section where they lay, not in the one where the layout put them.
- Of the puddles only one number is saved, how much rain has gathered: all of them follow from it ([water](water.md)).
  A walk from before there were any begins with what is usual for its weather.
- Changing to another walk loads the page again.
  So there is one way into a walk, and nothing of the old one can stay behind.
- Whoever sits is saved where they stood before: a walk goes on beside the seat and not on it.

## Risks

| Risk | Answer |
| --- | --- |
| A pond behind a dam takes four minutes to fill again after loading | Its height above the ordinary stream is saved, one number per column of the grid |
| Piles and dams slip a little with every load | After the first contacts things are laid back exactly as they were, asleep; dams count as clogged |
| The forest changes with a new version, and saved numbers mean other things | `forestMark` is saved with each walk; if it differs, the walk stays in the list and a new one begins |
| A broken save locks the player out for good | Everything is checked when it is read, and a walk that cannot go on is put aside |
| A walk is saved while a hand is still on its way: a thing would be in two places, or in none | What counts as carried is not among the things that lie around, wherever it is at the moment; what is just being thrown falls from there |
| An old tab writes its walk over the one that went on in another tab | A page saves only if nobody else has saved or deleted the walk since it did; numbers of walks are never used again |
| Firefox ends the page of a closed tab in the middle of a step: the physics cannot be read any more, and the storage takes nothing | The walk is saved at `beforeunload`, before that happens; what fails later leaves the saved walk as it is |

## Tests

- `npx vitest run savedWalk walkShelf walkKeeper walkList comingBack`: walks that go on after a reload, also several times.
- `npx playwright test saves`
