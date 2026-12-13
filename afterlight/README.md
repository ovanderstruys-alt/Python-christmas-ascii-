# AFTERLIGHT: The Last Drive

A 3D survival driving game for mobile browsers, built with Three.js and WebGL. There is nothing to install and nothing to build: it is plain ES modules plus a vendored copy of Three.js.

You wake beside an old, damaged hatchback in an abandoned city. The car has 1.5 L of fuel, a failing engine and a long way to go. Scavenge buildings, cars and containers for food, water, fuel and parts. Keep yourself and the car alive, work out what the radio is saying, and drive out through the north gate before you run dry.

## Running it

```bash
cd afterlight
npm start            # static server on http://localhost:8080 (node tools/serve.mjs [port])
```

Open the URL on a phone on the same network, or in a desktop browser. Any static file server works, because the game only needs the files in this folder. Landscape orientation is expected on phones.

```bash
npm test             # 38 unit tests for the game logic and jump physics (node --test)
npm run smoke        # headless browser run on desktop and phone (needs Playwright)
npm run vendor       # rebuild vendor/ from node_modules/three (esbuild)
```

## Controls

| | Touch | Keyboard / mouse |
|---|---|---|
| Look | drag anywhere empty | mouse drag |
| Walk / run | floating joystick, lower left (push past the rim to run) | WASD, Shift |
| Jump / climb | Jump (bottom right) | Space (on foot) |
| Steer | steering wheel, or L/R buttons (Settings › Controls) | A / D |
| Gas / brake / reverse | pedals (hold brake when stopped to reverse) | W / S |
| Handbrake | HB | Space (driving) |
| Enter / exit car | Drive / Exit | F |
| Interact / search / open | Use (or tap the prompt) | E |
| Inventory | backpack icon | Tab / I |
| Map | map icon, or tap the minimap | M |
| Headlights, indicators, hazards | car column + indicator row | L, Z, X, V |
| Flashlight, horn, camera, flip car | Light, Horn, View, Flip | T, H, C, R |
| Pause | II | Esc / P |

## What's in it

- **World**:
  - Procedurally laid-out city of about 1.4 × 1.4 km: blocks, a river and bridge, a park, an industrial zone, and a gated road out to the north.
  - Buildings use PBR materials, with lit enterable interiors.
  - Cracked roads with debris, wrecks, barricades and street furniture.
  - Instanced trees and grass that sway in the wind, ivy, and flickering street lights.
  - All textures are generated on canvases at load time, so there are no image downloads.
- **Atmosphere**:
  - Day/night cycle (1 real second = 1 game minute) with sun, moon, stars and sky shading.
  - Dynamic weather: clear, cloudy, fog, rain and storm with lightning. Wetness builds up, giving wet roads and puddles.
  - Particles for rain, dust, smoke, exhaust and sparks.
  - Bloom on higher settings.
- **Car**:
  - Raycast-suspension vehicle with load transfer.
  - Engine torque curve and gearbox, plus a handbrake.
  - Traction differs by surface: asphalt, grass/dirt, wet, and puddles.
  - Collisions cause damage to the engine, body and tyres. Damage affects power, top speed and handling.
  - Fuel use depends on throttle and RPM.
  - Headlights, brake, reverse and indicator lights, wipers, a cockpit camera and a chase camera.
  - Synthesized engine, tyre and impact audio.
- **On foot**:
  - Third- or first-person view of a detailed survivor model (field jacket, backpack, boots, face) with procedural walk, run, turn, interact, jump, fall, land and climb animations.
  - Jumping with coyote time and input buffering. You can stand on crates, cars, dumpsters, containers and furniture, grab ledges up to chest height mid-jump and climb up. Concrete road barriers stop cars but can be vaulted on foot. Head bumps under platforms. Falls above about 3.5 m cause damage. Jumps cost stamina.
  - Open doors, search containers, cars and bodies, read notes, refuel from pumps and jerry cans, and repair the car with parts.
- **Climbing content**:
  - Eight scavenger supply caches hidden up high around the city, marked with red rags on poles: a container with a crate staircase, a two-deck scaffold reached from a dumpster, and two containers with a gap that needs a running jump. Each has a lidded crate with good loot (fuel, medicine, engine parts). A scavenger's note near the first one reveals the nearest caches on the map.
  - The bolt cutters needed for the story are in Harlow Hardware's storage loft. Its ladder has collapsed, so you climb a crate stack to reach them.
- **Survival**:
  - Health, hunger, thirst and stamina, plus bleeding and sickness.
  - Weight-limited backpack and car trunk.
  - Crafting, randomized loot tables, rest and sleep.
  - Car condition and fuel.
  - Difficulty setting.
- **Systems**:
  - State manager (menu, playing, paused, inventory, map, container, note, game over, ending).
  - localStorage saves (manual and auto), missions and objectives, location discovery with map fog.
  - Audio manager, performance monitor and adaptive quality.
- **UI**:
  - Vitals, objective, compass, rotating minimap, speedometer with fuel and condition, prompts and toasts.
  - Full map with zoom and a route.
  - Inventory with rendered 3D item icons.
  - Pause, settings (graphics, audio, controls, game, data) and help.

## Performance

- Quality tiers (low / medium / high) are chosen from the detected device. You can override them in Settings.
- An adaptive controller lowers the render scale, then shadows and view distance, when the frame rate stays low, and raises them again when it recovers.
- Most of the city is merged into a few large meshes per material and chunk. Trees, grass, props and wrecks use `InstancedMesh`.
- Trees, bushes and wrecks use near and far LOD instanced meshes, refilled from a spatial grid as the camera moves.
- Building detail (ivy, roof clutter, props, markings) is hidden at distance. Three.js frustum-culls the rest, and fog hides the far clip.
- One shadow-casting sun with a camera-following shadow frustum, sized per tier.
- Particles come from fixed-size pools drawn in one call per blend mode. Interior pickup meshes are built only when the player is nearby.
- There is an optional 30 FPS cap, and rendering is throttled while menus are open.

## Architecture

```
index.html, css/style.css, manifest.webmanifest
vendor/            three.module.min.js, three-addons.min.js (EffectComposer, bloom, BufferGeometryUtils)
src/main.js        boot + loading screen
src/Game.js        owns everything: renderer, loop, state, events, saving, enter/exit car
src/core/          math, seeded random, event bus, state stack, storage, device detection, settings,
                   input (keyboard/mouse/touch), performance monitor
src/world/         textures, materials (with wetness/wind shader patches), city generator and builder, climbing spots,
                   ground, props, vehicles, interiors, vegetation, landscape, sky, day/night, weather,
                   particles, item models
src/physics/       2D collision world (OBBs, circles, raycasts), vehicle physics, character controller
src/entities/      car, player, character model, camera controller
src/gameplay/      items, loot tables, notes, inventory, survival, missions, discovery, interaction, saves
src/audio/         Web Audio engine, ambience and procedural sound effects
src/ui/            HUD, touch controls, menus, inventory, map, item thumbnails, icons
tests/             node:test unit tests for the game logic
tools/             dev server, smoke test, addon bundle entry, preview.html (model/material preview page)
```

## Notes and limitations

- **Physics**: the game uses its own lightweight physics instead of Rapier. The city is flat at street level, so collisions are 2D: oriented boxes and circles with height ranges. The height ranges make jumping work: a collider's top is a floor you can stand on, colliders above your waist are ceilings, and the rest are walls. The car is a raycast-suspension rigid body. This keeps the download small and the CPU cost low on phones. A full 3D engine would add around 2 MB of WASM for little benefit here.
- **Textures**: all textures are generated procedurally at startup, so there are no image files to compress. The game reports which GPU compressed formats the device supports (Settings › Data), and the texture resolution scales with the quality tier. A texture-detail change applies the next time the game loads.
- **Audio**: all audio is synthesized with Web Audio, and nothing is recorded. It starts on the first tap, as browsers require.
- **Testing**: the game was tested with unit tests and headless Chromium, using software WebGL at desktop and phone viewport sizes with multi-touch input. It has not yet been timed on physical phones, so the adaptive quality controller is what keeps the frame rate in range there.

Three.js is MIT licensed (© three.js authors).
