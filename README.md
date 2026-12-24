# SHIFT DRIVE

**Drive Anywhere. Build Anything. Rewrite Reality.**

An original open-world 3D driving sandbox by **Glitchworks Game Studio**.
No races. No levels. No campaign. No grinding. No real-money purchases. No gambling.
Just four connected regions, eight vehicles, three overlapping realities, a road builder and the freedom to drive.

Built with **Three.js**, **Rapier** physics, **TypeScript**, **Vite** and plain Web Audio. It runs entirely in the browser. No accounts, no servers, no external databases and no paid APIs.

---

## Play

```bash
npm install
npm run dev       # local dev server on http://localhost:5173
npm run build     # typecheck + production build into dist/
npm run preview   # serve the production build on http://localhost:4173
npm test          # unit tests (Vitest)
npm run typecheck # TypeScript only
```

The production build is a static site in `dist/` and is ready for Netlify or any static host.

### Netlify

`netlify.toml` is already configured:

- Build command: `npm run build`
- Publish directory: `dist`
- Node version: 22
- SPA redirect: all paths → `/index.html`

Connect the GitHub repository in Netlify (Add new site → Import an existing project). Netlify reads `netlify.toml` automatically. Deploy the `main` branch.

---

## Features

### World
- **3000 × 3000 m** seamless world in four connected regions around a central **Crossroads** hub with a roundabout and diagonal spokes:
  - **Neon City** (north-west quadrant) — street grid, towers, Neon Spire, arcades, garage.
  - **Desert Wasteland** (north-east quadrant) — dunes, rock fields, solar array, relay tower, crashed ship.
  - **Mountain Valley** (south-west quadrant) — peaks, forest, Mirror Lake, observatory, villages.
  - **Sky District** (south-east quadrant) — floating islands, elevated sky loops, Cloud Gate.
- Chunked streaming (250 m chunks, 12 × 12 grid) around the player.
- Physics colliders for terrain, roads, buildings and structures (Rapier trimesh, cuboid and cylinder).
- Drivable roads of several styles (city, arterial, highway, desert, mountain, sky, neon, void) with lane markings, kerbs and barriers.

### Vehicles
Eight original vehicles, each with its own 3D body, handling and stats:

| Vehicle | Class |
| --- | --- |
| STRYDE | Street |
| VORTEX | Supercar |
| PHANTOM | Hypercar |
| TITAN | Off-road |
| RETRO-X | Muscle |
| AETHER | Concept |
| PULSE | Electric |
| NOMAD | Rover |

Arcade physics: raycast suspension, traction, steering, handbrake drift, surface grip per surface, air time and slopes. High-speed driving is stable; off-road is slower and looser.

### Reality Shifter
- Three realities: **Origin** (normal world), **Cyber** (neon architecture, glowing roads, holo skyways, floating cubes) and **Void** (cosmic sky, monoliths, floating geometry, lower gravity).
- Real geometry and road sets change: Cyber and Void add their own drivable roads and ramps that do not exist in Origin.
- **Reality Mixer** (World Controller) mixes Architecture, Lighting, Sky and Gravity independently.
- Gravity affects the physics engine directly; low gravity gives longer jumps and floaty landings.

### ROADFORGE + World Builder
- 10 road tools: Straight, Curved, Spline, Intersection, Roundabout, Bridge, Tunnel, Ramp, Floating Road, Loop Road.
- 14 placeable world objects (neon arches, monoliths, billboards, towers, trees, ramps, garages and more).
- Snapping to ground, grid and other roads; curve left/right; width, length, elevation, curvature, lanes, surface material and colour.
- Select, move, rotate, scale, duplicate, delete, undo and redo.
- Custom worlds are saved in IndexedDB, load automatically, and can be exported/imported as JSON files.
- Custom roads are real drivable colliders and are added to the AI traffic graph.

### Vehicle Lab
- Live 3D preview with orbit, paint swatches, finish, wheels, stance, body kit, spoiler, decals, headlights, underglow, exhaust, handling presets and garage themes.
- Every change applies to the drivable vehicle. Equip & Drive from the garage.
- Saved custom configurations. Compare stats with any other vehicle.

### Ghost Traffic
- Record your own driving (10 Hz, up to 120 s) and save it as a translucent ghost vehicle.
- Ghosts replay previous journeys around you. Non-collidable.
- Opacity, colour, density and on/off controls. Replays can be converted to ghosts and back.
- Stored in IndexedDB; export/import as JSON.

### Replay Theatre
- Record full journeys and watch them in a dedicated theatre with playback bar: play/pause, restart, frame step, timeline scrub, 0.25×–4× speed, loop.
- Cameras: chase, side, top, cinematic and free orbit (drag, wheel, joystick pad).
- Hide UI for clean viewing, rename, export, delete and convert to ghost.

### Photo Mode
- Simulation pauses. Free camera with orbit and zoom, field of view, roll, exposure, contrast, saturation, colour temperature, depth-of-field look and six film presets.
- HUD is never included. Screenshot saves a PNG of the render (without HUD) to the device's downloads. No third-party services.

### World Controller
- Time of day, day/night cycle speed, weather (clear, cloudy, rain, fog, dust), rain intensity, fog, clouds, wind/particles, traffic density, gravity, road friction, simulation speed, ghost density and lighting.
- 8 world presets including Cosmic Void and Zero Gravity. Save and restore custom presets.
- Reality Mixer sliders plus saveable mix presets.

### World Map + Discovery Journal
- pannable/zoomable map with roads, regions and player marker.
- 17 optional landmarks. Discovery is optional and never required. Discoveries award GlitchCoins.

### World Snapshots
- Save the current world state (player position, vehicle, world settings, reality, custom world) under a name, then load, rename, duplicate, export, import or delete it. Stored in IndexedDB.

### GlitchCoins
- Earned only by playing: discovering landmarks, first visits to regions, and exploration milestones.
- Spent on cosmetics only (paints, finishes, wheels, underglow, certain world objects).
- No way to buy coins, no loot boxes, no timed rewards.

### Presentation
- Landing screen, pause menu, HUD (speedometer, gear, region, reality, coins, FPS, minimap, prompt), toasts, confirm dialogs.
- Seven camera modes for driving: chase, close chase, cockpit, hood, cinematic, top-down, free.
- Desktop + mobile/tablet touch controls (steering wheel or button steering, pedals, handbrake, virtual joystick for free cameras).
- Procedural Web Audio: engine (per vehicle type), wind, tyre screech, rain, ambience, UI clicks, reality transition whoosh and crash impacts. Unlocked on first tap/click.
- Graphics presets LOW / MEDIUM / HIGH / ULTRA plus AUTO recommendation, and dynamic resolution scaling.
- Save system: LocalStorage for settings/progress, IndexedDB for ghosts, replays, custom worlds and snapshots. Export/import save files. Reset progress.
- Friendly error screens for WebGL problems and startup failures, with a safe local-data reset.

---

## Controls

### Keyboard (defaults, remappable in Settings)

| Action | Key |
| --- | --- |
| Accelerate | W / ↑ |
| Brake / reverse | S / ↓ |
| Steer left / right | A D / ← → |
| Handbrake | Space |
| Camera | C |
| Reset car to road | R |
| World map | M |
| World Controller | O |
| ROADFORGE | B |
| Vehicle Lab | G |
| Photo Mode | P |
| Replay Theatre | T |
| Ghost manager | L |
| Cycle reality | F |
| Void reality | V |
| Pause menu | Esc |

Gamepads are read automatically (left stick drives, triggers accelerate/brake).

### Touch (tablet / phone)
- Steering wheel or ◀ ▶ buttons, GAS / BRAKE pedals and HANDBRAKE button.
- On-screen HUD buttons show extra panels (Photo, Reset, Map, Cam, World, REC, Pause).
- Drag the scene to look/orbit. Use the on-screen zoom + / − buttons in Photo and Theatre modes.
- Control size and opacity are adjustable in Settings.

---

## Project structure

```
index.html              entry HTML + boot screen + inline critical styles
public/favicon.svg      favicon
src/
  main.ts               boot, WebGL check, error recovery
  style.css             design system and all UI styles
  core/Game.ts          game orchestrator (modes, frame loop, APIs)
  world/                worldConfig, worldSettings, terrain, roads, chunks
  vehicles/             vehicleData, vehicleModel, vehiclePhysics
  physics/physics.ts    Rapier wrapper (colliders, raycasts, gravity)
  rendering/            quality presets, camera rig, environment, sky, weather
  reality/reality.ts    Origin / Cyber / Void + Reality Mixer + reality geometry
  traffic/traffic.ts    AI traffic on the road graph
  construction/         ROADFORGE + World Builder
  replay/recorder.ts    shared recording codec, Recorder, GhostManager, ReplayPlayer
  garage/garage.ts      Vehicle Lab 3D preview
  audio/audio.ts        procedural Web Audio
  controls/input.ts     keyboard, gamepad, virtual controls, remapping
  currency/currency.ts  GlitchCoins + cosmetic shop
  storage/save.ts       save schemas, validation, IndexedDB, export/import
  ui/                   ui.ts, hud.ts, dom.ts, garagePanel, forgePanel, replayPanels
  utilities/            math, spline sampling, storage helpers
tests/                  Vitest unit tests (pure logic)
.github/workflows/ci.yml  CI: typecheck, test, build
netlify.toml            Netlify build and redirects
DEVELOPMENT_STATUS.md   current status, verified facts, next steps
TESTING.md              how to test + test log
CHANGELOG.md            version history
```

## Storage keys

- LocalStorage `shiftdrive.save.v2` — settings, player progress.
- LocalStorage `shiftdrive.customWorldPresets` — saved World Controller presets.
- IndexedDB `shift-drive` → `kv` — `recordings.ghosts`, `recordings.replays`, `world.custom`, `world.snapshots`.

Clearing site data resets the game. Settings → Saves has Export, Import and Reset Progress.

## Tech

- three 0.188.0 (WebGL renderer)
- @dimforge/rapier3d-compat 0.21.0 (WASM physics, bundled locally)
- TypeScript 5.9, Vite 8, Vitest 5
- No UI framework, no analytics, no trackers, no external network calls at runtime.

## Credits and licence

Game design, code, vehicles, world and audio are original work created for Glitchworks Game Studio. All vehicle and place names are original. Third-party libraries keep their own licences (Three.js MIT, Rapier Apache-2.0).
