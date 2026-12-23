/**
 * ShadowGrid — Guard AI Agent (5-State Tactical FSM)
 *
 * ============================================================================
 * INFORMATION BARRIER AUDIT BOUNDARY
 * ============================================================================
 * THIS MODULE MUST NEVER:
 *  - Import `world.js` or `sensors.js`
 *  - Hold a reference to `player` or `world`
 *  - Receive true player coordinates outside of immutable `PerceptionEvent`
 *
 * Every guard's `update(dt, beliefMap, squadTargets, mode, gridInfo)` operates
 * strictly on:
 *  1. Its own previously received `PerceptionEvent` memory
 *  2. The shared `BeliefMap` probability grid
 *  3. Other guards' claimed target tiles (`squadTargets`)
 *  4. Static wall geometry (`gridInfo`: `{ grid, cols, rows, tileSize }`)
 * ============================================================================
 */

import { findPath } from './pathfinding.js';
import { isWallTile } from '../levels/levels.js';

export const GUARD_STATE = Object.freeze({
  PATROL: 'PATROL',
  SUSPICIOUS: 'SUSPICIOUS',
  CHASE: 'CHASE',
  SEARCH: 'SEARCH',
  RETURN: 'RETURN',
});

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngle(current, target, maxDelta) {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxDelta) return target;
  return normalizeAngle(current + Math.sign(diff) * maxDelta);
}

export class GuardAgent {
  constructor({ id, callsign, accent, waypoints, tileSize }) {
    this.id = id;
    this.callsign = callsign;
    this.accent = accent;
    this.waypoints = waypoints.map((w) => ({ x: w.x, y: w.y }));
    this.tileSize = tileSize;

    const start = this.waypoints[0];
    this.x = (start.x + 0.5) * tileSize;
    this.y = (start.y + 0.5) * tileSize;
    this.vx = 0;
    this.vy = 0;
    this.speed = 0;
    this.radius = tileSize * 0.3;

    // Smooth orientation & head sweep
    const second = this.waypoints[1] || start;
    this.angle = Math.atan2(second.y - start.y, second.x - start.x);
    this.headOffset = 0;
    this.scanPhase = Math.random() * Math.PI * 2;

    // Gait animation & dynamic flashlight sway
    this.gaitPhase = Math.random() * Math.PI * 2;
    this.leanAmount = 0;
    this.flashlightSway = 0;
    this.turnLag = 0;
    this.prevAngle = this.angle;

    // Anti-stuck corner-sliding tracker
    this.stuckTimer = 0;
    this.slideDir = 1;
    this.lastPosX = this.x;
    this.lastPosY = this.y;

    // Optics & Acoustics (used by sensors.js & renderer.js)
    this.fovRad = (74 * Math.PI) / 180;
    this.visionRange = tileSize * 6.4;
    this.hearingRange = tileSize * 5.6;

    // Speed profile (pixels/sec)
    this.speeds = {
      PATROL: tileSize * 1.95,
      SUSPICIOUS: tileSize * 2.35,
      CHASE: tileSize * 3.45,
      SEARCH: tileSize * 2.55,
      RETURN: tileSize * 2.1,
    };

    // 5-State FSM
    this.state = GUARD_STATE.PATROL;
    this.stateTimer = 0;
    this.waypointIndex = 1 % this.waypoints.length;
    this.path = [];
    this.repathTimer = 0;
    this.targetTile = null;
    this.lastKnownTile = null;
    this.lastSawTime = -999;
    this.sawThisTick = false;

    // Alert & Radio visuals
    this.alertIcon = null; // '?' | '!' | null
    this.alertPopupTimer = 0;
    this.radioPulseTimer = 0;
    this.lastRadioBroadcastTime = -999;
    this.suspicionLevel = 0; // 0..1 visual meter

    // Search tracking
    this.searchDuration = 0;
    this.searchPauseTimer = 0;
    this.lostSightLogged = false;
  }

  /**
   * Combined angle of body + cautious head sweep + dynamic sprint flashlight sway.
   */
  getEyeAngle() {
    return normalizeAngle(this.angle + this.headOffset + this.flashlightSway);
  }

  getTileX() {
    return Math.floor(this.x / this.tileSize);
  }

  getTileY() {
    return Math.floor(this.y / this.tileSize);
  }

  /**
   * Consumes immutable PerceptionEvent objects produced by sensors.js (or RADIO dispatch).
   * Returns { radioBroadcast, logs, sfx } for world.js to route.
   */
  receivePerception(event, mode, timestamp) {
    const out = { radioBroadcast: null, logs: [], sfx: [] };

    if (event.type === 'SIGHT') {
      const wasChase = this.state === GUARD_STATE.CHASE;
      this.sawThisTick = true;
      this.lastSawTime = timestamp;
      this.lastKnownTile = { x: event.tileX, y: event.tileY };
      this.targetTile = { x: event.tileX, y: event.tileY };
      this.suspicionLevel = 1.0;
      this.lostSightLogged = false;
      this.searchDuration = 0;

      if (!wasChase) {
        this._enterState(GUARD_STATE.CHASE);
        this.alertIcon = '!';
        this.alertPopupTimer = 1.1;
        out.sfx.push('alert');
        out.logs.push(`visual lock on target at (${event.tileX},${event.tileY}) — engaging`);
      }

      // Broadcast RADIO alert in SMART mode (throttled every 2.2s so radio arcs feel clean)
      if (mode === 'SMART' && timestamp - this.lastRadioBroadcastTime > 2.2) {
        this.lastRadioBroadcastTime = timestamp;
        this.radioPulseTimer = 1.1;
        out.sfx.push('radio');
        out.radioBroadcast = {
          type: 'RADIO',
          tileX: event.tileX,
          tileY: event.tileY,
          worldX: event.worldX,
          worldY: event.worldY,
          timestamp,
          confidence: 0.96,
          sourceGuardId: this.id,
          detail: 'confirmed visual sighting',
        };
        out.logs.push(`broadcasting RADIO contact at (${event.tileX},${event.tileY})`);
      }
      return out;
    }

    if (event.type === 'SOUND') {
      if (this.state === GUARD_STATE.CHASE) return out;
      this.lastKnownTile = { x: event.tileX, y: event.tileY };
      this.targetTile = { x: event.tileX, y: event.tileY };
      this.suspicionLevel = Math.max(this.suspicionLevel, event.confidence);
      this.searchDuration = 0;
      this.lostSightLogged = false;

      if (this.state !== GUARD_STATE.SUSPICIOUS) {
        this._enterState(GUARD_STATE.SUSPICIOUS);
        this.alertIcon = '?';
        this.alertPopupTimer = 1.0;
        out.sfx.push('suspicious');
      } else {
        this.stateTimer = 0;
      }

      out.logs.push(
        `heard ${event.detail || 'noise'} at (${event.tileX},${event.tileY}) [${Math.round(
          event.confidence * 100
        )}%]`
      );

      // In SMART mode, loud high-confidence sounds also alert nearby squad via RADIO
      if (
        mode === 'SMART' &&
        event.confidence >= 0.78 &&
        timestamp - this.lastRadioBroadcastTime > 3.5
      ) {
        this.lastRadioBroadcastTime = timestamp;
        this.radioPulseTimer = 0.95;
        out.sfx.push('radio');
        out.radioBroadcast = {
          type: 'RADIO',
          tileX: event.tileX,
          tileY: event.tileY,
          worldX: event.worldX,
          worldY: event.worldY,
          timestamp,
          confidence: event.confidence * 0.92,
          sourceGuardId: this.id,
          detail: event.detail || 'acoustic contact',
        };
      }
      return out;
    }

    if (event.type === 'RADIO') {
      // SIMPLE mode completely ignores radio alerts
      if (mode === 'SIMPLE') return out;
      if (event.sourceGuardId === this.id) return out;
      if (this.state === GUARD_STATE.CHASE) return out;

      this.lastKnownTile = { x: event.tileX, y: event.tileY };
      this.suspicionLevel = Math.max(this.suspicionLevel, 0.75);
      this.radioPulseTimer = 0.85;
      this.searchDuration = 0;
      this.lostSightLogged = false;

      if (this.state === GUARD_STATE.PATROL || this.state === GUARD_STATE.RETURN) {
        this._enterState(GUARD_STATE.SEARCH);
        this.targetTile = null; // Force coordinated BeliefMap split pick!
        this.alertIcon = '?';
        this.alertPopupTimer = 0.9;
        out.logs.push(
          `acknowledged ${event.sourceGuardId} radio — moving to flank (${event.tileX},${event.tileY})`
        );
      } else if (this.state === GUARD_STATE.SUSPICIOUS) {
        this._enterState(GUARD_STATE.SEARCH);
        this.targetTile = null;
      }
      return out;
    }

    return out;
  }

  _enterState(next) {
    this.state = next;
    this.stateTimer = 0;
    this.repathTimer = 0;
    this.searchPauseTimer = 0;
  }

  /**
   * Main AI update tick.
   * ZERO access to `player` or `world`.
   * Optional `peerPositions` contains ONLY sibling guards' `{ id, x, y }` for separation.
   */
  update(dt, beliefMap, squadTargets, mode, gridInfo, timestamp, peerPositions = []) {
    const { grid, cols, rows, tileSize } = gridInfo;
    const logs = [];
    this.stateTimer += dt;
    this.repathTimer -= dt;
    if (this.alertPopupTimer > 0) this.alertPopupTimer = Math.max(0, this.alertPopupTimer - dt);
    if (this.radioPulseTimer > 0) this.radioPulseTimer = Math.max(0, this.radioPulseTimer - dt);

    const gtx = this.getTileX();
    const gty = this.getTileY();

    // Update FSM state transitions
    if (this.state === GUARD_STATE.PATROL) {
      this.suspicionLevel = Math.max(0, this.suspicionLevel - dt * 0.4);
      const wp = this.waypoints[this.waypointIndex];
      if (this.path.length === 0 || this.repathTimer <= 0) {
        this.path = findPath(grid, cols, rows, gtx, gty, wp.x, wp.y);
        this.repathTimer = 1.5;
      }
      if (Math.hypot(this.x - (wp.x + 0.5) * tileSize, this.y - (wp.y + 0.5) * tileSize) < tileSize * 0.35) {
        this.waypointIndex = (this.waypointIndex + 1) % this.waypoints.length;
        this.path = [];
      }
    } else if (this.state === GUARD_STATE.CHASE) {
      const timeSinceSight = timestamp - this.lastSawTime;
      if (this.lastKnownTile && (this.repathTimer <= 0 || this.sawThisTick)) {
        this.targetTile = { ...this.lastKnownTile };
        this.path = findPath(grid, cols, rows, gtx, gty, this.targetTile.x, this.targetTile.y);
        this.repathTimer = 0.25;
      }

      const distToLKP = this.targetTile
        ? Math.hypot(
            this.x - (this.targetTile.x + 0.5) * tileSize,
            this.y - (this.targetTile.y + 0.5) * tileSize
          )
        : 0;

      if (mode === 'SIMPLE') {
        // Simple AI gives up quickly after losing line of sight (~2.1s)
        if (!this.sawThisTick && timeSinceSight > 2.1) {
          this._enterState(GUARD_STATE.RETURN);
          this.path = [];
          this.targetTile = null;
          logs.push(`lost LOS — SIMPLE mode returning to patrol`);
        }
      } else {
        // Smart AI transitions to coordinated SEARCH when reaching last known spot without LOS
        if (!this.sawThisTick && (distToLKP < tileSize * 0.52 || timeSinceSight > 1.6)) {
          this._enterState(GUARD_STATE.SEARCH);
          this.searchDuration = 0;
          if (!this.lostSightLogged && this.lastKnownTile) {
            this.lostSightLogged = true;
            logs.push(
              `lost sight at (${this.lastKnownTile.x},${this.lastKnownTile.y}) — diffusing suspicion`
            );
          }
          // Immediately clear our own target so pickSearchTarget splits squad smoothly
          this.targetTile = null;
        }
      }
    } else if (this.state === GUARD_STATE.SUSPICIOUS) {
      if (this.targetTile && this.repathTimer <= 0) {
        this.path = findPath(grid, cols, rows, gtx, gty, this.targetTile.x, this.targetTile.y);
        this.repathTimer = 0.5;
      }

      const distToTarget = this.targetTile
        ? Math.hypot(
            this.x - (this.targetTile.x + 0.5) * tileSize,
            this.y - (this.targetTile.y + 0.5) * tileSize
          )
        : 0;

      if (this.path.length === 0 || distToTarget < tileSize * 0.48) {
        if (mode === 'SIMPLE') {
          if (this.stateTimer > 2.3) {
            this._enterState(GUARD_STATE.RETURN);
            this.targetTile = null;
            this.path = [];
            logs.push(`nothing seen — SIMPLE mode abandoning check`);
          }
        } else {
          // Pause briefly to scan, then escalate into coordinated belief SEARCH
          this.searchPauseTimer += dt;
          if (this.searchPauseTimer > 0.85) {
            this._enterState(GUARD_STATE.SEARCH);
            this.targetTile = null;
            this.searchDuration = 0;
          }
        }
      }
    } else if (this.state === GUARD_STATE.SEARCH) {
      this.searchDuration += dt;
      this.suspicionLevel = Math.max(0.25, this.suspicionLevel - dt * 0.05);

      if (mode === 'SIMPLE' && this.searchDuration > 1.8) {
        this._enterState(GUARD_STATE.RETURN);
        this.targetTile = null;
        this.path = [];
      } else {
        const atTarget =
          this.targetTile &&
          Math.hypot(
            this.x - (this.targetTile.x + 0.5) * tileSize,
            this.y - (this.targetTile.y + 0.5) * tileSize
          ) < tileSize * 0.52;

        // Check if current tile was cleared empty by vision cones
        const targetProb = this.targetTile
          ? beliefMap.getProb(this.targetTile.x, this.targetTile.y)
          : 0;

        if (!this.targetTile || atTarget || targetProb < 0.045 || this.repathTimer <= 0) {
          if (atTarget) {
            this.searchPauseTimer += dt;
          }
          if (!atTarget || this.searchPauseTimer > 0.65 || targetProb < 0.045) {
            this.searchPauseTimer = 0;
            const pick = beliefMap.pickSearchTarget(this.id, gtx, gty, squadTargets, grid);
            if (pick) {
              const changed =
                !this.targetTile ||
                Math.hypot(pick.x - this.targetTile.x, pick.y - this.targetTile.y) >= 2;
              this.targetTile = { x: pick.x, y: pick.y };
              squadTargets.set(this.id, this.targetTile);
              this.path = findPath(grid, cols, rows, gtx, gty, pick.x, pick.y);
              this.repathTimer = 0.85;
              if (changed && this.searchDuration > 0.4) {
                logs.push(
                  `sweeping sector (${pick.x},${pick.y}) [p=${Math.round(pick.prob * 100)}%]`
                );
              }
            } else {
              // No suspicion mass remains — return to patrol
              this._enterState(GUARD_STATE.RETURN);
              this.targetTile = null;
              this.path = [];
              squadTargets.delete(this.id);
              logs.push(`area confirmed clear — resuming patrol`);
            }
          }
        }

        // Max search timeout so guards don't endlessly chase faint noise
        if (this.searchDuration > 14.0 && beliefMap.getTotalMass() < 1.2) {
          this._enterState(GUARD_STATE.RETURN);
          this.targetTile = null;
          this.path = [];
          squadTargets.delete(this.id);
          logs.push(`trail gone cold — returning to route`);
        }
      }
    } else if (this.state === GUARD_STATE.RETURN) {
      this.suspicionLevel = Math.max(0, this.suspicionLevel - dt * 0.25);
      const wp = this.waypoints[this.waypointIndex];
      if (this.path.length === 0 || this.repathTimer <= 0) {
        this.path = findPath(grid, cols, rows, gtx, gty, wp.x, wp.y);
        this.repathTimer = 1.2;
      }
      if (
        Math.hypot(this.x - (wp.x + 0.5) * tileSize, this.y - (wp.y + 0.5) * tileSize) <
        tileSize * 0.42
      ) {
        this._enterState(GUARD_STATE.PATROL);
        this.path = [];
      }
    }

    // Update squad claims
    if (this.state === GUARD_STATE.SEARCH || this.state === GUARD_STATE.CHASE) {
      if (this.targetTile) squadTargets.set(this.id, this.targetTile);
    } else {
      squadTargets.delete(this.id);
    }

    // Smooth sub-tile steering along A* path with corner-sliding & stall recovery
    const desiredSpeed = this.speeds[this.state] || this.speeds.PATROL;
    let moveX = 0;
    let moveY = 0;
    let isMoving = false;

    if (this.path.length > 0 && this.searchPauseTimer === 0) {
      // Advance past any waypoint we are already close to or slightly past
      while (this.path.length > 1) {
        const curNode = this.path[0];
        const cwx = (curNode.x + 0.5) * tileSize;
        const cwy = (curNode.y + 0.5) * tileSize;
        if (Math.hypot(cwx - this.x, cwy - this.y) < tileSize * 0.36) {
          this.path.shift();
        } else {
          break;
        }
      }

      // Lookahead blend toward next corner only when both sides are clear (reduces sharp zig-zag)
      const nextNode = this.path[0];
      let targetX = (nextNode.x + 0.5) * tileSize;
      let targetY = (nextNode.y + 0.5) * tileSize;
      if (this.path.length >= 2) {
        const look = this.path[1];
        const lwx = (look.x + 0.5) * tileSize;
        const lwy = (look.y + 0.5) * tileSize;
        const midX = (targetX + lwx) * 0.5;
        const midY = (targetY + lwy) * 0.5;
        if (this._isCircleClear(midX, midY, this.radius * 0.72, grid, tileSize)) {
          targetX = targetX * 0.65 + lwx * 0.35;
          targetY = targetY * 0.65 + lwy * 0.35;
        }
      }

      const dx = targetX - this.x;
      const dy = targetY - this.y;
      const d = Math.hypot(dx, dy);

      if (d < tileSize * 0.22) {
        this.path.shift();
      } else {
        let dirX = dx / d;
        let dirY = dy / d;

        // Proactive corner-avoidance feelers so guards arc cleanly around pillars/corners
        const feelDist = this.radius + 9;
        const perpX = -dirY;
        const perpY = dirX;
        const leftBlocked = !this._isCircleClear(
          this.x + dirX * feelDist + perpX * (this.radius * 0.78),
          this.y + dirY * feelDist + perpY * (this.radius * 0.78),
          5,
          grid,
          tileSize
        );
        const rightBlocked = !this._isCircleClear(
          this.x + dirX * feelDist - perpX * (this.radius * 0.78),
          this.y + dirY * feelDist - perpY * (this.radius * 0.78),
          5,
          grid,
          tileSize
        );
        if (leftBlocked && !rightBlocked) {
          dirX -= perpX * 0.62;
          dirY -= perpY * 0.62;
        } else if (rightBlocked && !leftBlocked) {
          dirX += perpX * 0.62;
          dirY += perpY * 0.62;
        }

        // Stall recovery slide if displacement stays tiny while actively trying to move
        if (this.stuckTimer > 0.28) {
          dirX += perpX * 0.9 * this.slideDir;
          dirY += perpY * 0.9 * this.slideDir;
        }

        const nLen = Math.hypot(dirX, dirY) || 1;
        moveX = (dirX / nLen) * desiredSpeed;
        moveY = (dirY / nLen) * desiredSpeed;
        isMoving = true;
      }
    }

    // Smooth velocity acceleration / damping
    const accel = isMoving ? 11.2 : 14.5;
    const blend = Math.min(1, accel * dt);
    this.vx += (moveX - this.vx) * blend;
    this.vy += (moveY - this.vy) * blend;

    // Gentle guard-to-guard separation (keep >= ~0.88 tiles apart so rigs & badges never stack)
    const minSep = tileSize * 0.94;
    let sepX = 0;
    let sepY = 0;
    if (peerPositions && peerPositions.length > 0) {
      for (const peer of peerPositions) {
        if (!peer || peer.id === this.id) continue;
        const dx = this.x - peer.x;
        const dy = this.y - peer.y;
        const d = Math.hypot(dx, dy);
        if (d < minSep) {
          if (d > 1e-4) {
            const strength = (minSep - d) / minSep;
            sepX += (dx / d) * strength;
            sepY += (dy / d) * strength;
          } else {
            // Deterministic tie-breaker if spawned on identical pixel
            const angle = (this.id.charCodeAt(1) || 1) * 1.57;
            sepX += Math.cos(angle) * 0.5;
            sepY += Math.sin(angle) * 0.5;
          }
        }
      }
    }
    if (sepX !== 0 || sepY !== 0) {
      const pushSpeed = tileSize * 2.4;
      this.x += sepX * pushSpeed * dt;
      this.y += sepY * pushSpeed * dt;
      this.vx += sepX * pushSpeed * 0.25;
      this.vy += sepY * pushSpeed * 0.25;
    }

    // Apply motion with circle-vs-AABB corner-sliding push-out
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this._resolveWallSlide(grid, cols, rows, tileSize);

    // Measure actual displacement so stuck detection & gait are truthful
    const movedDist = Math.hypot(this.x - this.lastPosX, this.y - this.lastPosY);
    this.speed = movedDist / Math.max(dt, 0.001);
    this.lastPosX = this.x;
    this.lastPosY = this.y;

    if (isMoving && movedDist < desiredSpeed * dt * 0.22) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.65) {
        this.slideDir *= -1;
        this.repathTimer = 0; // Force immediate fresh A* path around obstacle
        this.stuckTimer = 0.15;
      }
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2.5);
    }

    // Smooth angular velocity toward movement direction
    const prevA = this.angle;
    if (this.speed > 10) {
      const targetAngle = Math.atan2(this.vy, this.vx);
      const turnRate = this.state === GUARD_STATE.CHASE ? 10.2 : 6.4;
      this.angle = lerpAngle(this.angle, targetAngle, turnRate * dt);
    }
    const angDelta = normalizeAngle(this.angle - prevA);
    this.turnLag += (Math.max(-0.18, Math.min(0.18, -angDelta * 2.1)) - this.turnLag) * Math.min(1, dt * 8.5);

    // Dynamic head-sweep scanning left/right during SUSPICIOUS & SEARCH
    this.scanPhase += dt * (this.state === GUARD_STATE.SEARCH ? 2.4 : 1.7);
    let desiredHead = 0;
    if (this.state === GUARD_STATE.SUSPICIOUS) {
      desiredHead = Math.sin(this.scanPhase * 1.15) * 0.48;
    } else if (this.state === GUARD_STATE.SEARCH) {
      desiredHead = Math.sin(this.scanPhase) * (this.searchPauseTimer > 0 ? 0.78 : 0.44);
    } else if (this.state === GUARD_STATE.PATROL && this.speed < 20) {
      desiredHead = Math.sin(this.scanPhase * 0.7) * 0.25;
    }
    this.headOffset += (desiredHead - this.headOffset) * Math.min(1, dt * 6.5);

    // Gait cycle & forward lean driven by actual speed
    const normSpeed = Math.min(1.5, this.speed / this.speeds.PATROL);
    if (this.speed > 4) {
      this.gaitPhase += dt * (3.6 + normSpeed * 5.8);
    }
    const targetLean = this.state === GUARD_STATE.CHASE && this.speed > 40 ? 1.0 : 0;
    this.leanAmount += (targetLean - this.leanAmount) * Math.min(1, dt * 8);

    // Realistic flashlight sway coupled to sprinting gait + turn inertia
    const swayAmp =
      this.state === GUARD_STATE.CHASE && this.speed > 55
        ? 0.085
        : this.speed > 25
        ? 0.026
        : 0.008;
    const targetSway = Math.sin(this.gaitPhase) * swayAmp + this.turnLag;
    this.flashlightSway += (targetSway - this.flashlightSway) * Math.min(1, dt * 11.5);

    // Reset per-tick sight flag (sensors.js sets it before next update)
    this.sawThisTick = false;

    return { logs };
  }

  _isCircleClear(wx, wy, r, grid, tileSize) {
    const minTx = Math.floor((wx - r) / tileSize);
    const maxTx = Math.floor((wx + r) / tileSize);
    const minTy = Math.floor((wy - r) / tileSize);
    const maxTy = Math.floor((wy + r) / tileSize);
    const rSq = r * r;

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (!isWallTile(grid, tx, ty)) continue;
        const rx = tx * tileSize;
        const ry = ty * tileSize;
        const closestX = Math.max(rx, Math.min(wx, rx + tileSize));
        const closestY = Math.max(ry, Math.min(wy, ry + tileSize));
        const dx = wx - closestX;
        const dy = wy - closestY;
        if (dx * dx + dy * dy < rSq) return false;
      }
    }
    return true;
  }

  /**
   * Smooth circle-vs-tile-AABB resolution: pushes guard radially away from
   * solid wall corners so they glide effortlessly instead of snagging.
   */
  _resolveWallSlide(grid, cols, rows, tileSize) {
    const r = this.radius * 0.84;
    for (let pass = 0; pass < 2; pass++) {
      const minTx = Math.floor((this.x - r) / tileSize) - 1;
      const maxTx = Math.floor((this.x + r) / tileSize) + 1;
      const minTy = Math.floor((this.y - r) / tileSize) - 1;
      const maxTy = Math.floor((this.y + r) / tileSize) + 1;

      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          if (!isWallTile(grid, tx, ty)) continue;
          const rx = tx * tileSize;
          const ry = ty * tileSize;
          const closestX = Math.max(rx, Math.min(this.x, rx + tileSize));
          const closestY = Math.max(ry, Math.min(this.y, ry + tileSize));
          const dx = this.x - closestX;
          const dy = this.y - closestY;
          const dSq = dx * dx + dy * dy;

          if (dSq < r * r) {
            if (dSq > 1e-6) {
              const d = Math.sqrt(dSq);
              const nx = dx / d;
              const ny = dy / d;
              const overlap = r - d;
              this.x += nx * overlap;
              this.y += ny * overlap;

              // Remove only inward velocity component to preserve tangent slide
              const vn = this.vx * nx + this.vy * ny;
              if (vn < 0) {
                this.vx -= vn * nx;
                this.vy -= vn * ny;
              }
            } else {
              // Center exactly inside tile fallback: push to nearest open edge
              const leftPen = this.x - rx;
              const rightPen = rx + tileSize - this.x;
              const topPen = this.y - ry;
              const botPen = ry + tileSize - this.y;
              const minPen = Math.min(leftPen, rightPen, topPen, botPen);
              if (minPen === leftPen) this.x = rx - r;
              else if (minPen === rightPen) this.x = rx + tileSize + r;
              else if (minPen === topPen) this.y = ry - r;
              else this.y = ry + tileSize + r;
            }
          }
        }
      }

      // Clamp safely inside map boundaries
      this.x = Math.max(r + 2, Math.min(cols * tileSize - r - 2, this.x));
      this.y = Math.max(r + 2, Math.min(rows * tileSize - r - 2, this.y));
    }
  }
}
