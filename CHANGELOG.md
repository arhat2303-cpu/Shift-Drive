# Changelog

All notable changes to SHIFT DRIVE are listed here. Format follows Keep a Changelog; versions use SemVer.

## [0.1.0] — 2026-12-24

First complete public build by Glitchworks Game Studio.

### Added

- **World**: 3000 × 3000 m open world with four regions (Neon City, Desert Wasteland, Mountain Valley, Sky District) around a central Crossroads hub; procedural terrain with Mirror Lake; chunk streaming (250 m chunks); drivable road network with lane markings, kerbs and barriers; 17 discoverable landmarks; garages.
- **Physics**: Rapier 0.21 world with trimesh terrain and road colliders, cuboid building colliders and cylinder island colliders; raycast queries for suspension and ground detection.
- **Vehicles**: eight original vehicles (STRYDE, VORTEX, PHANTOM, TITAN, RETRO-X, AETHER, PULSE, NOMAD) with procedural 3D bodies, cockpits, wheels, lights, spoilers, decals, underglow and per-vehicle handling.
- **Driving**: raycast suspension, traction and steering, handbrake drift, surface grip, gears and RPM, air time, impact detection.
- **Reality system**: Origin, Cyber and Void realities that change architecture materials, lighting, sky, road sets, added geometry and gravity; reality-only drivable roads and ramps; Reality Mixer with independent Architecture, Lighting, Sky and Gravity channels; saved mix presets.
- **World Controller**: time of day, day/night cycle, weather, rain, fog, clouds, wind, traffic density, gravity, road friction, simulation speed, ghost density, lighting; eight world presets; custom preset save.
- **AI traffic**: road-graph traffic with intersections, right-hand lanes, player-aware slowdown, reality-aware visuals.
- **ROADFORGE + World Builder**: ten road tools, fourteen placeable objects, ground/grid/road snapping, curve and lane controls, materials and colours, select/move/rotate/scale/duplicate/delete, undo/redo, IndexedDB save, JSON export/import, drivable custom roads with traffic routing.
- **Vehicle Lab**: live 3D garage preview, paint, finish, wheels, stance, body kit, spoiler, decals, headlights, underglow, exhaust, handling presets, garage themes, saved configurations, stat comparison, cosmetic shop.
- **Ghost Traffic**: record journeys at 10 Hz (up to 120 s), replay them as translucent ghosts, opacity/colour/density settings, convert replays to ghosts and back, export/import, IndexedDB storage.
- **Replay Theatre**: recording list, playback bar (play, pause, restart, frame step, timeline, 0.25×–4× speed, loop), five camera presets including free orbit, hide-UI mode, rename/export/delete, save as ghost.
- **Photo Mode**: pause + free camera, FOV, roll, exposure, contrast, saturation, colour temperature, depth-of-field look, six film presets, HUD-free PNG screenshot.
- **World Map + Discovery Journal**: pan/zoom map, region info, optional discovery journal.
- **World Snapshots**: save, load, rename, duplicate, export, import and delete world states.
- **GlitchCoins**: earn-only currency from exploration and discovery; cosmetic-only shop; no purchases, no gambling.
- **Seven camera modes**: chase, close chase, cockpit, hood, cinematic, top-down, free.
- **UI**: landing page, pause menu, HUD with speedometer, gear, minimap, region, reality, coins, FPS, prompts and camera/reality buttons; settings with key rebinding, camera, audio, graphics and save management; toasts and confirm dialogs; touch controls and responsive layout.
- **Audio**: procedural Web Audio engine (per vehicle type), wind, screech, rain, ambience, UI tones, reality transition, crash.
- **Graphics**: LOW/MEDIUM/HIGH/ULTRA presets, AUTO recommendation, dynamic resolution.
- **Saves**: LocalStorage settings/progress, IndexedDB recordings/custom worlds/snapshots, export/import, reset.
- **Robustness**: WebGL check, startup error screen with reload and safe reset, import validation for saves, recordings, snapshots and worlds.
- **Project**: Vite 8 + TypeScript 5.9 + Vitest 5, 27 unit tests, GitHub Actions CI workflow, Netlify configuration, README, TESTING, DEVELOPMENT_STATUS, CHANGELOG.
