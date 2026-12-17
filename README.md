# Resident Evil 2 — R.P.D. Demo

A complete, playable browser clone of the **Resident Evil 2 Remake (2019)** feel, built with
**Three.js + vanilla JS** and **Vite**. No backend, no external assets — everything
(geometry, textures, audio) is generated procedurally at runtime.

## How to run

```bash
cd zombies
npm install
npm run dev
```

Then open the URL Vite prints (usually `http://localhost:5173`). Click **NEW GAME** to start
(or **CONTINUE** if you have a saved game).

Optional production build / headless tests:

```bash
npm run build && npm run preview   # serve the built bundle
node test/functional.mjs <url>     # 14 end-to-end checks (doors, key, shotgun, save, win, restart…)
node test/smoke.mjs <url>          # input + rendering smoke test (zero console errors)
```

## Controls

| Input | Action |
|---|---|
| Mouse | Look (pointer lock; camera is over-the-shoulder, third person) |
| `W A S D` | Move |
| `Shift` | Dodge roll (i-frames — invincible during the roll) |
| Left mouse | Fire |
| Right mouse (hold) | Aim (FOV snaps, crosshair appears, slower movement, tighter spread) |
| `R` | Reload (shotgun is manual — one shell at a time) |
| `E` | Interact: doors, items, typewriter |
| `1 / 2 / 3` | Pistol / Knife / Shotgun (once found) |
| `Q` | Cycle weapons |
| `C` | Swap camera shoulder (right by default) |
| `Tab` or `I` | Inventory (pauses the game; live EKG heart monitor) |
| `H` | Use First Aid Spray |

Click the canvas (or the pause overlay) to re-capture the mouse after Esc.

## What's in the demo

- **Level** — a section of the R.P.D.: a safe starting lobby (the zombies
  ignore you until you open its door), the entrance hall with reception desk,
  corridor with flickering fluorescents, two offices, and a save room with a
  typewriter. Openable doors, corpses, blood, papers, dark green/black palette,
  fog, film grain.
- **Weapons** — pistol (headshots deal 2.5× damage with a critical-hit sound cue), knife
  (stuns and knocks zombies back, slow swing), shotgun (found in the east office; 7 pellets,
  devastating up close, shell-by-shell reload). Limited ammo economy: ~20–30 pistol rounds and
  8 shells findable in the level.
- **Enemies** — 5 zombies including one crawler in the corridor. They wander, spot you by
  line of sight, charge, open doors, swipe for 25–35% damage, stagger from gut/leg hits, and
  fall over when killed.
- **Health** — health bar + heartbeat audio and red vignette at low HP. First Aid Spray
  (one at start, more findable) fully heals. Death → GAME OVER → restart from the entrance
  hall with zombies revived.
- **The locked door** — the entrance doors are locked. Find the **R.P.D. Key** on the desk in
  the west office to unlock them; walking out through the open doors wins the game.
- **Save room** — press `E` at the typewriter for a typing sound and a `localStorage` save.
  The main menu offers CONTINUE if a save exists.

## Assumptions & design notes

- **Checkpoint behavior on death (RE2-style):** restarting from GAME OVER restores the
  inventory snapshot of your last typewriter save if one exists; otherwise you keep your
  current gear. HP resets to full, zombies respawn, and you restart in the entrance hall.
- **Win condition:** unlock the entrance doors with the key, open them, and step into the
  porch alcove beyond them.
- **Audio** is 100% procedural WebAudio synthesis (gunshots, groans, heartbeat, typewriter,
  ambient drone…) — no downloads, no licensing concerns.
- **Graphics** are all procedural: canvas-generated textures for floors/walls, low-poly
  box-built characters, blob shadows, flickering light rigs, and fog for the claustrophobic feel.
- The `test/` folder and `puppeteer` dev-dependency exist only for the headless verification
  harness; the game itself needs nothing beyond `three` and `vite`.

## Project layout

```
index.html        HUD, overlays, styles
src/main.js       wiring: renderer, input, game loop, save/load, interaction
src/level.js      RPD geometry, doors, lights, pickups, typewriter
src/player.js     Leon model, movement/dodge, over-the-shoulder camera with wall collision
src/zombies.js    zombie AI (wander/LOS chase/attack/stagger/death) + crawler variant
src/weapons.js    pistol/knife/shotgun, reloads, hitscan, tracers, ammo economy
src/ui.js         HUD, inventory grid, EKG monitor, film grain, popups
src/audio.js      all procedural WebAudio SFX
src/collision.js  circle-vs-AABB collision helper
```# zombies
