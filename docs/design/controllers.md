# Controllers

Xbox and similar controllers, and the Steam Controller of 2015.

## Rules

- **Controllers.**
  `ui/controllers.ts` asks the browser for them, once per picture.
  Every kind becomes the same `PadState` (`player/standardPad.ts`, `player/steamController.ts`), all of them together act as one, and `player/padControls.ts` decides what a button does.
  It ends in the same actions as keys and touch.

## Risks

| Risk | Answer |
| --- | --- |
| A controller loses its connection while a throw is charged, and the rock flies | A controller that is gone has not let go: everything is cancelled, nothing is released |
| One controller appears twice, for example through Steam, and every button acts twice | All controllers are merged into one state first; a press counts when that state changes |
| Controllers unknown to the browser have their triggers where others have a stick, and the view turns for ever | Only the standard layout is used; for others there is a message |
| A button that closes a panel also acts in the forest | Only new presses count, and what is held stays held across the change |
| Browsers do not see a Steam Controller | It is read through WebHID after one click. The page tells it to stop being mouse and keyboard, and to be them again when it loses the focus |
| The receiver of a Steam Controller refuses orders while its radio is busy | Orders are repeated for a quarter of a second, and those out of date are dropped |
| The screen goes dark in the middle of a walk, because nobody touches mouse or keyboard | The page keeps it on until the controller has not been used for three minutes |

## Tests

- `npx vitest run pad steam trackball panelFocus`
- `npx playwright test controller`: an Xbox controller through a replaced `navigator.getGamepads`, a Steam Controller through a replaced `navigator.hid` with reports in the format of a real one.
  Neither shows how a real one feels: try that by hand.
