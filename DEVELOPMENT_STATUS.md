# SHIFT DRIVE — Development Status

Last updated: 2026-12-24
Version: 0.1.0
Branch: `main` (delivered through the GitHub integration; see "Delivery" below)

Legend: **Implemented** = code exists and is wired in · **Build verified** = typecheck/tests/production build pass · **Runtime verified** = observed working in a headless Chromium session through the dev server · **Untested** = not exercised yet.

---

## 1. Build and test status

| Check | Result |
| --- | --- |
| `tsc --noEmit` (src + tests) | Pass, 0 errors |
| `npm test` (Vitest, 4 files, 27 tests) | Pass, 27/27 |
| `npm run build` (tsc + vite build) | Pass. `dist/index.html`, `dist/assets/index-*.css` (~32 kB), `dist/assets/index-*.js` (~5.2 MB, mostly Rapier WASM inlined; gzip ~1.9 MB) |
| GitHub Actions CI (`.github/workflows/ci.yml`) | Added: Node 22, `npm ci`, typecheck, test, build, upload `dist` artifact. Present on `main`; check the repository's Actions tab for the run result. |
| Netlify deploy | **Not done.** Requires the owner to connect the repository in Netlify (the game cannot be deployed from this session). `netlify.toml` is ready. |

Build note: Vite prints two "INEFFECTIVE_DYNAMIC_IMPORT" notices (worldSettings, recorder). They are informational; the build succeeds. The JS bundle is large because `@dimforge/rapier3d-compat` embeds its WASM. Splitting the bundle into lazy chunks is a possible future optimisation, not a blocker.

---

## 2. Runtime verification log (2026-12-24)

Environment: headless Chromium via the cloud browser, Vite dev server, software WebGL, window 1024 × 576, no touch emulation, no audio device. About 20 FPS in software rendering; this is not a measure of tablet or GPU performance.

Verified working (observed behaviour, not just code):

| Flow | Observed |
| --- | --- |
| Boot and loading | Boot screen reaches the landing page, `ready: true`, no page errors, all modules return 200. |
| Landing page | Branding, title, stats, Drive Now / Continue, Garage, ROADFORGE, Replay Theatre, World Snapshots tiles, Settings button. Screenshot checked. |
| Start driving | Drive Now hides landing, shows HUD, spawns at Neon City (-500, -700). |
| Driving | W accelerates 0 → ~60 km/h in ~3 s on the road; A/D steer; position and HUD speedometer update; traffic vehicles present (16 active). |
| Camera | Chase camera follows the car; HUD camera button present. Other six modes are implemented but were not individually verified in the browser. |
| Reality switch | HUD CYBER button switches reality, sky/lighting/road glow/rings change, HUD chip and active button update. Screenshot checked. ORIGIN / VOID buttons present. |
| Pause | Esc opens PAUSED modal with 11 actions; Esc again resumes. Screenshot checked. |
| Garage (Vehicle Lab) | Opens with 3D preview canvas rendering (482 × 238 in test), 8 vehicle buttons, paint/finish/wheels/stance/compare/shop sections. Selecting VORTEX updated the preview title and selection. Screenshot checked. |
| Replay recording | REC recorded ~3.2 s (114 quantised frames), saved as "Journey 1", toast confirmed. |
| Replay Theatre | Opened the replay; playback time advanced (0:01 / 0:03); bottom bar with play/pause, restart, step, speed, loop, camera, hide UI, exit, timeline and orbit pad. Screenshot checked. |
| Photo Mode | Simulation paused, left drawer with 6 film presets and sliders, HUD hidden. Take Screenshot gave toast "Screenshot saved to your downloads." (the downloaded PNG file itself was not inspected). Screenshot of the panel checked. |
| ROADFORGE | Opened in paused-preview mode, drawer with ROAD TOOLS / WORLD BUILDER tabs and 10 road + 14 object tools; placed 2 road pieces (status showed "2 roads · 0 objects"); new road mesh visible in the scene. Screenshot checked. Exit returned to play. |
| Ghost Traffic | Converted the replay into a ghost ("Journey added to Ghost Traffic"); ghost list count 1. |
| World Snapshots | Created "Test Snap"; count 1. |
| Panels | World Controller, World Map + Journal, Settings, Ghost Traffic, Replay Theatre list, World Snapshots and Pause all rendered their DOM without errors. Map and World Controller screenshots checked. |
| Persistence | After a page reload: landing restored, Continue enabled, old distance (158 m), 1 replay, 1 ghost, 1 snapshot all survived (LocalStorage + IndexedDB). |
| Reset vehicle | R / reset returned the car to a road spot and driving continued. |

Not verified at runtime (Implemented, but **Untested**):

- Real touch controls on a phone/tablet (steering wheel, buttons steering, pedals, handbrake, HUD buttons on touch layout, portrait/landscape CSS). The cloud browser has no touch.
- Audible audio (engine, wind, ambience, UI tones, crash, reality whoosh). Headless browser has no sound output.
- Gamepad input.
- The other three world regions at ground level (Desert, Mountain, Sky), sky floating roads, Mirror Lake, region transitions, landmark discovery and GlitchCoins earning (coins stayed 0 in the test because no landmark was reached).
- Driving in Cyber/Void reality roads and ramps; Void low gravity feel.
- Ghosts visibly replaying in the world while driving.
- ROADFORGE object placement, undo/redo, selection, export/import, tunnel/ramp/floating tools, WORLD BUILDER tab, joystick cursor pad.
- Vehicle Lab: purchase flow with coins, saved configs, equip & drive, garage themes, mobile layout of the garage (two-column layout stacks below 980 px).
- Replay Theatre: frame step, speed change, loop, camera presets, scrubbing via the timeline, Hide UI.
- Photo Mode: film presets, sliders, depth-of-field, hide ghosts, orbit/zoom buttons, actual saved image contents.
- World Snapshots load/rename/duplicate/export/import/delete.
- Settings: rebinding keys, export/import/reset save file, storage usage, camera FOV/distance/shake, audio sliders, quality switching.
- World Controller: weather changes, presets, custom presets, Reality Mixer sliders and saved mix presets.
- The PNG downloaded by Photo Mode.
- Netlify deployment and the GitHub Actions workflow run.

---

## 3. Known issues and limitations

1. **Intermittent empty garage panel during automated testing.** Twice during rapid scripted panel transitions the garage panel DOM was empty while the mode was `garage`. It did not reproduce in 5 later attempts (including 3 identical repetitions), and the pause → Garage path works when clicked normally. If a player ever sees an empty garage, closing and reopening fixes it. Root cause not found yet.
2. **Bundle size.** Single JS chunk ~5.2 MB (gzip ~1.9 MB) because Rapier embeds WASM as base64. First load on a slow connection will take a few seconds after the boot screen appears.
3. **Software-renderer FPS.** ~20 FPS in the cloud browser with software WebGL at HIGH preset. Real GPU devices should be much faster; this has not been measured on the target tablet yet.
4. **No streetlights / rivers / waterfalls / drone camera.** Earlier planning notes mentioned these ideas. They are not in this build. Mirror Lake water is present; there are no rivers or waterfalls; there is no drone camera (7 driving camera modes exist).
5. **AI traffic** follows the road graph, keeps right-hand lanes, slows behind the player and other cars, and uses intersections. It does not obey traffic lights (there are no traffic lights) and does not drive on the sky loops during Origin reality unless the road graph includes them.
6. **Discovery / GlitchCoins** counters stayed at 0 in the short automated session. The logic exists (region visits, landmark proximity, exploration distance) and is unit-tested only indirectly; it has not been observed awarding coins at runtime.
7. **Garage compare `<select>`** appeared blank in one headless screenshot, but the DOM check showed the correct value and options. Likely a headless rendering quirk of native selects; verify on a real device.
8. **Title spacing.** The landing title is written "SHIFT" + "DRIVE" in one word with a colour change (no space). Intentional, but easy to change in `src/ui/ui.ts`.

---

## 4. Roadmap status

| Stage | Scope | Status |
| --- | --- | --- |
| 1. Foundation and playable core | Project setup, renderer, physics, player vehicle, camera, driving, HUD, landing | **Implemented, build verified, runtime verified** (desktop keyboard, headless) |
| 2. Open world and reality shifting | 4 regions, roads, chunk streaming, terrain, landmarks, traffic, Origin/Cyber/Void, Reality Mixer, World Controller | **Implemented, build verified.** City + Cyber visual switch runtime verified. Other regions, weather, mixer untested at runtime. |
| 3. Vehicles and garage | 8 vehicles, model builder, physics, Vehicle Lab, paint/wheels/stance, saved configs, shop | **Implemented, build verified.** Garage open + preview + vehicle switch runtime verified. Equip/save/shop untested at runtime. |
| 4. ROADFORGE and World Builder | 10 road tools, 14 objects, snapping, transform, undo/redo, save/load/export/import, drivable custom roads | **Implemented, build verified.** Placing 2 straight roads runtime verified. Remaining tools untested at runtime. |
| 5. Ghosts, replays, photo, snapshots | Ghost Traffic, Replay Theatre, Photo Mode, World Snapshots | **Implemented, build verified.** Record → save → theatre playback, ghost from replay, snapshot creation, photo panel + screenshot toast, persistence verified. Advanced controls untested. |
| 6. Polish, UI, audio, mobile | Design system, landing/pause/settings, HUD/minimap, touch controls, procedural audio, graphics presets, error screens | **Implemented, build verified.** Landing, HUD, pause, settings DOM, map, world controller runtime verified (desktop). Touch layout and audio untested. |
| 7. QA, docs, delivery | Unit tests, CI workflow, docs, GitHub delivery, Netlify readiness | Tests/CI/docs done. GitHub delivery via integration; Netlify connection is manual by the owner. |

---

## 5. Delivery

- Source of truth for deployment: repository `arhat2303-cpu/Shift-Drive`, branch `main`.
- Delivery method: the sandbox has no git push credentials, so the verified project archive (this exact working tree, without `node_modules`, `dist`, screenshots or secrets) was placed on `main` through a one-time GitHub Actions bootstrap workflow, invoked with the GitHub integration. The bootstrap workflow verified the archive's SHA-256, committed the files to `main`, removed itself, and is no longer part of the repository. The regular CI workflow (`.github/workflows/ci.yml`) runs on `main` from then on.
- The GitHub Actions CI result for the delivery commit is visible under the repository's Actions tab. At the time this file was written (just before delivery) CI had not yet run on GitHub.
- After the files are on `main`: open Netlify → Add new site → Import an existing project → GitHub → `arhat2303-cpu/Shift-Drive` → branch `main`. `netlify.toml` supplies the build command, publish directory, Node version and redirect.
- After Netlify is connected, every further commit to `main` redeploys automatically.
- No `node_modules`, `dist`, screenshots, secrets or tokens are committed; see `.gitignore`.

## 6. How to continue (for the next session or developer)

1. `npm install`, then `npm run dev` (port 5173). Open `http://localhost:5173`.
2. Quick smoke test: Drive Now → hold W; press F for Cyber; Esc → Garage; P for Photo; B for ROADFORGE; press REC in the HUD, stop, then T for Replay Theatre.
3. Highest-value next work, in order:
   - Test on the real Android tablet: touch controls, portrait/landscape layout, FPS at each graphics preset, audio unlock. This is the main unverified area.
   - Reproduce and fix the intermittent empty garage panel (see Known issues #1). A useful lead: in `Game.openPanel`, `ui.showPanel('garage')` is called before `mode` becomes `'garage'`; consider setting the mode first and adding a guard in `closePanelInternal` so only the matching panel layer is cleared.
   - Walk through the untested runtime list in section 2, especially ROADFORGE object placement, snapshot loading, discovery/GlitchCoins, and the other regions.
   - Optional polish: code-split the Rapier WASM, tune traffic and building density, add streetlights and river/waterfall scenery if desired.
4. Keep `DEVELOPMENT_STATUS.md`, `TESTING.md` and `CHANGELOG.md` current after each change. Run `npm run typecheck`, `npm test`, `npm run build` before committing.

## 7. Where things live

- Game orchestrator and all public game APIs: `src/core/Game.ts` (`window.__shiftDrive.debugState()` gives mode, fps, position, speed, reality, counts).
- World layout and coordinates: `src/world/worldConfig.ts`.
- Save keys: LocalStorage `shiftdrive.save.v2`, `shiftdrive.customWorldPresets`; IndexedDB `shift-drive` store `kv` (`recordings.ghosts`, `recordings.replays`, `world.custom`, `world.snapshots`).
- Tuning knobs: vehicle numbers in `src/vehicles/vehicleData.ts` (`maxSpeed` in m/s, `accel` in m/s²), quality budgets in `src/rendering/quality.ts`, world presets in `src/world/worldSettings.ts`.
