# HANDOFF — Infinity Drift (دریفت بی‌نهایت) — for the next AI agent

Owner: GitHub user **blueqit** (Persian speaker; reply in Persian unless asked otherwise).
Written 2026-12-29 by the previous agent. Full engineering log: `PROGRESS.md` (same branch).

## 1. Repos and branches
- **blueqit/drift-infinity** — the main 3D game (this repo). Plain static Three.js PWA, no build step.
  - `main` = LIVE at https://blueqit.github.io/drift-infinity/ — v6.1 (2026-12-30, session 17), service worker version `2baaf0f850fe` (confirmed live). Previous: `29a8e3e` (v6, sw `9d76daec1d99`). Pushing to `main` deploys via `.github/workflows/pages.yml` (tests/ and tools/ are excluded from the site).
  - `v6-wip` = work branch; as of session 17 it equals main (all §4 work verified and shipped). Keep using it for work in progress, merge to main after tests.
- **blueqit/drift-infinity-pixel** — pixel-art variant. FINISHED. Owner said: do not work on it.
- Commit author used so far: `blueqit <364551938+blueqit@users.noreply.github.com>`.

## 2. Product rules (owner's requirements — keep)
- Persian-first bilingual UI: fa (RTL, Vazirmatn font) default + en. Every new string needs both.
- Offline PWA: every shipped file must be in the precache list → after any file change run `node tools/build-sw.mjs` (bumps sw version). Cache/storage prefix `driftinf.`.
- No nitro (removed in v5.1 on purpose). No Peykan car. 5 vehicles: supercar, muscle, rally, truck, SUV.
- Phones (iPhone especially) must stay smooth; settings changes must never freeze.
- Owner gave full creative freedom: "final version, an absolute masterpiece". Graphics reference: https://imperatoranton.github.io/severny-les/minus-34.html#rally ; GUI ideas: https://opengame.io/gui (borrow ideas, never assets).

## 3. What v6 contains (live)
- Boots into a 3D garage (`js/render/garage.js`): turntable, epoxy floor mirror, hex LED ceiling, lift; left/right arrows switch cars; settings in a corner; START at bottom. Old menu removed.
- Start sheet (`#startSheet`): mode free/drift, weather, time, traffic off/light/heavy, road two-way/one-way. Auto weather/day cycles removed (settings v7 migration).
- Customise (`js/game/parts.js`, `js/render/partsGeo.js`, `js/render/engineBay.js`): camera flies to each part; engine bay opens; intake, turbo, exhaust, brakes, suspension, wheels, tyres, spoiler, paint finish, livery, tint, caliper/livery colours. Parts affect physics and sound.
- Cockpit: rebuilt wipers, windscreen water shader (drops, wiper clears, faint smear arc), symmetric bonnet.
- Freeze fix: graphics changes debounced 320 ms, materials recompiled only on shader-tier change (compileAsync only if KHR_parallel_shader_compile exists).
- Touch analogue gas/brake sliders (default) or pedals.

## 4. (DONE in session 17, shipped as v6.1) formerly unfinished work on `v6-wip`
Tested on a snapshot (smoke, e2e_offline, garage_still, all devices phases PASS) but the LAST edits to `js/camera.js`, `js/main.js`, `js/render/cockpit.js`, `js/render/vehicles.js` were made after that snapshot and are NOT yet tested:
1. **Live bug fix:** on Medium+ (cabin mirror on) a dark ghost-dash box covered the gauges in cockpit view — `setExteriorVisible` in vehicles.js now keeps ghost/exterior-wiper parts hidden while inside. IMPORTANT, ship this.
2. Exhaust customise camera moved to the right-rear (lift posts blocked it); truck aims at its stacks.
3. Rotate-to-landscape prompt hidden in the garage (portrait garage works); garage lens widens near walls; Engine/Wheels/Brakes cameras pulled back.
4. Cockpit detail pass: door stitching as thin dashed thread (was a bright blue bar), upper door trim + padded door top, rebuilt vents (round chrome on muscle), fine wood grain, leather/dash micro-grain, shorter rally lever, truck gauge hood shallower + look-down, steering wheel switch pads, finer gauge ticks, door mirrors show the road (not truck yet), less sky reflection on cabin materials.
5. Cockpit camera looks lower on wide phones so gauges clear the bottom HUD bar.

## 5. Next steps — 1-4 DONE in session 17 (see PROGRESS.md s17); 5 still open, plus: cockpit view is ~10% heavier than v5.1 on phones (extra draw calls/tris from the v6 cockpit detail) -> trim/bake
1. Set up env (§6). Run all tests on `v6-wip`; view cockpit shots of all 5 cars (clear day, rain, night, snow, sunset) at 844x390 Low fa and desktop. Check: gauges visible, no blue/pale strip on doors, wipers sweep on the glass with streaks, bonnet straight.
2. Fix what fails → `node tools/build-sw.mjs` → merge into `main` → push → confirm live `sw.js` shows the new version.
3. Measure longest main-thread block when changing preset/shadows/resolution on a phone viewport; target < 150 ms.
4. Perf vs v5.1 (`tests/perf5.mjs`, run with nothing else running): phone Low, phone Medium, desktop Medium. v5.1 = commit `0c96c33`.
5. Further polish ideas: truck door-mirror view, richer dash materials, exterior detail, real-device FPS check by the owner.

## 6. Dev environment (headless, swiftshader WebGL ~0.5 fps — slow but works)
```
mkdir -p /tmp/tools && cd /tmp/tools && npm i playwright && npx playwright install chromium && sudo npx playwright install-deps chromium
mkdir -p /tmp/srv && ln -s "$PWD_OF_REPO" /tmp/srv/drift-infinity
python3 -m http.server 8080 --directory /tmp/srv &     # game at http://localhost:8080/drift-infinity/
```
- Node unit tests: `node tests/<name>.test.mjs` (physics, vehicles, rpm_needle, world, longroad, drive, barrier, parts).
- Browser tests (playwright, need the server): smoke, garage_still, garage_parts, features, e2e_drive, e2e_offline, offline_vehicle, devices (args: `dev lang shotDir phase`), sightline, v5_features, timecycle. Screenshots: `tests/shot.mjs` / `shot2.mjs`.
- Tests are slow (minutes); run them one at a time, perf only alone. Never `pkill -f` from a tool shell (kills itself); kill by PID.
- Known flaky: garage_still "car drives" check is timing-based — rerun alone before treating as a failure.

## 7. Known older issues
Desert dirt-road edges a bit grey; menu logo uses "∞"; real-phone FPS never measured; Cloudflare Pages/obfuscation undecided.
