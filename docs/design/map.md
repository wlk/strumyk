# The map

The round map in the corner, and what is found on the way.

## Rules

- The map is painted from `terrainHeight` in tiles of 16 metres, a few per frame where the player comes along, so a longer stream costs nothing at the start.
  A new place on the map is one row in `world/landmarks.ts`; a test checks that something of its kind really is there.
  Those in `ROWS` are found by their distance from the stream, those in `ON_LAND` by plain x and z.
  The map shows the original land, not what the player dug out or heaped up.

## Tests

- `npx vitest run dial relief landmarks discoveries`
- `npx playwright test map`
