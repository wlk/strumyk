# Strumyk: design and plan

A first-person walk through a small forest stream, rebuilt from photos of two spots:
location 1 is a ravine with eroded banks and a pale sand bed, location 2 is a flat
floodplain with a meandering muddy stream. Two invented sections continue the walk in the same style:
a rocky gorge with small falls upstream, and a shallow pond with rushes downstream.

## Rules

- `core`, `config`, `world`, `sim`, `physics` and `player` have no DOM or renderer code, so they run in Vitest.
  The one exception is `player/input.ts`, which listens to keyboard and mouse and is covered by the browser tests.
  Fingers are handled in `ui/touchControls.ts`.
- All randomness is seeded: the same forest grows on every load.
- Settings, layout and environment state are immutable. Solver, physics and instance buffers are the
  exception: they are updated in place, inside their own module only.
- `terrainHeight(x, z)` is the single source of truth for the original ground. `Ground` adds what the player dug
  out or heaped up, on the same 10 cm grid as the water. Water bed, colliders and the picture (as a texture that
  shifts the terrain) all follow `Ground.onChange`.
- `Gear` owns hands, backpack and shovel. A thing is in exactly one place: the world, the hand or the backpack.
  Soil is never created or lost: bag plus heaps equals holes, except for what the stream washes away.

## Risks that shaped the design

| Risk | Answer |
| --- | --- |
| Water solver blows up at depth | Substeps from the deepest cell, smoothed fluxes, Froude cap |
| Drying cells create water | Outflow of each cell is limited to what it holds; mass balance is tested |
| Dam never fills or never overflows | Blockage per 5 cm layer, small leaks, gaps clog over time |
| Floating sticks block the flow that moves them | Only items that lie still hold back water |
| Collider differs from the mesh | Raycast test against `terrainHeight` |
| Player trapped in the ravine | Test climbs out from several spots |
| Item released inside a trunk | Release point is ray-tested first |
| Dams leak because the table of blocked cells is full | Capacity test on the full world |
| The only shovel floats away | It returns to its place |
| Long stream costs too much time | Water beyond 48 m runs at a quarter of the pace; far trees are sketches. Price: while the flow changes, water crossing that border is not balanced exactly. Near the player the stream behaves the same, which is tested |
| Drag overshoots on light sticks | Impulse capped at matched velocity |
| LOD change loses snow or shake | State is keyed by tree id, not by instance slot |
| Thin twigs shimmer in fog | Minimum pixel width in the vertex shader plus alpha to coverage |
| Double tone mapping | Scene renders to a half-float target, one final pass converts |
| Climbing onto a trunk jerks the view or ends inside a tree | A climb needs free room on top; the eye follows smoothly; a test crosses every trunk both ways |
| Things wedged under water thud all the time | Impact strength is the real change of speed, not the contact force |
| Sound starts late when the main thread is busy | Fades are part of the samples; bubbles are planned 0.3 s ahead |
| A finger is lost, for example behind a panel or a phone call, and the player walks on | Losing the window, opening a panel and changing the device all end in `TouchControls.release()` |
| Phones cannot filter 32-bit textures: shore and dug ground show the cells | `smoothTexel` does it in the shader where the graphics card does not |
| Phones take the graphics card away from pages in the background | The picture is built again, the simulation is not touched |
| Few but dense pixels on phones: *low* was a blur of 590 × 270 | Least number of pixels per quality, fewer again if that makes a slow phone faster |
| Upright phones show a narrow slit of the forest | The vertical angle of view grows until 50 degrees fit across, up to a limit |
| Personal data in photos | Textures are new images without EXIF; `resources/` is ignored by git |

## Tests

- Unit: settings, environment, terrain, water solver, rasteriser, tree load, layout, music, sound samples, ice, backpack, digging.
- Integration (headless Rapier): trunk bounce, floating, dams in the real stream, climbing out, dragging, shovel,
  crossing trunks, pushing with the legs, blows.
- End to end (Playwright with real input): moving, picking up, throwing, dragging, shaking, backpack, digging, dams, settings, all looks.
- On imitated phones (Chrome, Safari, Firefox): walking and looking with two thumbs, all buttons, panels, layout on every
  screen, loss of the graphics card, missing texture filtering, keyboard and fingers in turn.
