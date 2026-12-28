# Weather

What the sky does, by itself and when the player asks for it.

## Rules

- Season and weather are settings.
  `targetEnvironment` turns them into numbers (`EnvironmentState`), and everything in the forest follows those.
- A walk begins with the weather of the settings and keeps it for four minutes.
  After that the weather changes by itself (`game/systems/skies.ts`), until somebody chooses another one: that stays for four minutes again.
- What follows what stands in `config/spells.ts`, with what each season likes and how long everything stays.
  Clouds gather before anything falls out of them, a shower is over within four or five minutes, and after most of them the sun comes out or mist rises.
  Late autumn stays as misty as in the photos.
- Weather that comes by itself takes about a minute (`Environment.drift`).
  Chosen in the settings it is there within seconds (`Environment.configure`), because the player waits for it.
  That is also true for the weather that is just coming up: no setting is different then, so whoever hears of the choice calls `Skies.choose`.
  Wind and stream answer to their sliders at once, and a shower that is on its way stays as slow as it was.
- The stream follows the rain: it swells within a minute or two, and runs brown as long as water comes down from the slopes (`Rainwater.runoff`).
  Puddles fill and seep away ([water](water.md)).
- The weather in the settings panel and the music are those of the moment.
  What is saved is the weather that somebody chose, never one that came by itself: the next walk begins with it (`before` in `shell/choices.ts`).
  Only a weather or its strength can be chosen as weather.
  Somebody who changes the wind, the stream or the season during a shower has not chosen the shower, also when the season makes snow of it, and neither has somebody who opens, enters or leaves a room.
  Whoever wants no more changes keeps the weather that is coming up, and it goes on coming as slowly as it was.
- The strength of a shower is nobody's either: another weather that the player picks during it is as strong as they like it.
- In a room everybody is told two things with every change (`RoomClimate`, and `begins` of the message): whether somebody chose the weather that is there now, and whether it is the weather that begins.
  Nobody works that out by comparing: a season that turns rain into snow looks like a choice, and the wind that somebody moves just as another weather is on its way looks like one, too.
- The season never changes by itself.
- In a room all have one weather ([rooms](rooms.md)).
  The player with the lowest number decides when it changes, which nearly always is the one who has been there longest; each of the others waits 20 seconds longer.

## Risks

| Risk | Answer |
| --- | --- |
| Changing weather is restless, and the walk is no longer calm | Every spell lasts minutes, the change itself takes a minute, nothing is announced, and there are neither storms nor thunder |
| Somebody wants the look of the photos, or takes pictures | A check box in the settings, `weatherChanges=false` in the address. Browser tests always use it |
| A change of the volume in the middle of a shower makes the rain come at once | `configure` is called for every setting: `Environment` and `Skies` compare whether the weather is another one |
| The weather of a shower is saved, and the next walk begins in the rain | The weather that was chosen is kept beside the one that is in force, alone and in a room (`followSky` and `followRoom` in `shell/choices.ts`). The players of the tests go by the same choices, so tests of rooms can ask what each browser would save |
| Somebody presses the key for another weather during heavy showers, and has heavy weather for ever | The strength goes back to what they like (`withStrength`) |
| Whoever enters a room during a heavy shower has heavy weather for ever | How strong somebody likes the weather comes from their own choices only: a weather that they find is followed, not chosen (`Skies.follow`) |
| Every walk has the same showers at the same time | What comes next follows from where the player stands, to the millimetre, and from the time. A test gets the same every time |
| Several players change the weather at once, or nobody does because the first one looks at another tab | They take turns, 20 seconds apart. Who hears of a change waits as long as such a weather can last. All changes come in one order from the relay |
| Rain is counted in steps, and a hidden tab takes none: its player would come back to a clear stream and dry holes, and stay behind for minutes | What was missed is caught up by the clock (`Rainwater.passes`), before the weather changes for them, before they answer somebody, and when they come back. Alone it waits for them like all else |
| The light of the sky is made anew four times a second for minutes | Only when the sky has changed by a hundredth, which is once every few seconds |
| Rain swells the stream for minutes and keeps all its water awake | Measured: a step costs the same in mist, during a shower and after it |

## Tests

- `npx vitest run spells skies choices environment rainwater`
- `npx playwright test weather settings`
