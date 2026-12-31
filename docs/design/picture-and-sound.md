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
- Twigs rustle by the way that a body goes along them (`BRUSH`): leaves rush softly, bare twigs tick.
- What is decided is plain code: which piece, which notes, which sound when, and every sample.
  Only `Instruments`, `MusicPlayer`, `Surroundings`, `Echo`, `Ambience` and `playFrom` know the browser, and their tests run with `tests/fakeAudio.ts`.
- Music and sounds follow the place where the ears are: the head of the player, or a camera on its flight.

### Shadows, mirror images and calm pictures

- The sun has two squares of shadows (`render/sunShadow.ts`): a small one of 52 m around the eyes, where every twig has its shadow, and a wide one of 172 m for all that lies beyond.
  Both share one picture of depths, one goes over into the other, and at the end of the wide one the shadows fade: nowhere is a line where they stop.
  Whatever three.js does not light asks `sunAt`, so nothing glitters in the shade.
  They lie around the ground in front of the eyes, however high up those are: at the height of a camera that hangs over the player the sun would move them ten metres aside.
- What need not be new in every picture takes turns (`render/upkeep.ts`): the shadows close by, those far away, and what the water mirrors.
  Each costs about as much as the picture itself, and pictures at an uneven pace look worse than fewer of them.
  A mirror image that still suits the eyes is left alone every other time.
- Trees near the player are there twice (`render/layers.ts`): as finely as eyes see them, and with all branches but few corners for the water and for shadows far away.
- What lies outside of the picture is still there for the sun and for the water, or its shadow would vanish as soon as somebody turns away from it.
  So trees, rocks and loose things have an order in their lists, and what nobody but the sun sees is in a layer of its own (`shade`): see *Speed* in [structure](structure.md).
- **The water mirrors the very forest that stands there.**
  The forest is drawn once more for eyes that are as far below the water as the real ones are above it (`render/stillMirror.ts`), at the level of the water ahead, and without the bed and what lies on it.
  The water has waves and steps, and the image may be a few pictures old. So its shader follows each mirrored ray to where it meets something (`stillAlong`): a small second picture says how far away things are.
  A trunk therefore stands on its own mirror image, also where the stream falls.
- Eyes below the water look through the banks, which have no underside, and see the sky there.
  So a ray first asks the height maps of the ground, the original one and what was dug or heaped up, whether it meets the bank beside the water (`toBank` in `render/waterSurface.ts`), and only a ray that goes over it looks for things in the image.
- Everybody gets this mirror image, with fewer pixels at lower quality and on phones, and walkers as well as a camera that flies.
  Somebody who walks used to see a cube of pictures instead, one side of it after the other, because that was thought to be less work for weak computers. Measured at low quality with a processor four times slower, it was more.
- What the image leaves out is a matter of its parts (`render/mirrorPass.ts`).
  `hiddenInMirror` hides whole objects, and `mirrored` tells a part that wants to show less: the closest boulders are as fine as ever and all others coarse, no fallen wood is further away than 80 m, and what the player carries is not there, because the player is not there either.
- Waves that are too small for the picture smear the mirror image, far up and down and little to the sides, as on real water.
  Without that they would tear it into dots, which flash as soon as the eyes move.
- **While a camera flies, each picture keeps something of the last ones** (`render/steadier.ts`), and so does every mirror image.
  Leaves and twigs are smaller than a pixel: which of them a pixel meets changes with every picture, and the whole forest would flicker.
  Every place is looked up where it was in the last picture, and four fifths of the colour there stay.
  Only what can still be true is kept: the same thing has to be in front, it has to be solid, and its colour has to lie among those around it now.
  Whoever walks gets none of this: at that pace the forest is calm enough, and every picture is as sharp as it can be.
- Whatever one can see through is drawn with `SEE_THROUGH` (`render/seeThrough.ts`).
  It adds to the last number of the picture how much it covers, and what works on the finished picture asks `solidIn`: no shade of the ground on a raindrop, and no memory for what was somewhere else a picture ago.
- The map of the moving water covers 96 m of the stream.
  It fades toward both ends, and for a camera that looks along the stream from above it lies further ahead.
  Written and drawn is only what may be in the picture, in blocks of two metres (`render/seenWater.ts`), 30 times a second, and at once when somebody turns to water that they have not seen for a while.
- The mist gets thinner for eyes high above the ground (`render/mist.ts`), and more so for the [view from above](lookout.md): all that it shows lies below the mist.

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
| Below a camera that flies the water changes its colour at once, shines and blinks | Its mirror image was a cube made around a place far behind; now it is one for this very picture |
| Trees in the water bend like bananas, or do not stand where they grow | A cube knows directions, but not how far away things are. The image of `stillMirror.ts` does, and the ray of every pixel is followed to what it meets |
| Eyes close to the water, or in front of a step, see white water below dark banks | The camera of the image was above the plane where its picture begins, and then what is far away hides what is near. It always stays below that plane (`UNDER`), and water as high as the eyes does not count for its level |
| White flecks with hard edges on waves below steep banks | There the image shows the sky, through earth that has no underside. The ray meets the height map of the ground before it looks into the image |
| Water in a hole that somebody dug shows trees right up to its far edge, instead of the earth there | It lies below the original ground, and that alone was asked. What was dug counts as well (`dugAbout`) |
| A stone in the hand hovers over the water, held by nobody | The body is not in the mirror image, so what hangs in its hands is left out as well (`Hands.aloft`). What a hand only reaches for stays: it still lies there |
| Water far away gets dark at the horizon | Above it the image was empty, and the smear of the waves took that black in. Now it has the colour of the mist there |
| The water looks painted with a broad brush, always in the same direction | The waves of the ripples ran mostly one way. A tile of its own (`core/rippleTile.ts`) has as many in every direction, and knows how steep it is where it is seen smaller |
| All water pulses about every two thirds of a second | Two copies of the ripples take turns, and halfway both are there. They are weighted by sine and cosine, so that together they are as strong at every moment |
| Calm pictures drag ghosts behind them: leaves in the air, a branch that has passed, black dots that grow | What is kept has to lie among the colours that are there now, and as near as before (`sameThing`). A browser test compares a picture that has come to rest with one that is made alone |
| Calm pictures are soft | The last picture is read as sharply as it was drawn (Catmull and Rom), and not more than four fifths of it stay: with 0.88 the bark was visibly softer |
| Leaves that are blended instead of cut out would be calm by themselves | Tried: 20 ms more for a picture at 3840 × 2160 |
| The mirror image and the calm pictures take graphics memory | At 3840 × 2160 the mirror image takes about 90 MB, on a phone 12 MB and on a tablet 18 MB, whichever way it is held. The calm pictures take 130 MB, but only while the camera flies: then they are given back |
| Drawing the forest twice halves the picture rate | The image is renewed in every other picture at most, and in every fourth while the eyes rest. It has its own coarse trees and boulders, two samples for a pixel instead of four, and no pixels above the horizon, where there is no water |
| One pixel that is not a number makes a whole pond black or white: the mirror image is blurred, and the blur spreads it | At the edge of a thing the distance for the mist was guessed beyond the thing and fell below zero. It is taken where the thing covers the pixel (`withinTriangle`), and the water never lets it be negative |
| Waves in the picture of the water jump whenever its map moves on | The map keeps what it knew of the columns that stay (`shift`), and its last rows are faded out |
| Water that rose or dried while nobody looked is still in the map as it was | The map remembers for each column what it holds, and a block counts as in the picture if there is water in it now or was then. `tests/seenWater.test.ts` compares with a map that is always written as a whole |
| Shadows end a few steps ahead, and spring up as one walks or flies on | The wide square goes on to where the mist takes them. It is drawn anew after five metres, and moves in whole pixels, or all edges would crawl |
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
| Noises fill the memory: every grain had a length of its own, was a new one, and was kept for ever, 400 MB after an hour in the leaves | Lengths are rounded (`GRAIN_STEP`), so that there are a few dozen of them. A test walks for a long time and counts |
| Making a sound holds up the picture | Every sound is made in a few milliseconds when it is first needed, and a few of each kind are kept. Only one murmur begins at a time, and a bar is composed so early that its plucked notes are made one by one |
| Plucked notes in all keys fill the memory of a phone | They are made at 24 kHz, and only the last 32 are remembered |

## Tests

- `npx vitest run album portraitPose quality screenFit environment seasonsTurn skyShade sunShadow stillMirror mirrorPass mirrorParts steadier rippleTile upkeep viewParts particles noiseTile edges seenWater bodyInView`
- `npx playwright test stream`: the water below a steep bank shows its earth, and so does the water in a pool that somebody dug.
- What a shader works out with single numbers can be tested without a graphics card: `tests/shaderFunctions.ts` runs its functions in the page.
- `npx vitest run music regions instruments timbres ambience surroundings foley stepSurfaces grains eventSounds birdsong concert hearing audio`
- `npx playwright test settings`: all looks.
- `npx playwright test backpack`: the pictures of things.
