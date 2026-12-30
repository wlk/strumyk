# Loading

From `opening.ts` until the mist opens.

## Rules

- The first pictures are drawn behind the loading screen, because the graphics card builds its programs then.
  The page makes one piece of all that surrounds the player, asks for the programs of everything (`askForPrograms` in `gameView.ts`), and makes the rest while the graphics card builds them.
  Also those of animals and things that are not there yet, or the picture would stop when the first of them comes.
  A material without any mesh at the start gets a stand-in (`standIn` in `render/geometry.ts`), as mud and the walls of the canyon have.
- The loading screen is not drawn by the game.
  Growing the forest blocks the page for up to three seconds at a time, so nothing that needs JavaScript can move then.
  The seasons are ready pictures from one place, and the browser gets their whole year at once as animations of opacity and size, which it plays without the page (`ui/loading.ts`).
- `opening.ts` is the small start of the page: it shows the loading screen, and only then asks for the game with its physics engine, several megabytes.
  It must not import anything that brings in three.js, Rapier or `game/`.
- The pictures of all surfaces are loaded and unpacked by a worker (`render/surfaceBench.ts`) while the page stands still.
  Browsers start a worker only while the page is free, so `opening.ts` sets it up.
  The order goes out in `main.ts`: any earlier, and the pictures would hold up the game on its way through the network.
- What the graphics card has got the page lets go: the surfaces are 189 MB on *high*.
  After a change of the quality, or when the card was taken away, they are loaded again.
  That may also happen before the first picture is there: `Picture` begins again then.

## Risks

| Risk | Answer |
| --- | --- |
| While the page stands still, Firefox and Safari hold back every request of a worker, and Chrome its first drawing | The worker asks for all files at once, and draws a single pixel before anything else |
| A worker is refused by the browser, does not start, or breaks down | `SurfaceBench` has the page do the same work. It takes a little longer, and what is wrong is told by the page |
| A phone takes the graphics card away while the game loads in the background, and gives it back empty: the ground stays black | Whatever was built before that is built again (`make` in `game/shell/picture.ts`) |
| Unpacking all pictures at once fills 240 MB, and phones close such pages | Six surfaces at a time |

## Tests

- `npx vitest run smallStart surfaceBench surfaces version`
- `npx playwright test loading`
- `npm run test:built`: the built game starts in every engine.
