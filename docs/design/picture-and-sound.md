# Picture and sound

What belongs to one topic is told there.
Here is what concerns the whole picture and all sound.

## Rules

- The bar at the bottom and the backpack show the very things that are in them, not signs for their kind: `render/portraits.ts` takes a picture of each, once, from the shapes and materials of the forest (`itemGeometry`, `lookOf`).
  So a new kind of thing needs no drawing, only a line in `POSES` (`render/portraitPose.ts`) that says how it is held before the camera.
  All pictures have the same light, whatever the weather was when the thing was picked up.
- Short sounds have a limit of their own (`SOUNDS` in `audio/ambience.ts`), whoever caused them.
  What one player may send was enough for thousands of sounds in one step, and 7500 pieces of breaking ice stood for four seconds.

## Risks

| Risk | Answer |
| --- | --- |
| LOD change loses snow or shake | State is keyed by tree id, not by instance slot |
| Thin twigs shimmer in fog | Minimum pixel width in the vertex shader plus alpha to coverage |
| Double tone mapping | Scene renders to a half-float target, one final pass converts |
| The walk stops when the first thing is picked up, because the graphics card gets new shaders | The pictures use the same lights and kinds of meshes as the forest, and so the same shaders. The few others are rehearsed behind the loading screen |
| Reading a picture back makes the processor wait for the graphics card | It is read when it is ready (`readRenderTargetPixelsAsync`), one thing at a time; the slot is empty for that moment |
| The graphics card is taken away, and the bar is empty | The pictures are kept outside of it, in `Album`. One that got lost on the way is taken by the next view |
| Whatever is set for a picture stays in the forest: everything dry, or twigs of the wrong thickness | `withShared` gives the values back, also after an error |
| Thin twigs are pale in the picture of a branch | They fade in the forest to stand for less than a pixel; in a picture that fades twice, so there they keep their true width (`ALONE`) |
| Sound starts late when the main thread is busy | Fades are part of the samples; bubbles are planned 0.3 s ahead |

## Tests

- `npx vitest run album portraitPose quality screenFit environment seasonsTurn skyShade viewParts particles noiseTile grains music eventSounds`
- `npx playwright test settings`: all looks.
- `npx playwright test backpack`: the pictures of things.
