# ShadowGrid

A 60fps 2D top-down tactical stealth game and AI reasoning visualizer built with HTML5 Canvas, CSS3, and modular vanilla JavaScript (ES Modules, zero external runtime dependencies).

**Live Demo:** https://shreyashdhale06-sketch.github.io/shadowgrid/

## Overview

Infiltrate through 3 handcrafted tactical levels (*Facility Wing*, *Server Labyrinth*, and *Central Vault*) to reach the glowing **Extraction Zone** while four patrol guards hunt using a shared probabilistic **Belief Heatmap**, wall-blocked diffusion, negative-evidence clearing, and coordinated flanking.

- **Provable Anti-Cheat Information Barrier** — Guard AI never reads or holds a reference to the true `player` object.
- **5-State Guard FSM** — `PATROL` → `SUSPICIOUS` → `CHASE` → `SEARCH` → `RETURN` with corner-sliding steering, guard-to-guard separation, and articulated top-down rigs.
- **Shared Suspicion Heatmap (`BeliefMap`)** — Spikes to `1.0` on `SIGHT`, blooms `0.65–0.85` on `SOUND`, diffuses outward every `0.4s` within realistic walking radius blocked strictly by walls, and rapidly clears confirmed-empty tiles inside unobstructed raycasted vision cones.
- **Smart vs. Simple Mode (`M`)** — Instantly compare coordinated radio-relay + diffusion AI against baseline non-radio guards.
- **Crisp Raycasted Vision Cones** — Exact wall-corner vertex raycasting anchored to each guard's flashlight lens tip with sprint sway.
- **Procedural Web Audio SFX** — Zero external audio files (footsteps, metallic pebble bounce, radio squelch chirp, alert stings, chase tension pulse).
- **Automated Level Fairness Validator** — Runs BFS on level load to verify reachability, waypoints, and dead-end safety, surfaced via the **Level Verified** inspector badge.
- **Built-in Play-Test Log (`T`)** — Tracks rounds in `localStorage` with live Smart vs. Simple catch-rate comparison and 1-click **Export CSV (for Google Sheets)**.

## Controls

| Input | Action |
| --- | --- |
| `WASD` / Arrow Keys | Move |
| `Shift` | Sneak (crouch, quiet steps) |
| `Space` | Sprint (faster, louder footsteps) |
| `Left-Click` | Throw distraction pebble |
| `H` | Toggle suspicion heatmap overlay |
| `M` | Toggle `SMART AI` / `SIMPLE AI` mode |
| `R` | Instant round restart |
| `1` / `2` / `3` | Switch levels |
| `T` | Open Play-Test Log & CSV export drawer |
| `V` | Mute / unmute synthesized SFX |

## Anti-Cheat Information Barrier

Enforced structurally across separate ES modules:

```text
src/engine/world.js  ──(player + guards + sound)──►  src/engine/sensors.js
                                                             │
                                                frozen PerceptionEvent
                                               (SIGHT | SOUND | RADIO)
                                                             ▼
                                                   src/ai/guardAgent.js
                                                 + src/ai/beliefMap.js
```

- **`src/engine/world.js`** owns the true `player` state, level grid, pebbles, sound waves, and game loop. It never passes `player` or `this` to any guard or `BeliefMap`.
- **`src/engine/sensors.js`** is the **only** module permitted to compare true `player` coordinates against guard vision cones and hearing radii, emitting deeply frozen (`Object.freeze`) `PerceptionEvent` objects.
- **`src/ai/guardAgent.js`** never imports `world.js` or `sensors.js` and holds zero reference to `player`. Its `update(dt, beliefMap, squadTargets, mode, gridInfo, timestamp, peerPositions)` operates strictly on immutable `PerceptionEvent` history, the shared `BeliefMap`, sibling target claims/positions, and static wall geometry.

## Project Structure

```text
index.html
style.css
src/
  main.js
  engine/
    world.js
    sensors.js
    audio.js
  ai/
    beliefMap.js
    pathfinding.js
    guardAgent.js
  levels/
    levels.js
    validator.js
  render/
    renderer.js
    characterRenderer.js
  ui/
    hud.js
    telemetry.js
```

## Running Locally

Because ShadowGrid uses native ES Modules, serve it over HTTP rather than opening `index.html` directly via `file://`:

```bash
npx serve .
```

Or with Python:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/` in your browser.
