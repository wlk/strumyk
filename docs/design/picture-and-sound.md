# Picture and sound

What belongs to one topic is told there.
Here is what concerns the whole picture and all sound.

## Rules

- The bar at the bottom and the backpack show the very things that are in them, not signs for their kind: `render/portraits.ts` takes a picture of each, once, from the shapes and materials of the forest (`itemGeometry`, `lookOf`).
  So a new kind of thing needs no drawing, only a line in `POSES` (`render/portraitPose.ts`) that says how it is held before the camera.
  All pictures have the same light, whatever the weather was when the thing was picked up.
- What a shader could do costs time in every pixel of its material, also where it is never done.
  A loop that reads textures is the worst of it: one that only turned where prints are made every picture 2 ms longer at 3840 × 2160, with no print in sight.
  Write few turns out as calls, look first whether there is anything to do at all, and measure where the new thing is *not*.
- Short sounds have a limit of their own (`SOUNDS` in `audio/ambience.ts`), whoever caused them.
  What one player may send was enough for thousands of sounds in one step, and 7500 pieces of breaking ice stood for four seconds.
- What is decided is plain code: which piece, which notes, which sound when, and every sample.
  Only `Instruments`, `MusicPlayer`, `Surroundings`, `Echo`, `Ambience` and `playFrom` know the browser, and their tests run with `tests/fakeAudio.ts`.
- Music and sounds follow the place where the ears are: the head of the player, or a camera on its flight.

### Music

- A piece has three layers, in `audio/pieces.ts`.
  The season gives key, scale, chords and pace (`SEASON_SCORES`), the weather slows, darkens or thins it (`TINTS`), and the kind of land says who plays (`COLOURS`).
- The forest leaves the instruments to season and weather, because that is the music in which most walks begin.
- Every land has chords or a tune by somebody else than all other lands, and its tune comes right after the first chord: one hears within two bars where one is.
- The key of a land lies at most one fifth from that of the forest, so the pieces on both sides of a border share at least six of their seven notes.
- There is no beat, no drum and hardly more than a note a second.
  A piece goes on in sections of one to two minutes with one tune each, which comes back a little changed (`audio/composer.ts`).
- After a section it breathes for 8 to 19 seconds.
  That is long enough to hear the forest, and too short to think that the music has stopped.
- A new kind of land counts only after 7 m and 6 s in it, or after 30 s for somebody who stands there, and none gives way in its first 45 s (`Whereabouts` in `audio/regions.ts`).
  A camera flies over a whole land in ten seconds, and the music must not follow each of them.
- Whoever changes season or weather hears it at once.
  When only the land has changed, or the weather by itself, the old piece finishes its bar and fades for ten seconds.

### Sounds

- What goes on all the time is a line in `MURMURS`, what happens now and then a line in `HAPPENINGS`, and what that sounds like a function in `FOLEY`, all in `audio/surroundings/`.
- Their rules read numbers, never the name of a season or a place: leaves on the trees, wetness, ice, the wind of this moment, and what the land is like (`landAt`).
- Leaves, twigs, grass and trunks follow the same gust.
- Rare sounds are rare: a twig cracks far away every few minutes, and creaking trunks, nuts, sliding snow and singing ice come at most two or three times a minute.
- A murmur that nobody hears does not play, and its nodes are taken away after three seconds.
- Rock walls throw back single sounds, not murmurs, which would only get louder.
  The echo is connected only where such walls stand.
- Loops have no seam and no moment that stands out, or one would hear it come round.
- Steps sound like the ground only where few leaves lie on it (`groundKindAt` in `world/underfoot.ts`).
- **The ears open while somebody sits still** (`audio/hearing.ts`).
  `AmbienceState.stillness` is the only thing that the sounds are told of it: the stream fades less with the distance, every voice and every single sound reaches twice as far, there is more of a light wind in the crowns, and the music steps back to a good half of the volume that the player has set.
  Everything changes slowly, and nothing gets loud: what is heard then was there before, and a gust is no louder than on the way.

## Risks

| Risk | Answer |
| --- | --- |
| LOD change loses snow or shake | State is keyed by tree id, not by instance slot |
| Thin twigs shimmer in fog | Minimum pixel width in the vertex shader plus alpha to coverage |
| Double tone mapping | Scene renders to a half-float target, one final pass converts |
| Differences of a few percent drown in the noise of the measurement | Draw a hundred pictures without waiting for the screen, and take turns between the old and the new text of the shader within one running page |
| The walk stops when the first thing is picked up, because the graphics card gets new shaders | The pictures use the same lights and kinds of meshes as the forest, and so the same shaders. The few others are rehearsed behind the loading screen |
| Reading a picture back makes the processor wait for the graphics card | It is read when it is ready (`readRenderTargetPixelsAsync`), one thing at a time; the slot is empty for that moment |
| The graphics card is taken away, and the bar is empty | The pictures are kept outside of it, in `Album`. One that got lost on the way is taken by the next view |
| Whatever is set for a picture stays in the forest: everything dry, or twigs of the wrong thickness | `withShared` gives the values back, also after an error |
| Thin twigs are pale in the picture of a branch | They fade in the forest to stand for less than a pixel; in a picture that fades twice, so there they keep their true width (`ALONE`) |
| Sound starts late when the main thread is busy | Fades are part of the samples; bubbles are planned 0.3 s ahead, and a bar of music that is late begins late as a whole |
| The music flickers for somebody who walks along a border | `Whereabouts` waits for some metres and seconds behind it, and keeps a land for a while |
| A piece that is still coming in goes on getting louder although the next one has begun | The old one is taken from where it is at that moment; before, a ramp that had begun ran to its end |
| Notes of old pieces go on unheard and use the processor | They are stopped when their piece has faded, and the nodes that it played through are disconnected |
| New instruments make some lands louder than others | Chords and drone have a factor for each land (`loud`); measured, all pieces of a season lie within a few decibels |
| Heavy rain hisses and covers everything | It is made of what it falls on, leaves, ground, water and hood, and is softer than before |
| Making a sound holds up the picture | Every sound is made in a few milliseconds when it is first needed, and a few of each kind are kept. Only one murmur begins at a time, and a bar is composed so early that its plucked notes are made one by one |
| Plucked notes in all keys fill the memory of a phone | They are made at 24 kHz, and only the last 32 are remembered |

## Tests

- `npx vitest run album portraitPose quality screenFit environment seasonsTurn skyShade viewParts particles noiseTile`
- `npx vitest run music regions instruments timbres ambience surroundings foley stepSurfaces grains eventSounds birdsong concert hearing audio`
- `npx playwright test settings`: all looks.
- `npx playwright test backpack`: the pictures of things.
