<img src="public/icon.svg" alt="" width="96" height="96">

# Strumyk

**Play it in the browser: <https://wlk.github.io/strumyk/>**

**Phones and tablets are supported:** open the same address in Safari, Chrome or Firefox and play with
[touch controls](#on-a-phone-or-tablet). There is nothing to install.

**So are controllers:** an Xbox controller works at once, a [Steam Controller](#steam-controller) after one click, in Chrome or Edge.

**Walk together:** up to four people share one forest, on any mix of computers, phones and tablets. Choose *Walk together* at
the start and send the address, or let the others scan it from your screen. They need no account and install nothing. You see
each other walk, carry, throw and dig, build one dam or one shelter with all hands, and there is one shovel for everybody.
[More about it](#walking-together).

[![CI](https://github.com/wlk/strumyk/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/wlk/strumyk/actions/workflows/ci.yml)

A first-person walk along a small forest stream, in the browser. The forest is modelled on photos of eleven real
places, above all a ravine with eroded banks and a flat floodplain with a winding, muddy stream. Around them the stream
runs 1.1 kilometres, from its source between mossy rocks through a canyon with cliffs to a small lake. You can pick
things up, throw them, shake trees, dig, build shelters from branches and mud, and dams that really hold back the water.

![The ruin of a water mill with its broken wheel beside the stream, under orange trees](docs/screenshots/mill.webp)

| ![A thin stream comes out between mossy boulders in a green hollow](docs/screenshots/source.webp) | ![Water falls between boulders into a pool, bare trees in the mist](docs/screenshots/cascades.webp) |
| --- | --- |
| The source in spring | The high fall of the cascades, late autumn |
| ![The stream leaves between two mossy walls of rock, orange trees at their foot](docs/screenshots/canyon.webp) | ![Seen from above, somebody sits on a boulder beside the stream, above them a dam of soil and rocks](docs/screenshots/from-above.webp) |
| The canyon in autumn | Resting beside a dam, seen from above |
| ![A dome of snowy sticks in a frozen pond while it snows](docs/screenshots/beaver-lodge.webp) | ![Water runs over a dam of gnawed sticks, orange trees behind it](docs/screenshots/beaver-dam.webp) |
| The beaver lodge in the snow | The beaver dam in autumn |
| ![A trodden path leads over a wooden footbridge, orange trees behind it in the mist](docs/screenshots/footbridge.webp) | ![A ruined tower deep in ivy, a fallen tree leans against it](docs/screenshots/tower.webp) |
| The footbridge in autumn | The ruins of a tower |
| ![A small fall between eroded banks in the mist](docs/screenshots/mist-falls.webp) | ![The same fall in winter, with ice and snow](docs/screenshots/winter-falls.webp) |
| A small fall, late autumn | The same place in winter |
| ![The stream winds through a misty forest](docs/screenshots/mist-floodplain.webp) | ![Two tents of sticks on a slope covered with leaves](docs/screenshots/shelter.webp) |
| The floodplain in the mist | The shelter of sticks |
| ![The stream winds through tall grass and yellow flowers](docs/screenshots/meadow.webp) | ![A row of rocks and soil across the stream, a shovel in the hands and the empty backpack below](docs/screenshots/dam.webp) |
| The meadow in summer | A dam of rocks and soil |

The hosted version needs the newest Chrome, Firefox or Safari, and on a computer a real graphics card. It downloads
about 9 MB.

Built with TypeScript, [three.js](https://threejs.org) and the [Rapier](https://rapier.rs) physics engine.

## Run it on your computer

You need the newest LTS version of [Node.js](https://nodejs.org) (26 at the moment, with npm 11) and the newest Chrome,
Firefox or Safari. With [nvm](https://github.com/nvm-sh/nvm), `nvm install` in this folder picks the right Node.js. Older
versions are not supported.

```sh
npm install
npm run dev
```

Open <http://localhost:5180>. The forest takes a few seconds to load, then the game asks
[how you want to walk](#beginning-a-walk). Choose *Walk alone* and walk with the keyboard. The same click lets you look
around with the mouse; `Esc` releases it and opens the settings.

The photos in `resources/` are **not** needed to run the game. They are only used to make the textures, and the
finished textures are already in `public/textures/`.

### Production build

```sh
npm run build     # type check, then writes dist/
npm run preview   # serves dist/ on http://localhost:5181
```

`dist/` is a plain static site. It works in any folder of a web server; opening `index.html` as a file does not work.

## Beginning a walk

When the forest has grown, you stand in it and the game asks how you want to walk. One click or tap chooses and begins:

- **Walk alone.** Your [saved walk](#saved-walks) goes on, or a new one begins. Others can still come later: open a
  room in the settings at any time.
- **Walk together.** A [room](#walking-together) is opened around your forest, and the settings open with its address,
  to copy or to scan. **Continue** begins the walk; the others can come while you already walk. If the rooms cannot be
  reached, the settings say so, and you walk alone. If a blocker of scripts or ads in your browser keeps the game from the
  address of the rooms, the game names that address: allow it and try again.
- **Watch the flyover.** A camera shows the forest from the lake up to the spring and back, round after round, see
  [What you can do](#what-you-can-do). When you end it, the game asks again.

With the keyboard, `Enter` takes the first one, and the arrow keys or `Tab` lead to the others. A controller moves and
presses as in the settings. The forest does not wait meanwhile: the stream runs and leaves fall.

Nothing is asked where the answer is known. An address with a room in it leads into that room; if you cannot come in, the
game says why before the walk begins, and you try again or walk alone. `?walk=alone`, `?walk=together` and `?walk=demo` in
the address choose in your place. A game that was built without rooms does not
offer to walk together: there the first way is called *Begin the walk*.
Whoever goes on with another [saved walk](#saved-walks), or begins a new one in the settings, walks alone in it at once.

## Controls

Everything can be played with the keyboard alone. The mouse makes looking around easier.

| Key | Action |
| --- | --- |
| `W` `A` `S` `D`, or `↑` `↓` | walk |
| Mouse, or `←` `→` `Page Up` `Page Down` | look around |
| `W` `W` | tap twice and keep holding: run |
| `Shift` | hold to walk slowly |
| `Ctrl` or `C` | hold to crouch, also to get below fallen trunks |
| `Space` | jump, or climb onto a trunk in front of you |
| `Z` | sit down on a trunk, a log, a stump or a boulder; `Z` again, or any step, and you stand up |
| `E` | pick up, take the shovel, shake a tree; hold to drag a branch, release to leave it |
| `F` or left button | tap to hit with the thing in your hand, hold and release to throw it; with the shovel: dig (hold to keep digging); with empty hands: the same as `X` |
| `X` | tap to kick, also with something in your hands; hold in front of a rock to push it, and walk back to pull it |
| `G` or right button | put down, crouching: exactly where you look; with the shovel: heap up soil, also on wood, stones and mud |
| `V` | stand the stick in your hand up in the soil, or lean the branch that you drag on what you look at |
| `Q` | put down, also the shovel |
| `R` | put the thing in your hand into the backpack |
| `1` to `8` | take from that backpack slot, press again to put it back |
| `I` | open or close the backpack |
| `N` / `B` | next season / next weather |
| `/` | [cheats](#cheats): a line to type a command into |
| `Tab`, `M` or `Esc` | settings |

Settings, backpack and cheats close with the key that opened them, with `Esc`, or with a click or tap on the forest beside
them, and the walk goes on.

If the browser does not allow the mouse to be captured, drag with the left button to look around.

### On a phone or tablet

The controls on the screen appear by themselves on a touch screen. On a tablet with a keyboard, the last thing you used
counts: a key hides them, a touch brings them back.

| Touch | Action |
| --- | --- |
| Left side of the screen | put the thumb down anywhere and pull: a little to walk slowly, further to walk, far ahead to run |
| Rest of the screen | drag to look around |
| **Jump**, **Climb** | jump, or climb onto the trunk in front of you |
| **Crouch** | crouch, tap again to stand up |
| **Sit down**, **Stand up** | when there is something to sit on in front of you |
| **Pick up**, **Take**, **Shake**, **Collect** | what you can do with the thing in the middle of the picture |
| **Hold to drag** | a branch comes along until you let go; move the thumb to look around while you do |
| **Hit / throw** | tap to hit, hold and let go to throw |
| **Prop up** | stand the stick in your hand up, or lean the branch that you drag on what you look at: tap with the other hand |
| **Dig**, **Heap up**, **Plaster** | with the shovel; hold **Dig** to keep digging, and move the thumb to look around while you do |
| **Kick** | when ice, a tree, a loose thing or fallen leaves are in reach of your boots, also with something in your hands |
| **Kick / push** | in front of a rock: tap to kick it, hold to push it; move the thumb to look where it should go, walk back to pull it |
| **Put down**, **Put away** | lay the thing in your hand down (crouching: exactly where you look), or put it into the backpack |
| Slot at the bottom | tap to take from the backpack, tap again to put it back. Only slots in use are shown |
| Buttons in the upper left corner | settings, backpack, full screen |

The game works upright and lying; lying shows more of the forest. For the whole screen:

- **Android, iPad:** the full screen button in the corner.
- **iPhone:** Safari has no full screen for web pages. Choose *Share*, then *Add to Home Screen*, and start the game
  from there.

Phones and tablets start with *Picture quality* low. If the picture is still too slow, the game draws fewer pixels by
itself. Recent devices may manage *medium*. The sound stops when you switch to another app or tab.

### With a controller

Plug in an **Xbox controller**, or connect it by Bluetooth, and press any button. The help on the screen then names the
buttons of the controller. The last thing you used counts: a key or a touch brings the other help back. Everything works
from the controller alone, also the settings and the backpack; only typing a name needs a keyboard.

When the walk begins, a picture of the controller says what each button does. It goes away as soon as you walk, look
around or use something. The settings have the same list.

Which controller works depends on the browser:

| Browser | Xbox and similar controllers | Steam Controller (2015) |
| --- | --- | --- |
| Chrome, Edge on a computer | yes | yes, after [connecting it](#steam-controller) |
| Firefox | yes | no |
| Safari | yes | no |
| Browsers on phones and tablets | yes | no |

Firefox and Safari have no [WebHID](https://developer.mozilla.org/en-US/docs/Web/API/WebHID_API), the only way for a web
page to reach a Steam Controller. The button for connecting it is missing there, and the settings say why.

| Xbox controller | Steam Controller | Action |
| --- | --- | --- |
| Left stick | stick | walk, only a little to walk slowly |
| `LB`, or click the left stick | the same, or left grip | run: hold the button, or click once and keep the stick ahead |
| Right stick | right pad | look around; the pad rolls on after a flick, like a ball |
| `A` | `A`, or right grip | jump, or climb onto a trunk in front of you |
| `B` | `B` | crouch, again to stand up |
| click the right stick | click the right pad | sit down on what is in front of you, again to stand up |
| `X` | `X` | pick up, take the shovel, shake a tree; hold to drag a branch |
| `RT` | right trigger | tap to hit, hold and release to throw; with the shovel: dig; with empty hands: the same as `RB` |
| `LT` | left trigger | put down, crouching: exactly where you look; with the shovel: heap up soil, also on wood, stones and mud |
| `RB` | `RB` | tap to kick, also with something in your hands; hold in front of a rock to push it, and walk back to pull it |
| `Y` | `Y` | put the thing in your hand into the backpack |
| D-pad `←` `→` | click the left pad | take the thing before or after it from the backpack |
| D-pad `↑` | click the left pad | stand the stick in your hand up, or lean the branch that you drag on what you look at |
| D-pad `↓` | click the left pad | put down, also the shovel |
| View | left of the Steam button | open or close the backpack |
| Menu | right of the Steam button | settings |

In the settings and in the backpack the D-pad or the left stick moves from button to button and changes sliders, `A` presses,
`B` goes back, and the right stick or pad scrolls.

#### Steam Controller

This is the one of 2015, with its receiver or a cable. Browsers do not see it as a controller, so the game talks to it
directly, in Chrome or Edge on a computer:

1. Close Steam, or both of them use the controller at the same time.
2. Open the settings (`Tab`) and press **Connect a Steam Controller**, below *Picture quality*. The mouse of the controller itself is
   good enough for that. Choose *Steam Controller* in the list of the browser.
3. If the settings ask for it, switch the controller on with its Steam button.

The browser may remember this, and then the controller works at once on the next visit; otherwise connect it again. While the
page has the focus the controller is no mouse and no keyboard. It is again as soon as you change to another window or tab, or
close the page.

Other controllers work if the browser knows where their buttons are; the help shows the names of an Xbox controller. The
newer Steam Controller, and the one of 2015 over Bluetooth, are not read directly.

## What you can do

### On the way

**Walk.** The stream is about 1,100 metres long, and you start in the middle, in the ravine. On both sides the forest goes
on for another 30 to 40 metres until thickets close it off. From upstream to downstream:

1. the source, where the water comes out between rocks
2. a narrow brook through wet ground with ferns
3. a canyon: cliffs of sandstone on both sides, and between them a wide floor where the stream winds from one wall to the other
4. cascades between rock walls, with a high fall
5. a beaver pond with its dam, lodge and gnawed stumps
6. a wooded valley with a footbridge
7. a gorge with small falls
8. the ravine (location 1 of the photos)
9. the floodplain (location 2 of the photos), with the ruins of a tower
10. a shallow pond with rushes, and its outlet
11. a meadow with tall grass and flowers
12. the ruin of a water mill
13. rapids between large boulders
14. a wide stretch with islands
15. an old forest with fallen giants
16. a lake with reeds and a jetty

Beside the stream lie more places from the photos, from upstream to downstream:

- a side brook that joins the stream between low banks (location 10)
- a trodden path along a slope under leaning beeches (location 11)
- an undercut sandy bank with hanging roots, and a pale trunk across the water (location 9)
- a clearing under beeches with a mossy stump, a small root plate and a shelter of sticks to crawl into (location 3)
- a wide bowl between ridges with a bent, pale bough (location 7)
- a pile of dark poles on a sawn stump, and a stump under a cap of moss (locations 4 and 5)
- a hollow between mounds, with a beech of two stems (location 6)
- a fallen giant with its root plate, its bark full of tinder fungi (location 8)

**Leave the valley.** Beside the stream there are hills, gullies and glades, and some places worth the way. On the right bank,
from upstream to downstream: a field of low humps, rock ledges, a hill in the meadow, an old sand pit, three mounds and a bluff above
the lake. On the left bank: a dry gully, a deer feeder, a hollow way, grey crags and the old bed of the river. Digging is
only possible close to the stream.

**Climb the mountain.** On the right bank, a little downstream of where you start, a wooded mountain rises 30 metres above the
stream. A path begins behind the trunk that lies across the water there, and leads around the western side to the top in
about a minute. Straight up it is steeper, and toward the stream the last edge takes a jump. Up there you see over the trees.
Rocks and logs lie along that edge: kick them, or push the heavy ones, and they roll down through the forest, some as far as
the stream.

**Watch the deer feeder.** From where you start a faint trail leads up the left bank, away from the stream. After half a
minute you come to a hide: a bench behind a screen of woven sticks, below a roof of poles. Sit down on it with `Z`, and you
look over the screen at a feeder with four posts, a small roof, and hay and maize in its tray. Roe deer, wild boar, hares,
squirrels and birds come by here more often than elsewhere, and about every second time they come to eat. Give them a few
minutes, and stay seated: whoever walks up to them sees them run.

**Follow the trails.** From the feeder the trail goes on, down into the dry gully, out of its mouth and along the bank above
the falls to the footbridge. On the other side the path along the slope begins, so you can walk in a circle. Another trail
leads from the hollow beech in the old forest along the shore of the lake to the jetty.

**Walk through the canyon.** Upstream of the cascades the stream comes out between cliffs ten metres high. Both banks lead
through between the water and the rock, steps and voices echo there, and blocks lie where they broke off the walls. From the
ridge above, reached at both ends, you look down over the edge. It holds you back, so you cannot fall.

**Look at what grows.** Every kind of bush and small plant has places that suit it: dogwood with its red twigs, sedge and
horsetail by the water, brambles, hawthorn and nettles where light comes in, ivy and young beeches below the old trees, and
juniper and bilberry on dry slopes. Lily of the valley flowers in spring. In late autumn little of all this is green, and the
young beeches keep their copper leaves through the winter. You can walk through brambles and dogwood, and around the other
bushes.

**Watch the flyover.** Before the walk begins you can choose *Watch the flyover* instead. A camera flies low over the
water, from the lake up to the spring, turns around there and comes back. It sinks toward what is small, rises where a place
is seen better from above, and leaves the stream to look up at the mountain from its foot. That takes a little less than
eight minutes, and then it begins again, for as long as you like. On its way it turns to the places worth a look and shows
the name of each, and on each way a whole year passes: from spring through summer, autumn and snow to spring again, always in clear weather.
Deer, boar, foxes and hares feed beside the stream or cross it, ducks swim on the ponds, and birds pass or hunt over
them. The season and the weather that you chose are back when the flight ends. The water runs below it as it does on a
walk, and you hear the forest from where the camera is. Any key, a click, a tap or a button of a controller ends the
flight, and you choose again how to begin. You stay where the walk begins meanwhile, and the flight finds nothing for
you: the map only shows where you have been on foot. The flight is for those who walk alone.

**See yourself.** You look out of the eyes of a person with a body. Your hands close around what you hold, pull
or push. With nothing to do your arms hang low and swing with your steps, and leave the view free. Look down to see
them, and your legs and boots that step over the ground, heel first and off the toes again. The body keeps its balance:
it bends its knees for a load, puts a foot forward for something far away and leans back against a heavy stone. Your
eyes go along: down when you bend, a little deeper when you land after a jump, ahead over a trunk that you climb onto.
In the sun you throw a shadow; under clouds and in fog the ground is only a little darker around your feet.

**Find places.** The round map in the upper right corner is also a compass: the way ahead is always up, and the letters show
where north is. At first it only shows the land: slopes, lines of equal height (one metre apart) and the stream. Places such
as falls, fallen trunks, old oaks or the pond get a sign once you have been there; so does the shovel, wherever you leave it.
Signs at the edge point to found places up to 90 metres away. Who would rather walk without it can switch the map off in the
settings; places are still found and have their signs when it comes back.

**Explore the tower.** On the right bank of the floodplain, a little more than 80 metres downstream of where you start,
stands what is left of a tower, deep in ivy. Its door is open. Two flights of stairs lead to the top, where the roof and
most of the floor are gone. A tree fell against the back of it: whoever keeps the balance can walk in that way too. Have a
good look around from the top: one sees the stream and the pond over the mist. The jackdaws up there do not expect visitors.
Nobody falls from the tower: where a floor ends, at the open side of the stairs and on the low walls at the top your feet
stop at the edge, also in a run or a jump. A step down of less than a metre is still a step. Only the fallen tree is as
it was: whoever loses the balance on it lands in the leaves. What you throw or kick flies over every edge.

**Cross the stream on fallen trunks.** Walk against a trunk to step onto it, or press `Space` for a high one: you put your
hands on the bark, one foot up and the other one after it. On top you keep your balance along the trunk and your feet stay
dry.

**Sit down.** Fallen trunks, logs, stumps and boulders that are about as high as a chair are good to sit on, as long as they
are dry and firm: not a log out in the pond, nor a thin one that would roll away under you. Stand before one and press `Z`:
you turn round and sit down, with your hands on your legs or around what they hold. Look around as you
like, and stay as long as you like. After a quarter of a minute the forest has got used to you. Animals come closer, and a
little more often. You hear what is lost between your steps: the stream from further away, the wind in the crowns, birds in
the distance, and the music steps back. Any step, a jump, a kick or `Z` again, and you stand up. You also do when the water
rises to your seat, or when what you sit on is taken away. Hands and tools have to wait until then.

**See yourself from above.** Sit for 15 seconds without touching anything, and your view rises gently out of your head until
it hangs over you like a bird: there you sit, with everything around you that you have dug, heaped up and built. Leaves that
are in the way make room. Any key, click, tap or button brings you back, and does nothing else.

**Push with your legs.** What lies on the ground has settled there and does not move when you only touch it. Go on walking
against a log and after about half a second it comes loose: it rolls slowly ahead of you, and stops when you stop. Bare
soil holds it longer, and mud longest: there a thick log does not give way at all, and you step onto it. Whoever runs into
a small log takes it along at once. Sticks and twigs are only scuffed aside.

### Leaves

**Watch the leaves fall.** In autumn they come down all the time, more in gusts of wind and in rain: some swing from side
to side, some turn over and over, some circle down. They come to rest on those that lie there, on rocks and trunks, or drift
away on the stream. In late autumn the trees lose their last ones; in the other seasons one falls only now and then. Shake a
tree in autumn, and more come down.

**Walk through fallen leaves.** They lie all over the forest, up to 15 centimetres deep in hollows and at the foot of banks.
Your boots sink in, push them aside with every step and leave a trail behind you. Kick them, and a whole armful flies up and
tumbles down again, or floats away if it lands in the stream. Wet leaves stick together and fly less far. Under snow they
lie still.

### Hands and boots

**Pick up and throw.** Go up to a thing: you reach what lies up to a metre and a half in front of you. You bend down,
take hold of it and lift it, which takes about a second, a little longer for a heavy rock. That one needs both hands.
Until then you only walk slowly, and if you walk away you leave it there. Rocks and sticks can be thrown: while you hold
the key the arm is drawn back, and when you let go it swings forward and the hand opens. The longer you hold the key,
the harder the throw; heavy rocks fly less far. They bounce off trees, and a good hit shakes the tree. What you put down
does not fall at your feet: it goes a little toward the spot in the middle of the picture, about half a metre, a heavy
rock less. If you crouch, you lay it down exactly at that spot instead, on the ground or on top of other stones, as far as
your arms reach. That is the way to build a dam or a wall.

**Look what lies around.** There are flat stones for a wall and round ones that roll, forked sticks and long straight
ones, and firewood that somebody sawed and forgot. Beside fallen trunks and below old trees lie slabs of bark, tinder
fungi and cushions of moss. These float, and are too soft to hit anything with, but they can be thrown and collected.

**Splashes.** Whatever goes into the stream throws up water: a rock that falls into it more than one that is laid
down, a big one more than a small one, and a flat throw sends most of it ahead. Where the drops and lumps come down
on dry ground they leave wet marks, dark on leaves and earth, grey on snow. The marks dry from the rim: within a
minute or two in the summer sun, after several minutes in cold mist. The rock also churns up the bed: for a while the
water is muddy there, and the stream takes the cloud along until it has settled. Your boots and the shovel do the same:
a little over the sand of the ravine, much more where the water is slow and silt lies on the bed.

**Puddles.** Rain gathers in the hollows of the forest, and in every hole that you dig. It takes a few minutes until they are
full, and longer until the ground has taken the water again; in spring and in late autumn some never dry up. A few leaves
float on them, and in winter they freeze. Jump into one and the water flies to all sides, run through it and every step
splashes, kick it and it goes ahead of you. If you just walk through, there are only rings.

**Hit.** A short tap swings the rock or stick in your hand instead of throwing it. Hit a trunk or a low branch to shake
the tree, the ground, the water, or something lying there to knock it away. Tap again during a blow and another one
follows.

**Kick.** With empty hands `F` kicks what is in front of you: a stick flies off, a rock or a log is pushed along and
rolls over, the further the lighter it is. Firewood rolls away, a log that takes both arms goes a step, a heavy rock or a
thick trunk stops your boot and hardly moves. A tree shakes, ice breaks, and leaves whirl up. `X`, or
**Kick** on a touch screen, does the same when your hands are full. The leg swings back first, or up to stamp on ice, so
the boot lands about a third of a second later. One leg has to carry you meanwhile: if you walk, you make one more quick
step and go slowly until the other foot is back on the ground.

Rocks stay where they lie when you only walk into them: the ground holds them. A small one is scuffed a little
aside if you keep walking, and you step over or onto the others. To move a rock, push or pull it, kick it or pick it up.

**Push and pull a rock.** Hold `X`, or **Kick / push** on a touch screen, in front of a rock: you bend down behind it, put your
hands on it and lean into it. It grinds over the ground ahead of you, and you follow without pressing anything else. Look
where it should go. Walk back with the key still down and your hands go around the rock and pull it along; walk to the side
and it comes with you that way. Stand still after that and you only hold it. It ends when you let go, jump or crouch. A light
rock goes at a slow walk, one of 40 kg only creeps, and boulders and walls do not move: you strain against them in vain.

A small rock is not worth bending down for, and hands that hold something keep it: then you push with a boot. You set the sole
against the rock, stretch the leg, step up to it and do it again. A leg moves whatever two hands can move, only more slowly.
It cannot pull: walk back with free hands and they take over from the boot, and with full ones you leave the rock behind.

**Break the ice.** Kick the frozen stream, from the bank or while you stand on it. Thin ice opens with one kick. Thick
ice only cracks at first and takes up to five kicks until a hole opens, and the next ones make it bigger. The ice is not
the same everywhere: dark patches, where the bed shows through, are thin, and milky ice under snow is thick. A thrown
rock and the shovel go through any ice. Light things drift where the ice is gone, and in the frost the hole slowly
closes again.

**Walk on the ice.** Ice that is thick enough carries you, for as long as you like: your steps sound dull and hollow on
it, and it has to be broken on purpose. Thinner ice cracks under every step, which you hear, and gives way after a few.
The thinnest lets your boot through at once. A jump breaks ice that a step does not, but not the thickest. From a hole
in shallow water you step up onto the ice again; water up to your knees you have to wade through, and your legs push
the ice apart.

**Leave tracks.** What your boots leave behind depends on the ground:

- Snow takes every print, exactly where your boots stand. New snow fills it again, and it melts with the snow.
- Sand, bare earth and the soil you dug or heaped up take prints, deeper when they are wet. Rain washes them out.
- In a few places beside slow water the bank is deep mud. Your boots sink in a little, squelch, and leave prints that fill
  with water. It does not slow you down, and you cannot get stuck. Others have been there before you: look for prints of roe
  deer that came to drink, of a fox along the shore and of wild boar.
- In the water it is different: see *Wade* below.
- Fallen leaves lie where you left them until you are far away or change the quality of the picture. Moss is only pressed flat,
  and springs back within a minute.
- Deep mud, wet earth and the soil you turned over stick to your boots. You carry them along for some steps and leave brown
  prints on leaves, snow, trunks, stones and the floors of the tower. Rain washes the prints away, but not under a roof.
- The bed under water keeps nothing.

**Get dirty, get clean.** Boots and trousers show where you have been: muddy to the ankles after a bog, spotted after a jump
in a puddle, wet to the knees after the deep pool. The stream washes your boots within a few steps, and in time the cloth
dries. Others in your room see it too.

**Wade.** The deeper the water, the slower you are. Over the gravel of the stream that is not much. In ponds, in the lake and
wherever else water stands on soft ground the bed holds your boots: up to the ankles you go at half your speed, up to the knees at
a quarter, you take longer to get going, and running hardly helps. You always get out again.

**Shake trees.** Stand close enough to put your hands on a trunk and press `E`. You need not aim exactly: look roughly
toward the tree, and the closest trunk to the middle of the picture is the one. A wet tree drops water, a snowy one
drops snow. It needs new rain or snow before it works again. With something in one hand you push with the other one, and
with both hands full you lean against the trunk.

**Brush through twigs.** Low branches, bushes and high plants give way when you walk through them: they rustle, part before
your face and swing back behind you. In rain and in mist water hangs on them. Walk through a young tree or a hazel and it
comes down around you, most of it from twigs full of leaves. The ones you touched are empty then: rain fills them again in
about a minute, mist takes a few. Duck, and you slip through below a hazel; the twigs of a young tree hang lower, but you
touch fewer of them. Under a grey sky without rain there are only a few drops.

**A drop on the lens.** Now and then something sticks to the picture for a few seconds, near its edges and out of focus: a
drop of rain or of a splash, a flake that melts, a speck of mud from digging or running, a bit of a leaf that brushed your
face.

**Drag branches and logs.** They are too long for one hand. Hold `E` and both hands take hold of one, where it is balanced
if that is close to the place you look at. Taken by one end it slopes: the other end stays on the ground and swings around
behind you. Keep the key down and walk: it comes along and slows you down, and it stays where you release the key. Of a
trunk that nobody can carry you lift one end, and drag it. The heaviest ones stay down and hold you back.

**Collect.** While your hand is full, `E` lets the other one put the next thing into the backpack. It has 8 slots (each
for 4 rocks, 8 sticks, 6 slabs of bark, 6 fungi or 4 cushions of moss) and holds 40 kg. A heavy backpack makes you
slower. After a throw, the next one from the same slot is in your hand. Each slot shows the very thing that comes out of
it next. A rock above 15 kg keeps both hands: pack it or put it down before you take something else.

### Shelters and walls

**Stand wood up.** `V` pushes the stick in your hand into the soil, where it stands by itself. A branch needs a hold: drag it
to a tree, look at the trunk and press `V`, and it leans there. More branches can lean on the first ones.

**Plaster with mud.** With the shovel in your hands and soil in the bag, look at wood, stones or mud and press `G`: the load
sticks there and closes the gaps. `F` scrapes it off again. Under a roof of mud it stays dry when it rains or snows, also in
the holes that you dug there. A log that you fix in its place with mud makes a good bench.

**What holds, and what falls.** Mud keeps wood in its place, and wood carries the mud. Pull out a branch that
carries the others, or dig away the ground below, and what has lost its hold comes down. Kicks and blows knock mud off.

### Shovel and stream

**Dig.** Somebody left a shovel standing in the ground beside the stream. It is at one of seven places, a different
one in each new walk. You bend down for the first scoop; hold the key and the next ones follow about once a second. Digging
takes both hands. The soil you dig out goes into a bag (250 litres, about nine scoops) and can be heaped up anywhere: it slides
off the blade, and the heap grows where it lands. Below the dark earth with its roots comes a yellow one with small stones.
Tree roots stop the shovel, and further than about twelve metres from the stream there is nothing but roots and stones.

**Change the stream.** The water is simulated, not animated:

- Light things float away, heavy ones sink. Things that drift out of the world return to where they started.
- Rocks, branches and soil across the stream hold the water back. It rises, finds the lowest gap and flows over or
  around the dam.
- Rock dams leak at first and clog with time. Soil is tighter, but it needs something that holds it: between rocks, sticks
  or the banks it stays, and only fast water tears it away. A heap in the open stream goes soft, clouds the water and is
  gone after a minute or two. It settles again further down, where the water is slow.
- A trench beside the stream fills up and can lead the water somewhere else.
- *Stream flow* in the settings changes how much water arrives.
- Water and loose things rest while you are far away. Your dams and trenches are still there when you come back.
- Snow stays on rocks and sticks when you pick them up and carry them. Water washes it off, snowfall brings it back.
- In winter, and in late autumn while it snows, the stream freezes: first along the edges, then over calm pools. Snow
  makes it freeze further. Only fast water stays open, and less water arrives. In a clear frost the ice is thin and
  breaks under your boots after a few steps; in the snow of winter it carries you nearly everywhere.

### Animals and mushrooms

**Watch animals.** They live here and want nothing from you, but they are wild. A deer sees somebody who walks up to it from more
than twenty metres away, looks up for a moment and runs; birds fly off, a squirrel goes up its tree, the hedgehog rolls up. Stand
still and they stay longer, sit down for a while and they come closer, sneak and you get nearer, run and they are gone before you
have seen them. No two look quite the same.

- When a walk begins, a roe deer mostly stands in front of you already. It looks up as soon as you move. Stay where you are, and it
  goes on feeding and wanders off; walk up to it, and it runs. Go after it, and it runs again.
- Meeting somebody is a small event: all animals together, one comes by every two minutes or so. A squirrel shows up a few
  times an hour, roe deer less often, and wild boar hardly ever. But you may find the hollow where they roll in the mud, and
  the trees they rub it off on.
- They come for something. A fox follows a scent with its nose at the ground, smells at a stump and digs there; wild boar turn the
  soil over with their snouts; deer feed, and scrape the snow away for it; a hare sits up and washes its face; a squirrel
  digs out a nut and eats it on its hind legs. Leaves rustle and soil flies: stand still, and you hear them before you see them.
- They walk, trot and leap on their own feet, as fast as real ones: a foot on the ground stays where it stands, steps grow longer
  with the speed, and a deer in flight gathers and stretches its body with every leap. Where one of a herd runs, all of them do.
- Look up now and then: birds pass over the forest, along the stream and between the trunks, about one flock a minute on a
  fine day. Rooks, ravens and fieldfares in the cold months, wood pigeons, mallards, herons and starlings, with luck a
  stork or an eagle in circles. Swallows hunt over the lake and the ponds. In mist they fly low, in rain few fly.
- Fox, hare, tits, blackbird, jay and woodpecker are there all year round, the hedgehog from spring to autumn.
- Some come with the season: fawns in summer, striped piglets in spring and summer, cranes in spring and autumn, geese in late autumn,
  bullfinches in winter. Mallards and the kingfisher stay until the stream freezes.
- Butterflies fly on dry days from spring to autumn, above all in the summer sun, with bumblebees, demoiselles and midges.
- Frogs live at the pond, the beaver pond and the lake. In spring moor frogs bubble there softly, some of the males are blue,
  and their spawn floats in the shallows; in summer green frogs croak and bask on the bank. Walk up to one, and it leaps into
  the water with a plop. Come slowly or crouch, and it stays. When you are near, the chorus falls silent; stand still for a
  while, and one after the other begins again.
- Birds sing all around you: cuckoo and chaffinch in spring, the oriole in summer, the robin in autumn. In winter and in
  the rain the forest is nearly silent.

**Look for mushrooms.** There are not many, and which ones you find depends on the season. Those on the ground stand near
trees, the others on fallen trunks and stumps:

| Season | What comes up |
| --- | --- |
| Spring | morels, scarlet elf cups on dead wood |
| Summer | chanterelles, the first penny buns |
| Autumn | fly agarics, penny buns, tufts of honey fungus, the last chanterelles; more than at any other time |
| Late autumn | clouded funnels in arcs, oyster mushrooms, honey fungus, velvet shanks, the last fly agarics |
| Winter | velvet shanks and oyster mushrooms on wood, now and then an elf cup; nothing on the ground |

The grey hoofs of the tinder fungus sit on dead trunks all year round. Mushrooms cannot be picked, only tinder fungi that
fell off and lie on the ground. Snow buries mushrooms on the ground, and they are gone where somebody digs or heaps up soil.

The forest itself is always the same. What you change in it is [saved](#saved-walks).

### Cheats

Press `/` and a line opens in the corner of the picture. Type a command and press `Enter`. `Tab` completes it, and `↑`
brings back the last one. On a phone or with a controller, press **Cheats** at the end of the settings and then the command.

| Command | What it does |
| --- | --- |
| `/give-me-stones` | A small heap of 16 stones where you look, enough for a small dam |
| `/help` | Explains the line |

The stones want level, open ground close to you, or shallow water. On a steep slope, against a wall or in deep water the
heap looks for room nearby, and if there is none the game says so. They are stones like all others: throw them, build with
them, share them. Each walker gets up to twelve heaps in one walk.

## Saved walks

There is nothing to do for it: the walk is saved every 20 seconds, when you open the settings, and when you leave the page. The
next time you open the game it goes on where you stopped.

What is kept: where you stand and look, the backpack and the thing in your hand, the shovel, everything you moved, dug out or
heaped up, your shelters, the water behind your dams, and the places on the map. Tracks, leaves that you walked through,
broken ice and wet or snowy trees are not kept.

*Saved walks* in the settings (`Tab`, or the button in the upper left corner) has a list of up to ten walks. Each says where
you stopped, how long you have played it and how far you walked, and the last line adds up all of them. Time in the settings
and during the flyover does not count.

| Button | What it does |
| --- | --- |
| **New walk** | begins in an untouched forest; the present walk stays in the list |
| **Keep a copy** | keeps the walk as it is now, for example before you break a dam |
| **Go on** | changes to that walk; the present one is saved first |
| **Start again** | deletes the present walk and begins a new one |
| **Delete**, **Delete all** | deletes one of the other walks, or all of them, and begins anew |

Everything that deletes asks once more. Good to know:

- Walks are stored in the browser, on this device only. Clearing the data of the page deletes them, and Safari does so by
  itself when you have not opened the game for seven days in which you used the browser.
- Private windows forget them when they are closed.
- When a new version of the game changes the forest, for example with a new place, older walks cannot go on. They stay in the
  list until you delete them, and a new walk begins.
- When the same walk goes on in a second tab, the first one stops saving and says so. Reload it to see the latest.
- A walk in the room of others is a walk of its own, see [Walking together](#walking-together). The list can grow
  beyond ten that way.

## Walking together

**Walk together** on the [start screen](#beginning-a-walk) turns the forest you are in, as it is, into a room for up
to four. So does **Open a room** in the settings, under *Walk together*, at any time during a walk. It gets a name of four words, such as `fast-spring-duck-sings`. Send its address to the others
(*Copy the address*), or let them scan it from your screen (*Show a code to scan*). Whoever opens the address walks in
the same forest: the same rocks in the same places, the same holes and dams, the same season, and one shovel for all.

- Everybody sees the others walk, carry, throw, dig and kick, and hears their steps. Near you their boots push fallen leaves
  aside and kick them up, as yours do. They are arrows on the map.
- The others have a head and a face, and turn them to where they look. The faces are those of ten different people, young and
  old, who blink and glance aside now and then. They are nobody in particular. Of yourself you see what you always see: arms,
  legs and your shadow.
- **Everybody dresses for the weather**, you too: shirts with short sleeves, bare arms and caps in summer, a raincoat over them
  when it rains, waxed jackets in spring and autumn, wool hats, scarves and gloves when it gets cold, and down jackets in frost. When you
  change season or weather, all of them change a few seconds later. Some feel the cold more than others. Rubber boots stay on all year.
- **Every jacket has a hood.** Some walkers like it over the head in any weather, the others let it hang behind the neck. When
  rain or snow begins to fall, everybody puts it up within a few seconds, and lets it down some time after the last drops. Under
  the roof of the tower, or one of mud, nobody needs it. Your own hood you see in your shadow.
- **Everybody has a name**, and it stands over their head for the others. At the first start one is made up for you,
  such as `Quiet Heron`. Under *Walk together* you type your own, up to 20 letters and digits of any writing, with
  spaces, apostrophes, full stops and hyphens. On a phone, *Another name* makes up a new one until you like it.
  Names fade with the distance and in mist, and are not read through a hill.
- **Your name decides what you look like:** one of eight colours for jacket or shirt, five pairs of trousers, five colours for
  hat and scarf and ten faces, the same on every computer. Two walkers in one room never wear the same colour of jacket or hat:
  one of them takes the next one, and may change it again when somebody comes or goes. The face stays, and so does whether you
  like the hood up. You see your jacket on your sleeves, also when you walk alone.
- A thing is in one pair of hands or one backpack. If two reach for it at once, one of them gets it.
- Season, weather, wind and stream flow belong to the room: whoever changes them changes them for all. When the weather
  changes by itself, it does so for everybody. Picture quality,
  sound and look speed stay your own.
- The walker who is in the room longest can **add a password**. It is made up for you, four words like the name, and
  becomes part of the address: `…/?room=fast-spring-duck-sings#key=slow-moon-frog-listens`. Without it nobody gets in.
- With a keyboard you can also enter a room by typing its name. On a phone, open the address or scan the code.
  After five wrong passwords the room lets nobody in for ten minutes.
- **Leave the room** and you walk on alone, in the forest as it is. The same happens if your connection breaks. For
  the others, what you carried falls where you stood, with the things and the soil from your backpack.
- **Saved walks.** The walk around which you open a room stays your walk and is saved as always. When you load the
  page again and nobody else is in the room, it goes on, and is the forest of the room again.
- Whoever comes into a room where others walk gets their forest. This visit is a walk of its own in
  [*Saved walks*](#saved-walks), and the walk you had before waits there untouched. Come back into the same room and you
  go on in that walk, with your map and your time; what you carried lies where you stood. *Go on* with another walk
  leaves the room.
- After a lost connection, loading the page again leads back into the room. What you change alone in the meantime stays
  yours: that walk is kept as it is, and the room is another walk from then on.
- A room itself keeps nothing of the forest: only its name and its password, for 30 days after the last walker left.
  The forest is in the saved walks of those who were there. Whoever opens the address first brings theirs.
- What the others carry at the moment your walk is saved lies where it grew when you go on alone.
- Animals are everybody's own: the deer you see is not the deer the others see. Fallen leaves do not come down in the same
  places for everybody, and where others walked far away from you, or before you came, there is no trail in them.

Everybody in a room needs the same version of the game; after an update, reload the page. Rooms are passed on by a
small relay at Cloudflare. It sees the addresses of your computers on the internet, as every web server does, and
stores only the name and the password of a room. What you do in the forest goes through it, with your name, and is not
kept.

## Settings

Seasons are spring, summer, autumn, late autumn and winter; weathers are clear, overcast, mist, rain and snow. Snow falls
only in late autumn and winter, and there is no rain in winter; everything else can be combined, together with weather
strength, wind and stream flow. All sounds are generated while you play.

The music follows season, weather and land. A season has its key and its pace: calm and airy for autumn and winter,
brighter for spring and summer, slower in mist. The land says who plays: a low clarinet at the fen and the ponds, a wooden
flute and a harp in the meadow, bells and glass between rocks, low voices and a cello in the old forest, a harp in the
ruins, wet glass at the lake. When you walk from one to the next, the old piece finishes its bar and fades slowly. Now and
then the music rests for some seconds.

The forest sounds different everywhere, too. Listen for leaves that rush in summer and rattle in autumn, bare twigs in the
wind, rain on leaves, on water and on your hood, drops that fall from wet trees, trunks that creak, acorns, snow that slides
off a branch, the singing ice of ponds in frost, the echo in the gorge, and your own steps on leaves, grass, moss and sand.

*Music* and *Sound effects* each have a check box and a volume, so either can be switched off without the other.
Sound effects are everything but the music: stream, wind, rain, animals, steps, throws and digging.
With `npm run dev`, and so in the browser tests, both are off until you tick them. The browser remembers your choice.

**The weather changes by itself.** After some minutes clouds gather, a shower passes and lets the stream swell, and the sun
comes out again; late autumn is mostly misty, and in winter it snows from time to time. It takes its time: every change needs
about a minute. The weather that you choose is there within seconds and stays for some minutes. Untick *Weather changes by
itself* and it stays for good. Your next walk begins with the weather that you chose last.

*Map* shows or hides the round map with the compass.

The loading screen and the top of the settings show which version is running: the date and time when it was built, in
your time zone. With `npm run dev` they say *Development version*.

Settings are stored in the browser. They can also be given in the address, which takes priority over stored ones:

```
http://localhost:5180/?season=winter&weather=snow&intensity=0.8&quality=medium
```

The same works for the hosted version, for example
[a snowy winter](https://wlk.github.io/strumyk/?season=winter&weather=snow) or
[a sunny spring](https://wlk.github.io/strumyk/?season=spring&weather=clear).

| Parameter | Values | Default |
| --- | --- | --- |
| `season` | `spring` `summer` `autumn` `lateAutumn` `winter` | `lateAutumn` |
| `weather` | `clear` `overcast` `fog` `rain` `snow` | `fog` |
| `intensity` | 0 to 1, strength of the weather | 0.5 |
| `wind` | 0 to 1 | 0.25 |
| `flow` | 0.2 to 6, water in the stream | 1 |
| `weatherChanges` | `true` `false`, whether other weather comes by itself after some minutes | `true` |
| `quality` | `low` `medium` `high` | `high`, on phones and tablets `low` |
| `musicOn` | `true` `false` | `true`, with `npm run dev` `false` |
| `music` | 0 to 1, volume of the music | 0.5 |
| `effectsOn` | `true` `false` | `true`, with `npm run dev` `false` |
| `volume` | 0 to 1, volume of the sound effects | 0.7 |
| `sensitivity` | 0.2 to 3, how fast mouse, finger or controller turn the view | 1 |
| `mapOn` | `true` `false`, the round map in the corner | `true` |
| `shovel` | 0 to 6, place where the shovel stands in a new walk | random |
| `name` | what the others call you, see [Walking together](#walking-together) | made up at the first start |
| `room` | name of a room to walk in with others, see [Walking together](#walking-together) | none |
| `walk` | `alone` `together` `demo`, begins that way without the question, see [Beginning a walk](#beginning-a-walk) | asked |
| `test` | `1` exposes `window.__strumyk` for the browser tests | off |

## Tests

```sh
npm run typecheck       # TypeScript only
npm test                # unit and simulation tests, no browser
npm run test:watch      # the same, again after every change
npm run test:coverage   # with coverage, fails below 80 % of lines
npm run test:e2e        # plays the game in a real browser
npm run test:built      # builds the game and starts it once in Chrome, Firefox and WebKit
```

To run only some of the unit tests, name them: `npx vitest run bushes undergrowth` checks the bushes and the small
plants below them. Which tests belong to a topic is at the end of its file in [docs/design](docs/PLAN.md).

`test:e2e` needs an installed Google Chrome and a graphics card. It uses the development server on port 5180 and starts
it if necessary. The relay for rooms comes with it, which needs `npm install --prefix server` once. If something else uses that port, choose another one: `PORT=5190 npm run test:e2e`. To run a part of it:

```sh
npx playwright test e2e/digging.spec.ts
npx playwright test -g "dam"
npx playwright test --headed
```

`e2e/phone.spec.ts` plays with fingers on imitated phones: Chrome on Android, Safari on an iPhone, Firefox on Android.
Safari and Firefox for these tests come with Playwright and have to be installed once:

```sh
npx playwright install webkit firefox
npx playwright test e2e/phone.spec.ts
npx playwright test e2e/phone.spec.ts --project=iphone-safari
```

Imitated phones have the speed and the graphics card of your computer. To try a real one in the same network, run
`npm run dev -- --host` and open the *Network* address that it prints. Open a room there, not under `localhost`, if its address
is to lead a phone into it.

`test:built` builds the game, serves `dist/` on port 5181 and starts it once in Chrome, Firefox and WebKit, the engine of
Safari. It only shows that the game would start as it is published; what the player can do is the business of `test:e2e`.
It needs the same browsers from Playwright, and a free port: `PORT=5191 npm run test:built` chooses another one.

No test is heard. `npm run dev` is silent too, until you tick *Music* or *Sound effects* in the settings; it remembers that.

## Checks and hosting

GitHub Actions ([ci.yml](.github/workflows/ci.yml)) checks every pull request:

- type check and production build;
- all unit and simulation tests with the coverage limit. They take long, so four runners share them, and the coverage
  is checked when their reports are joined;
- the built game starts in Chrome, Firefox and WebKit (`npm run test:built`). The runners have no graphics card, so the
  browsers draw with the processor, a few pictures a second. One picture of the forest from each engine can be
  downloaded from the run as `built-game`;
- rules that the compiler cannot see (`tools/check_rules.sh`): the layers of `src/`, seeded randomness, no markup
  strings, named exports only. ShellCheck reads the scripts in `tools/`;
- no picture carries photo metadata (`tools/check_metadata.sh`, needs [exiftool](https://exiftool.org/)).

The other browser tests are not part of it, because they need a graphics card; run `npm run test:e2e` yourself before a
pull request.

After every change of `main` that passes all of this, the same workflow builds the game and `tools/publish_pages.sh`
puts it on the branch `gh-pages`, which GitHub Pages serves. That branch holds build output only, never edit it by hand.

### The relay for rooms

`server/` is a Cloudflare Worker with one Durable Object per room. It fits the free plan. To try it on your computer, install it once:

```sh
npm install --prefix server
```

From then on `npm run dev` starts a relay together with the game and ends it again (`tools/devRelay.ts`). It listens on a free
port, and the page reaches it under its own address, so several checkouts and phones in the same network do not get in
each other's way. If the game says that the rooms cannot be reached, the reason is in the terminal of `npm run dev`. To run
a relay by itself:

```sh
npm run dev --prefix server                    # http://localhost:8787
VITE_ROOMS=ws://localhost:8787 npm run dev     # the game with that relay instead of its own
```

The published game only has rooms if it was built with the address of a relay in `VITE_ROOMS`. To host your own:

1. Create a [Cloudflare](https://dash.cloudflare.com/sign-up) account. Under *Workers & Pages* note your subdomain
   (`<name>.workers.dev`), and copy the *Account ID* from the same page.
2. Under *My Profile → API Tokens* create a token from the template *Edit Cloudflare Workers*.
3. In the GitHub repository, under *Settings → Secrets and variables → Actions*, add the secrets
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and the **variable** `ROOMS_ADDRESS` with
   `wss://strumyk-rooms.<name>.workers.dev`. The token belongs nowhere else: not in a file, not in the code.
4. In `server/wrangler.jsonc` put the address of your pages into `ORIGINS`. Other pages are turned away.

From then on every change of `main` builds the game with the address of the relay. The relay itself is published by
`tools/publish_relay.sh`, and only when its code has changed, because that ends the rooms that are open: the page of the
relay names the code that runs there, and the script compares. Without the variable `ROOMS_ADDRESS` both steps are left
out, and the game is published without rooms. By hand it is `npx wrangler login` and then, with `ROOMS_ADDRESS` set, the
same script.

## Textures

The textures were cut from the photos and made seamless: for every surface one picture of its colours and one of its
heights (`moss.avif` and `moss_h.avif`). To make them again, for example after adding photos, you need
[uv](https://docs.astral.sh/uv/) and the photos in `resources/`, in one folder for each place (`location_1` and so on):

```sh
npm run textures                              # all of them
uv run tools/build_textures.py moss leaves    # only these
```

If the photos lie elsewhere, for example beside a git worktree, put their folder into `STRUMYK_PHOTOS`.

The earth that a shovel brings to light is not from the photos, which do not show it from close by. `soil` and `subsoil` are made
from two photo scans of [Poly Haven](https://polyhaven.com), [Brown Mud 02](https://polyhaven.com/a/brown_mud_02) and
[Brown Mud Dry](https://polyhaven.com/a/brown_mud_dry), both by Rob Tuytel and free for everybody
([CC0](https://polyhaven.com/license)). The first one also gives the walls of earth (`clay`) their grain. `tools/scans.py` downloads
them the first time into `resources/scans`, or into the folder in `STRUMYK_SCANS`.

`tools/ground_textures.py`, `tools/grass_textures.py`, `tools/bark_textures.py`, `tools/stone_textures.py` and
`tools/wood_textures.py` name the photos and the regions for each texture, `tools/leaf_cutouts.py` the outline of each leaf. The
results contain no photo metadata; `tools/check_metadata.sh` looks at every picture in git to make sure. `resources/` is ignored
by git.

## Heads

The heads of other walkers are mixtures of the mesh and the targets of [MakeHuman](http://www.makehumancommunity.org), which are
in the public domain ([CC0](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.ASSETS.md)). The finished file is
`public/heads.bin`. To change the people in it, edit `PEOPLE` in `tools/build_heads.py`, and their colours in `src/player/face.ts`
in the same order. Then, with [uv](https://docs.astral.sh/uv/):

```sh
npm run heads    # the first time it downloads the data of MakeHuman into ~/.cache/strumyk
```

## Loading screen

While the game loads, the seasons pass over the footbridge, beginning with the season of the walk. The pictures in
`public/seasons/` were taken in the game itself. After a change of how the forest looks, take them again. You need
[uv](https://docs.astral.sh/uv/), Google Chrome and a graphics card, and the game has to run (`npm run dev`):

```sh
npm run seasons
```

If the game runs on another port, put it in front: `PORT=5190 npm run seasons`.

## Problems

**"Found another Vite dev process for this project".** The game is already running; the message says where. Open that
address, or stop the other process first.

**"Port 5180 is already in use".** Another program uses the port. Choose a different one with
`npm run dev -- --port 5190`. For the browser tests, set `PORT` as well.

**The picture stutters.** Choose *Picture quality* low or medium in the settings. A smaller window also helps. On
laptops with two graphics cards, make sure the browser uses the fast one.

**A phone gets hot or slow.** Keep *Picture quality* on low, and choose mist: it hides the far trees. The stream is
really calculated, which is hard work for a small processor; on slow phones time passes more slowly instead of jumping.

**The settings have no button for a Steam Controller.** The browser cannot use one, for example Firefox or Safari. Open the
game in Chrome or Edge on a computer. [Xbox and similar controllers](#with-a-controller) work in the others too.

**No sound on an iPhone.** The switch for silent mode also silences web pages.

**The picture is black for a moment after coming back to the game.** The phone gave the memory of the graphics card to
another app. The game builds the picture again; the walk goes on where it was.

**"The forest could not be loaded".** The browser has no WebGL 2, or hardware acceleration is switched off. In Chrome,
check `chrome://gpu`.

**No sound.** Browsers allow sound only after the first key or click on the page. Then check in the settings that *Music*
and *Sound effects* are ticked and not turned down. With `npm run dev` they are not ticked at first.

**Some keys do nothing.** Browser extensions with their own shortcuts, such as Vimium, can take keys away from the page.
The game keeps the focus in a hidden text field, which makes Vimium step aside. If an extension still interferes,
switch it off for the address of the game.

**The mouse does not look around.** Click into the picture to capture it again. After `Esc`, Chrome refuses to capture
the mouse for about a second.

**Strange settings after experiments.** They are stored under `strumyk.settings.v1` in the local storage of the page.
Deleting that entry restores the defaults. The walks are beside it, under `strumyk.walks.v1` and `strumyk.walk.v1.` with a number.

## Project structure

```
src/
  opening.ts    loading screen, before anything else
  main.ts       start-up of the game
  config/       settings, and what a season and a weather mean in numbers
  core/         small tools that know nothing about the game
  world/        the forest as it grows: land, trees, and where everything lies
  sim/          what happens in it: water, weather, leaves, animals
  physics/      the physics engine (Rapier), and what floats
  player/       body and hands of the player, and what keys, fingers and controllers ask of them
  game/         puts it together: systems/ is the simulation, shell/ everything around it, shared/ one forest for several players,
                flyover/ the way of the camera that shows the forest before the walk
  net/          rooms: names, frames, the rules of the relay, the way to it
  render/       three.js picture; parts/ has one file for everything there is to see
  audio/        generated music and forest sounds; surroundings/ is what the forest sounds like without anybody in it
  ui/           what is page and not forest: start screen, settings, hints, panels, map, buttons
tests/          Vitest: unit tests and headless simulation
e2e/            Playwright: the real game in Chrome, and on imitated phones in Chrome, Safari and Firefox
server/         the relay for rooms: a Cloudflare Worker with one Durable Object per room, a package of its own
tools/          builders of the textures and of the loading pictures (Python), publishing script
public/         textures, loading pictures and icons, copied into the build as they are
docs/           PLAN.md and design/: design decisions and their reasons, one file per topic; screenshots/: pictures in this file
```

`config`, `core`, `world`, `sim` and `physics` do not know about the browser, so most of the game can be tested without one.

## Licence

[MIT](LICENSE)
