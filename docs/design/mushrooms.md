# Mushrooms

Where they grow is in `world/mushrooms`, what they look like in `render/mushrooms`.

## Rules

- Mushrooms are scenery: they hold no water back, nobody picks them, and nothing about them is saved or sent.
  `world/mushrooms` lists every place where one can come up, with a rank.
  The season only says how many of each kind are up (`EnvironmentState.mushrooms`, table in `config/mushrooms.ts`), so they grow and shrink while the season changes, and everybody in a room sees the same ones.
  They are no part of the layout: changing them ends no saved walk.
  The places from photos keep the bracket fungi that `world/spots/brackets.ts` gives them, and no mushrooms are added there.
- Each mushroom has a shape of its own, worked out from its seed (`render/mushrooms/models.ts`, measures of real ones).
  The hoofs of the tinder fungus follow the photos of a fallen beech.

## Risks

| Risk | Answer |
| --- | --- |
| Mushrooms stand in trunks, under boulders, in the water or below the leaves | Every place is checked against all that lies or stands there; stems reach into the ground, and the caps are lifted with the depth of the leaves |
| The forest looks like a mushroom farm | Families are counted per 100 metres and per 10 metres in a test, for every season |
| Shaping mushrooms makes the picture stutter | One at a time, and joined in portions: less than 1 ms each. One draw call per 16 metres |

## Tests

- `npx vitest run mushroom`: where they grow, their season, their shapes.
- `npx playwright test mushrooms`
