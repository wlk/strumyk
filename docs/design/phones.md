# Phones and tablets

How the code for touch is divided stands in [CLAUDE.md](../../CLAUDE.md).

## Risks

| Risk | Answer |
| --- | --- |
| A finger is lost, for example behind a panel or a phone call, and the player walks on | Losing the window, opening a panel and changing the device all end in `TouchControls.release()` |
| Phones cannot filter 32-bit textures: shore and dug ground show the cells | `smoothTexel` does it in the shader where the graphics card does not |
| Phones take the graphics card away from pages in the background | The picture is built again, the simulation is not touched |
| Every new surface takes graphics memory, and phones close pages that take too much | Phones and tablets load the colours of all surfaces at 768 pixels at most and their relief at 512; `tests/quality.test.ts` adds them up |
| Few but dense pixels on phones: *low* was a blur of 590 × 270 | Least number of pixels per quality, fewer again if that makes a slow phone faster |
| A small lying screen has no room for one more button: the slots reach nearly as far as the thumb | Sitting down has its place beside the others there, and below them on an upright screen, where the thumb that walks is beside them; a test shows all buttons and slots at once and looks for overlaps |
| Upright phones show a narrow slit of the forest | The vertical angle of view grows until 50 degrees fit across, up to a limit |

## Tests

- `npx vitest run touch screenFit quality`
- `npx playwright test phone --project=iphone-safari`, or `android-chrome`, `android-firefox`: walking and looking with two thumbs, all buttons, panels, layout on every screen, loss of the graphics card, missing texture filtering, keyboard and fingers in turn.
