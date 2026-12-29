# Controllers

Xbox and similar controllers, and the Steam Controller of 2015.

## Rules

- **Controllers.**
  `ui/controllers.ts` asks the browser for them, once per picture.
  Every kind becomes the same `PadState` (`player/standardPad.ts`, `player/steamController.ts`), all of them together act as one, and `player/padControls.ts` decides what a button does.
  It ends in the same actions as keys and touch.
- **Sitting down is a click of the right stick**, or of the right pad of a Steam Controller: every kind has it, and nothing else used it.
  A thumb that looks around can press it by accident, so it does nothing where there is no seat, and any step undoes it.
- **The picture at the beginning.**
  Whoever begins a walk with a controller sees a drawing of it, with a few words for every button.
  `ui/padPictures.ts` has a drawing for each `PadKind` and the words, `ui/padChart.ts` puts them on the page, and `game/shell/introduction.ts` decides when.
  It comes once for each kind of controller and visit, with the first step into the forest, or with the first button if the controller is switched on later.
  Nobody has to close it: it goes when the player walks, looks around or uses anything, with whatever device, and by itself after a quarter of a minute.
  The help on the screen waits until then.

## Risks

| Risk | Answer |
| --- | --- |
| A controller loses its connection while a throw is charged, and the rock flies | A controller that is gone has not let go: everything is cancelled, nothing is released |
| One controller appears twice, for example through Steam, and every button acts twice | All controllers are merged into one state first; a press counts when that state changes |
| Controllers unknown to the browser have their triggers where others have a stick, and the view turns for ever | Only the standard layout is used; for others there is a message |
| A button that closes a panel also acts in the forest | Only new presses count, and what is held stays held across the change |
| A stick ends the flight or the view from above, and the player walks off the seat | A stick that was pushed then counts again after it has been let go (`leftOver`) |
| Browsers do not see a Steam Controller | It is read through WebHID after one click. The page tells it to stop being mouse and keyboard, and to be them again when it loses the focus |
| The receiver of a Steam Controller refuses orders while its radio is busy | Orders are repeated for a quarter of a second, and those out of date are dropped |
| Whoever walks on at once never sees the picture of the buttons | It stays for a second and a half, whatever the player does |
| A thumb that rests on the pad of a Steam Controller turns the view a little, and the picture goes before it was read | Only a clear turn counts |
| The first button is the one for the settings, and they cover the picture | What nobody could read comes again when the panel is closed |
| The picture hides the help from somebody who has no controller in the hands | It goes with its controller, and it never shows while the player touches the screen |
| Steam shows its controller a second time, as an Xbox controller, and the picture is the wrong one | A Steam Controller counts until it has rested for a second |
| The screen goes dark in the middle of a walk, because nobody touches mouse or keyboard | The page keeps it on until the controller has not been used for three minutes |

## Tests

- `npx vitest run pad steam trackball panelFocus introduction`: `tests/padPictures.test.ts` finds a button without words in the pictures, and lines that cross.
- `npx playwright test controller`: an Xbox controller through a replaced `navigator.getGamepads`, a Steam Controller through a replaced `navigator.hid` with reports in the format of a real one.
  Neither shows how a real one feels: try that by hand.
