# SHIFT DRIVE — Testing Guide

## Automated tests

```bash
npm run typecheck   # TypeScript, src + tests
npm test            # Vitest unit tests
npm run build       # typecheck + production bundle
```

Current unit tests (27 tests, 4 files):

| File | Covers |
| --- | --- |
| `tests/spline.test.ts` | Even spline resampling, closed loops, Catmull-Rom smoothness (no NaN), ribbon width and upward-facing triangles, closest-sample lookup. |
| `tests/recording.test.ts` | Frame quantisation (integers, 6 values per frame), round-trip accuracy, interpolation, clamping outside the range, reality keys, malformed recording rejection, export/import bundle validation. |
| `tests/save.test.ts` | Eight vehicles present, config repair/clamping, settings defaults and clamping, player bounds, wrapped/bare save import, world settings clamping, Reality Mixer validation, custom world validation, GlitchCoins earn/buy/refuse, no real-money or random purchase API. |
| `tests/quality.test.ts` | LOW/MEDIUM/HIGH/ULTRA ordering, device recommendation, four-region quadrant lookup, finite terrain heights across the world. |

A GitHub Actions workflow (`.github/workflows/ci.yml`) runs the same three commands on every push and pull request to `main` and uploads `dist/` as an artifact.

## What automated tests do NOT cover

Unit tests cover pure logic only. Rendering, physics behaviour, audio, touch input, DOM flows and persistence are verified by hand (see the log below). There is no browser end-to-end test suite in the repository.

## Runtime verification log

### 2026-12-24 — headless Chromium, dev server, software WebGL, 1024 × 576, 20 FPS

Result: **no page errors, no failed network requests, no console errors** during the whole session.

Passed:

1. Boot → landing page shows; `window.__shiftDrive.debugState()` reports `ready: true, mode: "landing"`.
2. Drive Now → mode `play`, HUD visible, landing hidden.
3. Hold W: speed rose 0 → 60 km/h in ~3 s along the road; A/D steering changed heading and position. HUD speed text updated.
4. Reality: HUD CYBER button → `reality: "cyber"`, chip and active button update, sky and geometry visibly changed.
5. Esc → PAUSED modal; Esc → back to `play`.
6. Garage opens from code call with 3D canvas (Three.js r188) and 8 vehicle buttons; clicking VORTEX changed the preview title and selection.
7. Start replay recording, drive ~2.6 s, stop → saved "Journey 1" (3.2 s, 114 frames).
8. Open Theatre on that replay; playback time advanced; playback bar and orbit pad present; exit returns to play.
9. Photo Mode: panel with 6 presets; Take Screenshot → toast "Screenshot saved to your downloads."
10. ROADFORGE: drawer with 24 tool buttons; placed 2 road pieces; status "2 roads · 0 objects"; exit returns to play.
11. Create snapshot "Test Snap" → count 1.
12. Save replay as ghost → ghosts 1, toast "Journey added to Ghost Traffic."
13. Panels world / map / settings / ghosts / replay / snapshots / pause all rendered with expected headings and buttons; no errors.
14. Autosave, reload page → landing shows, Continue enabled, distance 158 m, 1 replay, 1 ghost, 1 snapshot restored from LocalStorage + IndexedDB.

Observed issue: in two early scripted runs the garage panel rendered empty while `mode` was `garage` (see DEVELOPMENT_STATUS.md, Known issues #1). Not reproduced in 5 later attempts.

### Not yet verified (needs a real device)

- Touch controls and tablet layout (portrait and landscape), on-screen steering wheel and buttons.
- Audio output and volume sliders.
- Gamepad input.
- Desert, Mountain and Sky regions at ground level; sky roads; lake; discovery/GlitchCoins earning.
- Cyber/Void reality roads and gravity behaviour while driving.
- Ghosts visibly driving in the world.
- ROADFORGE object tools, undo/redo, export/import, tunnel/ramp/loop/floating tools.
- Vehicle Lab purchase with coins, saved configs, equip and drive, themes.
- Theatre frame step, speed, loop, cameras, hide UI.
- Photo presets/sliders, depth of field, saved PNG contents.
- Snapshot load/rename/duplicate/export/import/delete.
- Settings rebinding, save export/import/reset, quality switching on real hardware.
- World Controller weather, presets, Reality Mixer.
- Netlify deploy and GitHub Actions run.

## Manual test checklist (recommended on the Android tablet)

1. Open the Netlify URL in Chrome. The boot bar fills and the landing page appears within a few seconds.
2. Tap Drive Now. Confirm the touch HUD: steering wheel (or ◀ ▶ after switching Steering style in Settings), GAS, BRAKE, HANDBRAKE, HUD buttons.
3. Hold GAS: car accelerates; drag the canvas to look around; use the wheel to follow a road.
4. Tap CYBER, then VOID: colors and sky change; in VOID the car jumps higher and lands softer.
5. Tap ⏸ → Garage. Rotate the preview by dragging. Change paint, wheels and handling. Tap Equip & Drive. Confirm the car in the world changed.
6. Tap ⏸ → ROADFORGE. Place a straight road and an object. Drive on the new road. Exit. Reload the page and confirm the custom road is still there.
7. Tap REC, drive for a few seconds, tap REC again. Open ⏸ → Replay Theatre and play it.
8. From the replay list, choose "Save as ghost". Drive and look for the translucent ghost.
9. Tap ⏸ → Photo Mode. Pick a film preset, zoom, take a screenshot. Check the Downloads folder.
10. Tap ⏸ → World Controller. Try Midnight Neon and Cosmic Void. Change gravity and check the car's behaviour.
11. Open Map and drive to a landmark; check the journal entry and GlitchCoins.
12. Reload the page: landing shows Continue with your car, position, coins and settings.
13. Settings → Saves: export, then import the file; Reset progress works after a confirmation dialog.
14. Rotate the tablet between portrait and landscape while driving and in the Garage.
