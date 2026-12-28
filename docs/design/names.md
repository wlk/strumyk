# Names and looks of players

`player/look.ts` turns a name into a look, `game/nameTags.ts` says which names are shown.

## Rules

- **Names and looks.**
  A name is a setting, so it stays with the browser and not with a walk or a room.
  It is the only free text that one player shows to another: `cleanName` (`config/playerName.ts`) lets through letters and digits of any writing, each with two marks at most, and a few signs, 20 in all.
  Nothing that could be markup, invisible or turn the writing round.
  Only exactly such a name is believed from others (`isPlayerName`), and it reaches the page as text alone (`ui/nameTags.ts`).
  Names need not differ: two Annas are two Annas.
- What a walker looks like follows from their name (`player/look.ts`), and nothing of it is sent.
  In a room, the lowest number keeps the jacket and the hat of their name and whoever has the same takes the next free one, so with eight jackets and five hats four walkers are always told apart, and every computer comes to the same result.
  A jacket and a hat can change when somebody comes or goes, a face never does.
  How they dress for the weather is a rule of [the body](body.md): the colours stay, and the look only says who feels the cold more than others.
  New things are drawn from the name last, or everybody would get other clothes.
  The name is told when a room is entered, to each newcomer by all who are there, and whenever it changes.
- Names over heads are page elements above the picture (`game/nameTags.ts` says which, `ui/nameTags.ts` shows them): sharp at every resolution, and nothing to keep on the graphics card.
  They fade with distance and where the mist ends, and the ground hides them.
  Trees and boulders do not: a name behind a trunk is still read.

## Risks

| Risk | Answer |
| --- | --- |
| A name is text from a stranger: markup, signs that hide or turn the writing, a name as long as the screen | One rule for what a name is, applied to what is typed, stored, in the address and heard from others; shown as text, in one line, cut off with dots |
| Somebody changes their name without end, and all change jackets | A name costs four times a step (`shared/hearing.ts`); looks are worked out again only when a name or the room changes |
| Two walkers look alike | Jackets and hats are given out by number inside a room, from what everybody knows anyway; no message could disagree with it. Faces are not: somebody whose skin and hair change on the way would be worse than two with the same |
| Somebody takes the name of another, and with a lower number their jacket too | Accepted: names need not differ, and whoever is in a room was let in. The settings show the own name, and a password keeps strangers out |
| A walker who is not listened to any more still holds a jacket for the others | Accepted: on the computer that shut them out their jacket is free again, so one jacket can differ between computers until they leave |

## Tests

- `npx vitest run Name name look clothes`
