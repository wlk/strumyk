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
  Somebody who changes the wind, the stream or the season during a shower has not chosen the shower, and neither has somebody who opens, enters or leaves a room: whoever comes in is told whether the weather came by itself (`Snapshot.byItself`).
  Whoever wants no more changes keeps the weather that is coming up, and it goes on coming as slowly as it was.
- The season never changes by itself.
- In a room all have one weather ([rooms](rooms.md)).
  The player who has been there longest decides when it changes; each of the others waits 20 seconds longer.

## Risks

| Risk | Answer |
| --- | --- |
| Changing weather is restless, and the walk is no longer calm | Every spell lasts minutes, the change itself takes a minute, nothing is announced, and there are neither storms nor thunder |
| Somebody wants the look of the photos, or takes pictures | A check box in the settings, `weatherChanges=false` in the address. Browser tests always use it |
| A change of the volume in the middle of a shower makes the rain come at once | `configure` is called for every setting: `Environment` and `Skies` compare whether the weather is another one |
| The weather of a shower is saved, and the next walk begins in the rain | The weather that was chosen is kept beside the one that is in force, alone and in a room (`followSky` and `followRoom` in `shell/choices.ts`) |
| Whoever enters a room during a heavy shower has heavy weather for ever | How strong somebody likes the weather comes from their own choices only: a weather that they find is followed, not chosen (`Skies.follow`) |
| Every walk has the same showers at the same time | What comes next follows from where the player stands, to the millimetre, and from the time. A test gets the same every time |
| Several players change the weather at once, or nobody does because the first one looks at another tab | They take turns, 20 seconds apart. Who hears of a change waits as long as such a weather can last. All changes come in one order from the relay |
| The light of the sky is made anew four times a second for minutes | Only when the sky has changed by a hundredth, which is once every few seconds |
| Rain swells the stream for minutes and keeps all its water awake | Measured: a step costs the same in mist, during a shower and after it |

## Tests

- `npx vitest run spells skies choices environment rainwater`
- `npx playwright test weather settings`
