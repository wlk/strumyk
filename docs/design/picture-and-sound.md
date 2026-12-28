# Picture and sound

What belongs to one topic is told there.
Here is what concerns the whole picture and all sound.

## Rules

- Short sounds have a limit of their own (`SOUNDS` in `audio/ambience.ts`), whoever caused them.
  What one player may send was enough for thousands of sounds in one step, and 7500 pieces of breaking ice stood for four seconds.
- **The ears open while somebody sits still** (`audio/hearing.ts`).
  `AmbienceState.stillness` is the only thing that the sound is told of it: the stream fades less with the distance, voices reach twice as far, there is more wind in the crowns, and the music steps back to a good half of the volume that the player has set.
  Everything changes slowly, and nothing gets loud: what is heard then was there before.

## Risks

| Risk | Answer |
| --- | --- |
| LOD change loses snow or shake | State is keyed by tree id, not by instance slot |
| Thin twigs shimmer in fog | Minimum pixel width in the vertex shader plus alpha to coverage |
| Double tone mapping | Scene renders to a half-float target, one final pass converts |
| Sound starts late when the main thread is busy | Fades are part of the samples; bubbles are planned 0.3 s ahead |

## Tests

- `npx vitest run quality screenFit environment seasonsTurn skyShade viewParts particles noiseTile grains music eventSounds hearing`
- `npx playwright test settings`: all looks.
