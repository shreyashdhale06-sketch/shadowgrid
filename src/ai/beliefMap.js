/**
 * ShadowGrid — Shared Suspicion Heatmap (BeliefMap)
 *
 * Stores the guards' shared probabilistic belief over where an intruder might be.
 * Strictly updated ONLY from immutable `PerceptionEvent` objects and
 * negative-evidence clearing from unobstructed guard vision cones.
 *
 * Never reads or holds a reference to `player`.
 */

import { isWallTile } from '../levels/levels.js';

const DIRS_4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export class BeliefMap {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.size = cols * rows;
    this.prob = new Float32Array(this.size);
    this.displayProb = new Float32Array(this.size); // Smooth visual lerp
    this.nextProb = new Float32Array(this.size);
    this.diffusionTimer = 0;
    this.diffusionInterval = 0.4; // Exact spec: diffuse every 0.4s
    this.maxDiffusionSteps = 7; // Active spreading over ~2.8s + hold -> crisp 3-5s demo cloud
    this.maxDiffusionRadius = 5.4;
    this.diffusionSteps = 0;
    this.postSpreadTimer = 0;
    this.anchorTile = null;
    this.lastSightTime = -999;
    this.lastHotTile = null;
    this.lastDiffusionPulse = 0;
    this.sightActive = false;
  }

  reset() {
    this.prob.fill(0);
    this.displayProb.fill(0);
    this.nextProb.fill(0);
    this.diffusionTimer = 0;
    this.diffusionSteps = 0;
    this.postSpreadTimer = 0;
    this.anchorTile = null;
    this.lastSightTime = -999;
    this.lastHotTile = null;
    this.lastDiffusionPulse = 0;
    this.sightActive = false;
  }

  idx(tx, ty) {
    return ty * this.cols + tx;
  }

  inBounds(tx, ty) {
    return tx >= 0 && ty >= 0 && tx < this.cols && ty < this.rows;
  }

  getProb(tx, ty) {
    if (!this.inBounds(tx, ty)) return 0;
    return this.prob[this.idx(tx, ty)];
  }

  /**
   * Spike probability to 1.0 at last seen tile and reset diffusion wave budget.
   */
  spikeSight(tx, ty, timestamp, grid) {
    if (!this.inBounds(tx, ty) || isWallTile(grid, tx, ty)) return;
    this.prob[this.idx(tx, ty)] = 1.0;
    this.lastSightTime = timestamp;
    this.lastHotTile = { x: tx, y: ty };
    this.anchorTile = { x: tx, y: ty };
    this.diffusionSteps = 0;
    this.postSpreadTimer = 0;
    this.sightActive = true;
    this.diffusionTimer = this.diffusionInterval;
  }

  /**
   * Localized probability bloom (0.65–0.85 peak) on SOUND events.
   * Respects walls strictly via 2-step BFS flood.
   */
  addSound(tx, ty, confidence, grid) {
    if (!this.inBounds(tx, ty)) return;
    const peak = Math.max(0.65, Math.min(0.85, confidence));
    if (!isWallTile(grid, tx, ty)) {
      const i = this.idx(tx, ty);
      this.prob[i] = Math.max(this.prob[i], peak);
      this.lastHotTile = { x: tx, y: ty };
      // Re-center anchor if this sound is fresher/stronger than current active wave
      if (!this.anchorTile || this.diffusionSteps >= this.maxDiffusionSteps || peak >= 0.78) {
        this.anchorTile = { x: tx, y: ty };
        this.diffusionSteps = 0;
        this.postSpreadTimer = 0;
      }
    }

    // Small flood-fill bloom blocked by walls
    const visited = new Set();
    const queue = [{ x: tx, y: ty, d: 0 }];
    visited.add(this.idx(tx, ty));

    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur.d >= 2) continue;
      for (const [dx, dy] of DIRS_4) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (!this.inBounds(nx, ny) || isWallTile(grid, nx, ny)) continue;
        const ni = this.idx(nx, ny);
        if (visited.has(ni)) continue;
        visited.add(ni);
        const val = peak * (cur.d === 0 ? 0.52 : 0.24);
        this.prob[ni] = Math.max(this.prob[ni], val);
        queue.push({ x: nx, y: ny, d: cur.d + 1 });
      }
    }
  }

  /**
   * Negative evidence clearing: every tile currently inside ANY guard's
   * unobstructed raycasted vision cone rapidly decays to 0.0 ("confirmed empty").
   */
  clearVisible(visibleTileSets, dt) {
    const decayRate = 5.5; // Reaches ~0 in ~0.35s
    const factor = Math.exp(-decayRate * dt);
    for (const set of visibleTileSets) {
      for (const cellIdx of set) {
        if (this.prob[cellIdx] > 0) {
          this.prob[cellIdx] *= factor;
          if (this.prob[cellIdx] < 0.015) this.prob[cellIdx] = 0;
        }
      }
    }
  }

  /**
   * Step belief map:
   *  - When mode === 'SMART' and sight is broken, diffuse probability outward every 0.4s.
   *  - When mode === 'SIMPLE', disable diffusion and let heat fade quickly.
   *  - Smoothly interpolate `displayProb` for 60fps heatmap rendering.
   */
  update(dt, grid, mode, anySightThisFrame, timestamp) {
    this.sightActive = anySightThisFrame;

    // Smooth decay: linger clearly while cloud expands (~3-4s), then gently fade away
    if (mode === 'SMART' && !anySightThisFrame && this.diffusionSteps >= this.maxDiffusionSteps) {
      this.postSpreadTimer += dt;
    } else if (anySightThisFrame) {
      this.postSpreadTimer = 0;
    }
    const ambientDecay =
      mode === 'SIMPLE'
        ? 0.55
        : this.postSpreadTimer > 1.2
        ? 0.068
        : 0.024;
    for (let i = 0; i < this.size; i++) {
      if (this.prob[i] > 0) {
        this.prob[i] = Math.max(0, this.prob[i] - ambientDecay * dt);
        if (this.prob[i] < 0.01) this.prob[i] = 0;
      }
    }

    if (mode === 'SMART' && !anySightThisFrame) {
      this.diffusionTimer -= dt;
      if (this.diffusionTimer <= 0) {
        this.diffusionTimer = this.diffusionInterval;
        if (this.diffusionSteps < this.maxDiffusionSteps) {
          const diffused = this._diffuseOnce(grid);
          if (diffused) {
            this.diffusionSteps++;
            this.lastDiffusionPulse = timestamp;
          }
        }
      }
    } else if (anySightThisFrame) {
      this.diffusionTimer = this.diffusionInterval;
    }

    // Visual smoothing at 60fps
    const lerpRate = Math.min(1, dt * 10);
    for (let i = 0; i < this.size; i++) {
      this.displayProb[i] += (this.prob[i] - this.displayProb[i]) * lerpRate;
      if (this.displayProb[i] < 0.004 && this.prob[i] === 0) {
        this.displayProb[i] = 0;
      }
    }
  }

  /**
   * Wall-blocked diffusion step tuned to realistic walking radius behind cover:
   *  - Expands every 0.4s up to `maxDiffusionSteps` (5 waves ≈ 5.2-tile radius max)
   *  - Retains strong crimson/amber mass near the last known spot & pillar corners
   *  - Softly attenuates outer edge so it never floods the entire map
   */
  _diffuseOnce(grid) {
    let anyActive = false;
    const cutoff = 0.055;
    const anchor = this.anchorTile;
    this.nextProb.fill(0);

    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const i = this.idx(x, y);
        const p = this.prob[i];
        if (p < cutoff || isWallTile(grid, x, y)) continue;
        anyActive = true;

        const distFromAnchor = anchor ? Math.hypot(x - anchor.x, y - anchor.y) : 0;
        const retain = Math.max(0.78, 0.94 - distFromAnchor * 0.028);
        this.nextProb[i] = Math.max(this.nextProb[i], p * retain);

        for (const [dx, dy] of DIRS_4) {
          const nx = x + dx;
          const ny = y + dy;
          if (!this.inBounds(nx, ny) || isWallTile(grid, nx, ny)) continue;

          const nd = anchor ? Math.hypot(nx - anchor.x, ny - anchor.y) : 1;
          if (anchor && nd > this.maxDiffusionRadius) continue;

          const edgeFade = nd <= 2.4 ? 0.84 : Math.max(0.46, 0.84 - (nd - 2.4) * 0.12);
          const pushed = p * edgeFade;
          if (pushed < cutoff) continue;

          const ni = this.idx(nx, ny);
          this.nextProb[ni] = Math.max(this.nextProb[ni], pushed);
        }
      }
    }

    if (anyActive) {
      for (let i = 0; i < this.size; i++) {
        this.prob[i] = Math.min(1.0, this.nextProb[i]);
      }
    }
    return anyActive;
  }

  getPeakCell() {
    let bestVal = 0;
    let bestX = -1;
    let bestY = -1;
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const v = this.prob[this.idx(x, y)];
        if (v > bestVal) {
          bestVal = v;
          bestX = x;
          bestY = y;
        }
      }
    }
    return bestVal > 0.04 ? { x: bestX, y: bestY, prob: bestVal } : null;
  }

  getTotalMass() {
    let sum = 0;
    for (let i = 0; i < this.size; i++) sum += this.prob[i];
    return sum;
  }

  /**
   * Coordinated Multi-Guard Search scoring formula:
   *   score = probability / (1 + distance * 0.15)
   * Penalizes tiles already claimed within a 3-tile radius by another guard.
   */
  pickSearchTarget(guardId, guardTileX, guardTileY, squadTargets, grid) {
    let bestScore = 0;
    let best = null;

    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        if (isWallTile(grid, x, y)) continue;
        const p = this.prob[this.idx(x, y)];
        if (p < 0.07) continue;

        const dist = Math.hypot(x - guardTileX, y - guardTileY);
        let score = p / (1 + dist * 0.15);

        // Penalize cells within 3-tile radius of another guard's claimed tile
        for (const [otherId, claim] of squadTargets.entries()) {
          if (otherId === guardId || !claim) continue;
          const claimDist = Math.hypot(x - claim.x, y - claim.y);
          if (claimDist <= 3.0) {
            score *= 0.14 + (claimDist / 3.0) * 0.2;
          }
        }

        // Mild preference not to pick the exact tile we're standing on
        if (dist < 0.8) score *= 0.3;

        if (score > bestScore) {
          bestScore = score;
          best = { x, y, prob: p, score };
        }
      }
    }

    return best;
  }
}
