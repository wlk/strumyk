# Loading

From `opening.ts` until the mist opens.

## Rules

- The first pictures are drawn behind the loading screen, because the graphics card builds its programs then.
- The loading screen is not drawn by the game.
  Growing the forest blocks the page for up to three seconds at a time, so nothing that needs JavaScript can move then.
  The seasons are ready pictures from one place, and the browser gets their whole year at once as animations of opacity and size, which it plays without the page (`ui/loading.ts`).
- `opening.ts` is the small start of the page: it shows the loading screen, and only then asks for the game with its physics engine, several megabytes.
  It must not import anything that brings in three.js, Rapier or `game/`.

## Tests

- `npx vitest run opening version`
- `npx playwright test loading`
- `npm run test:built`: the built game starts in every engine.
