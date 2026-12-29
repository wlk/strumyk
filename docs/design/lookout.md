# The view from above

Whoever sits and does nothing is seen from above after a while, with all that they have changed around them.
`game/lookout` chooses the place of the camera and moves it, `game/shell/lookout.ts` puts it on the page, `render/selfView.ts` draws the player from outside.

## Rules

- **When.** After 15 seconds on a seat without a key, a button, a finger or a look around (`BirdsEye`).
  Everything else that waits for somebody who sits still goes on: animals come closer, and the walk is not paused.
- **The way back.** Any key, click, tap or button of a controller, and it does nothing else (`onAnyKey`, shared with the flight over the forest).
  Escape and a lost mouse count as well: they open no settings.
  "Nothing else" includes what belongs to the same press: letting go of the key, the click after a tap, and a stick that is still pushed.
  Moving the mouse does not count, or a trembling table would end it.
  The camera also comes back by itself when the player has to stand up or a panel opens.
- **It is gentle.** The camera follows its goal on a spring, up in about eight seconds and back in less than three, also when it turns back halfway.
  Up there it swings slowly from side to side, no further than there is room.
- **The place is looked for** with rays, a few in every step from the ninth second on (`SpotSearch`): nothing solid near the camera, a free way up, nothing before the player, little before the ground, and as few turns as possible away from where they look.
  Under a roof there is no such place, and the view stays as it is.
- **All that was changed is in the picture** (`worksAround`): soil dug or heaped, mud, wood that stands, stones of a cheat, and heaps of rocks that lie far from where they grew.
  The camera is as far away as that needs, between 8 and 20 metres, and the player stays in the picture.
- **The player is seen whole.** The body that players see of themselves has no head, because the camera sits in it.
  While the camera is less than 36 cm above the eyes that body is shown, and from there on the other one, which is made like those of the others (`WholeBody`).
  Whoever looks down at their lap is made to look up first, so the change happens outside of the picture.
- **Leaves make way** (`render/crownGap.ts`): in a cone from the camera to what it looks at they vanish one by one, and come back.
  Their shadows stay, so the light on the ground does not change.
- The player is where they were: the simulation, the others in a room and the saved walk know nothing of this.
  Only the ears go along with the camera.

## Risks

| Risk | Answer |
| --- | --- |
| A trunk or a wall right before the camera, or the player behind one | Rays decide, not a rule about distances; `tests/lookout.test.ts` tries real seats in five parts of the forest |
| Figure and faces are not there yet when the camera rises | They are made from the fifth second of sitting on, a little per picture as for others in a room, and the camera waits for them (`ready`) |
| A click that ends it also digs or throws, a tap on the place of a hidden button presses it, `Tab` moves the focus | Browsers tell everything twice: for the same press `onAnyKey` keeps back mouse, touch and click as well. Only a click that a button has made of a key goes through (`detail` 0). A finger that is lifted is never counted, so there `detail` says nothing: the settings once opened below such a tap |
| Two thumbs come down at once, and the first is lifted on a hidden button after the second has been let through | `onAnyKey` remembers every finger that is kept back, by its `pointerId` |
| The screen goes dark while somebody looks on, or stays on all night because somebody has gone away | It is kept on, but for no longer than ten minutes (`FORGOTTEN`) |
| Stones that have rolled down the stream by themselves look like works, and the camera hangs too high | Only heaps of at least four count |
| The search takes long on a phone | It is a generator: one place in every step, 0.05 to 0.3 ms on a fast computer |

## Tests

- `npx vitest run lookout birdsEye`: places, what was changed, times, and a way without jumps.
- `npx playwright test lookout`, and `sits down` in `e2e/phone.spec.ts`.
