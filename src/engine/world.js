/**
 * ShadowGrid — World Simulation & Game Loop Owner
 *
 * ============================================================================
 * INFORMATION BARRIER AUDIT BOUNDARY
 * ============================================================================
 * `world.js` owns the TRUE `player` state, level grid, pebbles, sound waves,
 * particles, and game state.
 *
 * `world.js` NEVER passes `player` or `this` to any `GuardAgent` or `BeliefMap`.
 * Instead, each tick:
 *   1. Calls `perceiveWorld(...)` in `src/engine/sensors.js` — the ONLY module
 *      allowed to compare `player` against guard vision cones and hearing.
 *   2. Receives immutable (frozen) `PerceptionEvent` objects.
 *   3. Routes ONLY those frozen events to `guard.receivePerception(...)` and
 *      `beliefMap.spikeSight(...)` / `beliefMap.addSound(...)`.
 *   4. Calls `guard.update(dt, beliefMap, squadTargets, mode, gridInfo, t)`
 *      where `gridInfo` contains ONLY static wall geometry.
 * ============================================================================
 */

import { LEVELS, COLS, ROWS, TILE_SIZE, TILE, isWallTile } from '../levels/levels.js';
import { validateLevel } from '../levels/validator.js';
import { BeliefMap } from '../ai/beliefMap.js';
import { GuardAgent, GUARD_STATE } from '../ai/guardAgent.js';
import {
  perceiveWorld,
  computeVisionCone,
  resolveSafeRayOrigin,
  isPlayerCaptured,
  createPerceptionEvent,
} from './sensors.js';
import { getFlashlightTip } from '../render/characterRenderer.js';

export const ROUND_PHASE = Object.freeze({
  BRIEFING: 'BRIEFING',
  PLAYING: 'PLAYING',
  CAUGHT: 'CAUGHT',
  ESCAPED: 'ESCAPED',
});

export const PEBBLE_MAX_RANGE = TILE_SIZE * 7.2;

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

export class World {
  constructor(audio, callbacks = {}) {
    this.audio = audio;
    this.callbacks = callbacks; // { onRoundEnd, onLog, onStateChange }

    this.cols = COLS;
    this.rows = ROWS;
    this.tileSize = TILE_SIZE;
    this.width = COLS * TILE_SIZE;
    this.height = ROWS * TILE_SIZE;

    this.levelIndex = 0;
    this.level = LEVELS[0];
    this.validation = validateLevel(this.level);

    this.mode = 'SMART'; // 'SMART' | 'SIMPLE'
    this.showHeatmap = true;
    this.phase = ROUND_PHASE.BRIEFING;

    this.elapsedTime = 0; // Active round timer
    this.globalTime = 0; // Continuous animation clock (runs during briefing too)
    this.firstDetection = 'NONE'; // 'NONE' | 'SIGHT' | 'SOUND' | 'RADIO'
    this.caughtByGuard = null;

    this.beliefMap = new BeliefMap(this.cols, this.rows);
    this.guards = [];
    this.squadTargets = new Map();
    this.visionCones = new Map(); // guardId -> { points, visibleTiles }

    this.pebbles = [];
    this.pebbleCooldown = 0;
    this.soundEvents = []; // Active acoustic events (visual ring + sensor source)
    this.radioArcs = []; // Animated dashed arcs connecting broadcasting guards
    this.particles = []; // Dust, pebble sparks, extraction motes
    this.reasoningLog = []; // Live AI deduction ticker entries

    this.player = null;
    this.hoverTile = null;
    this.mouseWorld = { x: this.width * 0.5, y: this.height * 0.5 };
    this.throwAnimTimer = 0;
    this.cameraShake = 0;
    this.shakeTime = 0;
    this.shakeOffsetX = 0;
    this.shakeOffsetY = 0;
    this.spotFlash = 0; // Brief crimson pulse when spotted
    this.chaseIntensity = 0; // Smooth 0..1 tension zoom/vignette blend
    this.lastSplitLogTime = -999;

    this.loadLevel(0, true);
  }

  loadLevel(index, keepBriefing = false) {
    const safeIdx = ((index % LEVELS.length) + LEVELS.length) % LEVELS.length;
    this.levelIndex = safeIdx;
    this.level = LEVELS[safeIdx];
    this.validation = validateLevel(this.level);

    this.resetRound(keepBriefing ? ROUND_PHASE.BRIEFING : ROUND_PHASE.PLAYING);
  }

  resetRound(nextPhase = ROUND_PHASE.PLAYING) {
    this.phase = nextPhase;
    this.elapsedTime = 0;
    this.firstDetection = 'NONE';
    this.caughtByGuard = null;
    this.cameraShake = 0;
    this.shakeOffsetX = 0;
    this.shakeOffsetY = 0;
    this.spotFlash = 0;
    this.chaseIntensity = 0;
    this.throwAnimTimer = 0;
    this.lastSplitLogTime = -999;

    this.beliefMap.reset();
    this.squadTargets.clear();
    this.visionCones.clear();
    this.pebbles = [];
    this.pebbleCooldown = 0;
    this.soundEvents = [];
    this.radioArcs = [];
    this.particles = [];
    this.reasoningLog = [];

    const sp = this.level.spawn;
    this.player = {
      x: (sp.x + 0.5) * this.tileSize,
      y: (sp.y + 0.5) * this.tileSize,
      vx: 0,
      vy: 0,
      speed: 0,
      angle: 0,
      radius: this.tileSize * 0.28,
      stance: 'walk', // 'sneak' | 'walk' | 'sprint'
      gaitPhase: 0,
      footstepTimer: 0.25,
      stamina: 1.0,
      exhausted: false,
      crouchLerp: 0,
      leanLerp: 0,
      throwTimer: 0,
    };

    this.guards = this.level.guards.map(
      (cfg) =>
        new GuardAgent({
          id: cfg.id,
          callsign: cfg.callsign,
          accent: cfg.accent,
          waypoints: cfg.waypoints,
          tileSize: this.tileSize,
        })
    );

    // Precompute initial vision cones cleanly so frame 1 looks crisp
    this._updateVisionCones(0.016, false);

    this.pushLog(
      'SYS',
      `${this.level.name} loaded · ${this.mode} AI active · ${
        this.validation.verified ? 'level fairness verified' : 'validation warning'
      }`
    );

    this.callbacks.onStateChange?.();
  }

  startPlaying() {
    if (this.phase === ROUND_PHASE.BRIEFING) {
      this.audio?.unlock();
      this.resetRound(ROUND_PHASE.PLAYING);
    } else if (this.phase !== ROUND_PHASE.PLAYING) {
      this.resetRound(ROUND_PHASE.PLAYING);
    }
  }

  setMode(mode) {
    if (mode !== 'SMART' && mode !== 'SIMPLE') return;
    if (this.mode === mode) return;
    this.mode = mode;
    this.pushLog(
      'SYS',
      mode === 'SMART'
        ? 'SMART AI enabled — radio relay & belief diffusion ONLINE'
        : 'SIMPLE AI enabled — radio & diffusion DISABLED'
    );
    this.callbacks.onStateChange?.();
  }

  toggleMode() {
    this.setMode(this.mode === 'SMART' ? 'SIMPLE' : 'SMART');
    return this.mode;
  }

  toggleHeatmap() {
    this.showHeatmap = !this.showHeatmap;
    this.callbacks.onStateChange?.();
    return this.showHeatmap;
  }

  pushLog(actor, message) {
    const entry = {
      time: this.elapsedTime,
      actor,
      message,
      id: `${Date.now()}-${Math.random()}`,
    };
    this.reasoningLog.unshift(entry);
    if (this.reasoningLog.length > 18) this.reasoningLog.length = 18;
    this.callbacks.onLog?.(this.reasoningLog);
  }

  emitSoundWave(worldX, worldY, radius, baseConfidence, label, isPebble = false, color = '#38bdf8') {
    this.soundEvents.push({
      worldX,
      worldY,
      radius,
      currentRadius: 8,
      baseConfidence,
      label,
      isPebble,
      color,
      age: 0,
      maxAge: isPebble ? 1.15 : 0.75,
      consumedBy: new Set(),
    });
  }

  throwPebble(targetWorldX, targetWorldY) {
    if (this.phase !== ROUND_PHASE.PLAYING) return false;
    if (this.pebbleCooldown > 0) return false;
    this.audio?.unlock();

    const dx = targetWorldX - this.player.x;
    const dy = targetWorldY - this.player.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 18) return false;

    const clamped = Math.min(dist, PEBBLE_MAX_RANGE);
    const nx = dx / dist;
    const ny = dy / dist;
    let endX = this.player.x + nx * clamped;
    let endY = this.player.y + ny * clamped;

    // Stop pebble if target hits a solid wall (bounce slightly back)
    const steps = Math.ceil(clamped / 8);
    let lastValidX = this.player.x;
    let lastValidY = this.player.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const sx = this.player.x + nx * clamped * t;
      const sy = this.player.y + ny * clamped * t;
      const tx = Math.floor(sx / this.tileSize);
      const ty = Math.floor(sy / this.tileSize);
      if (isWallTile(this.level.grid, tx, ty)) {
        endX = lastValidX;
        endY = lastValidY;
        break;
      }
      lastValidX = sx;
      lastValidY = sy;
    }

    const travelDist = Math.hypot(endX - this.player.x, endY - this.player.y);
    const duration = Math.max(0.24, Math.min(0.62, travelDist / (this.tileSize * 12)));

    this.pebbles.push({
      startX: this.player.x,
      startY: this.player.y,
      endX,
      endY,
      x: this.player.x,
      y: this.player.y,
      z: 10,
      age: 0,
      duration,
      bounced: false,
    });

    this.player.angle = Math.atan2(ny, nx);
    this.player.throwTimer = 0.25;
    this.pebbleCooldown = 0.7;
    this.pushLog('SFX', `pebble tossed toward (${Math.floor(endX / this.tileSize)},${Math.floor(endY / this.tileSize)})`);
    return true;
  }

  _recordDetection(type) {
    if (this.firstDetection === 'NONE') {
      this.firstDetection = type;
    }
  }

  /**
   * Triggers smooth damped harmonic camera micro-shake (never harsh jitter).
   */
  triggerCameraShake(intensity, spotPulse = 0) {
    this.cameraShake = Math.max(this.cameraShake, intensity);
    if (spotPulse > 0) this.spotFlash = Math.max(this.spotFlash, spotPulse);
  }

  _updateCameraFeel(dt, chaseActive) {
    this.shakeTime += dt;
    if (this.cameraShake > 0.05) {
      // Smooth high-frequency dual-sine harmonic micro-shake
      this.shakeOffsetX =
        (Math.sin(this.shakeTime * 54) * 0.68 + Math.cos(this.shakeTime * 83) * 0.32) *
        this.cameraShake;
      this.shakeOffsetY =
        (Math.cos(this.shakeTime * 49) * 0.68 + Math.sin(this.shakeTime * 77) * 0.32) *
        this.cameraShake;
      this.cameraShake *= Math.exp(-8.5 * dt);
    } else {
      this.cameraShake = 0;
      this.shakeOffsetX = 0;
      this.shakeOffsetY = 0;
    }

    if (this.spotFlash > 0) {
      this.spotFlash = Math.max(0, this.spotFlash - dt * 2.4);
    }

    const targetTension = chaseActive && this.phase === ROUND_PHASE.PLAYING ? 1 : 0;
    this.chaseIntensity += (targetTension - this.chaseIntensity) * Math.min(1, dt * 4.5);
  }

  step(rawDt, input) {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.globalTime += dt;

    // Passive extraction sparkles & dust fade
    this._updateParticles(dt);

    // During briefing, let guards patrol alive in background for cinematic first impression
    if (this.phase === ROUND_PHASE.BRIEFING) {
      const gridInfo = {
        grid: this.level.grid,
        cols: this.cols,
        rows: this.rows,
        tileSize: this.tileSize,
      };
      const peerSnapshot = this.guards.map((og) => ({ id: og.id, x: og.x, y: og.y }));
      for (const g of this.guards) {
        g.update(dt, this.beliefMap, this.squadTargets, this.mode, gridInfo, this.globalTime, peerSnapshot);
      }
      this._updateVisionCones(dt, false);
      this._updateCameraFeel(dt, false);
      this.audio?.updateTension(dt, false);
      return;
    }

    if (this.phase !== ROUND_PHASE.PLAYING) {
      this._updateSoundEvents(dt);
      this._updateRadioArcs(dt);
      this._updateVisionCones(dt, false);
      this._updateCameraFeel(dt, false);
      this.audio?.updateTension(dt, false);
      return;
    }

    this.elapsedTime += dt;
    if (this.pebbleCooldown > 0) this.pebbleCooldown = Math.max(0, this.pebbleCooldown - dt);

    // 1. Update player movement & footsteps
    this._updatePlayer(dt, input);

    // 2. Update thrown distraction pebbles
    this._updatePebbles(dt);

    // 3. Update active sound rings
    this._updateSoundEvents(dt);

    // 4. Compute raycasted vision cones + negative-evidence clearing
    this._updateVisionCones(dt, true);

    // 5. INFORMATION BARRIER: evaluate sensors.js -> immutable PerceptionEvents
    const { eventsByGuardId } = perceiveWorld({
      player: this.player,
      guards: this.guards,
      soundEvents: this.soundEvents,
      grid: this.level.grid,
      cols: this.cols,
      rows: this.rows,
      tileSize: this.tileSize,
      timestamp: this.elapsedTime,
    });

    let anySightThisFrame = false;
    const radioQueue = [];

    for (const g of this.guards) {
      const events = eventsByGuardId.get(g.id) || [];
      for (const ev of events) {
        if (ev.type === 'SIGHT') {
          anySightThisFrame = true;
          this._recordDetection('SIGHT');
          this.beliefMap.spikeSight(ev.tileX, ev.tileY, this.elapsedTime, this.level.grid);
        } else if (ev.type === 'SOUND') {
          this._recordDetection('SOUND');
          this.beliefMap.addSound(ev.tileX, ev.tileY, ev.confidence, this.level.grid);
        }

        const res = g.receivePerception(ev, this.mode, this.elapsedTime);
        for (const msg of res.logs) this.pushLog(g.id, msg);
        for (const sfx of res.sfx) {
          if (sfx === 'alert') {
            this.audio?.playAlertSting();
            this.triggerCameraShake(5.5, 0.9); // Crisp spotted micro-shake + flash
          } else if (sfx === 'suspicious') {
            this.audio?.playSuspiciousSting();
            this.triggerCameraShake(1.6, 0);
          } else if (sfx === 'radio') {
            this.audio?.playRadioChirp();
          }
        }
        if (res.radioBroadcast) radioQueue.push(res.radioBroadcast);
      }
    }

    // Dispatch queued RADIO broadcasts in SMART mode
    if (this.mode === 'SMART' && radioQueue.length > 0) {
      for (const rb of radioQueue) {
        const sender = this.guards.find((g) => g.id === rb.sourceGuardId);
        const frozenRadio = createPerceptionEvent(rb);
        const recipients = [];
        for (const g of this.guards) {
          if (g.id === rb.sourceGuardId) continue;
          const res = g.receivePerception(frozenRadio, this.mode, this.elapsedTime);
          for (const msg of res.logs) this.pushLog(g.id, msg);
          if (sender) {
            this.radioArcs.push({
              fromX: sender.x,
              fromY: sender.y,
              toX: g.x,
              toY: g.y,
              fromId: sender.id,
              toId: g.id,
              age: 0,
              maxAge: 1.45,
              color: rb.confidence > 0.9 ? '#f87171' : '#fb923c',
            });
            recipients.push(g.id);
          }
          if (this.firstDetection === 'NONE') this._recordDetection('RADIO');
        }
        if (recipients.length >= 2 && this.elapsedTime - this.lastSplitLogTime > 4.0) {
          this.lastSplitLogTime = this.elapsedTime;
          this.pushLog(
            'NET',
            `${rb.sourceGuardId} & ${recipients.slice(0, 2).join(' ')} splitting search corridors via radio`
          );
        }
      }
    }

    // 6. Step shared BeliefMap (diffusion every 0.4s in SMART mode)
    this.beliefMap.update(dt, this.level.grid, this.mode, anySightThisFrame, this.elapsedTime);

    // 7. Update all guards (NO player reference passed!)
    const gridInfo = {
      grid: this.level.grid,
      cols: this.cols,
      rows: this.rows,
      tileSize: this.tileSize,
    };
    let chaseCount = 0;
    const peerSnapshot = this.guards.map((og) => ({ id: og.id, x: og.x, y: og.y }));
    for (const g of this.guards) {
      const { logs } = g.update(
        dt,
        this.beliefMap,
        this.squadTargets,
        this.mode,
        gridInfo,
        this.elapsedTime,
        peerSnapshot
      );
      for (const msg of logs) this.pushLog(g.id, msg);

      // Chase footstep dust particles
      if (g.state === GUARD_STATE.CHASE && g.speed > 70 && Math.random() < dt * 16) {
        this._spawnDust(g.x, g.y, g.angle + Math.PI, 'rgba(248, 113, 113, 0.35)', 1.2);
      }
      if (g.state === GUARD_STATE.CHASE) chaseCount++;
    }

    this._updateRadioArcs(dt);
    this._updateCameraFeel(dt, chaseCount > 0);
    this.audio?.updateTension(dt, chaseCount > 0);

    // 8. Check extraction victory
    const ex = this.level.extraction;
    const exWorldX = (ex.x + 0.5) * this.tileSize;
    const exWorldY = (ex.y + 0.5) * this.tileSize;
    const exDist = Math.hypot(this.player.x - exWorldX, this.player.y - exWorldY);
    if (exDist <= ex.radius * this.tileSize * 0.72) {
      this._finishRound(ROUND_PHASE.ESCAPED, null);
      return;
    }

    // 9. Check capture
    const captor = isPlayerCaptured(this.player, this.guards, this.tileSize);
    if (captor) {
      this._finishRound(ROUND_PHASE.CAUGHT, captor);
    }
  }

  _finishRound(phase, captor) {
    this.phase = phase;
    this.caughtByGuard = captor ? captor.id : null;
    if (phase === ROUND_PHASE.CAUGHT) this.triggerCameraShake(10.5, 1.0);
    this.audio?.playOutcome(phase === ROUND_PHASE.ESCAPED);

    if (phase === ROUND_PHASE.ESCAPED) {
      this.pushLog('SYS', `EXTRACTION COMPLETE in ${this.elapsedTime.toFixed(1)}s!`);
    } else {
      this.pushLog('SYS', `CAPTURED by ${captor.id} (${captor.callsign}) at ${this.elapsedTime.toFixed(1)}s`);
    }

    this.callbacks.onRoundEnd?.({
      levelId: this.level.id,
      levelName: this.level.name,
      mode: this.mode,
      result: phase,
      timeSec: Number(this.elapsedTime.toFixed(2)),
      firstDetection: this.firstDetection,
    });
    this.callbacks.onStateChange?.();
  }

  _updatePlayer(dt, input) {
    const p = this.player;
    if (p.throwTimer > 0) p.throwTimer = Math.max(0, p.throwTimer - dt);

    let ix = 0;
    let iy = 0;
    if (input.up) iy -= 1;
    if (input.down) iy += 1;
    if (input.left) ix -= 1;
    if (input.right) ix += 1;
    const moving = ix !== 0 || iy !== 0;
    if (moving) {
      const len = Math.hypot(ix, iy);
      ix /= len;
      iy /= len;
    }

    // Stance & stamina management
    let stance = 'walk';
    if (input.sneak) {
      stance = 'sneak';
      p.stamina = Math.min(1, p.stamina + dt * 0.28);
      if (p.stamina > 0.25) p.exhausted = false;
    } else if (input.sprint && moving && !p.exhausted && p.stamina > 0.05) {
      stance = 'sprint';
      p.stamina = Math.max(0, p.stamina - dt * 0.34);
      if (p.stamina <= 0.02) p.exhausted = true;
    } else {
      p.stamina = Math.min(1, p.stamina + dt * 0.22);
      if (p.stamina > 0.28) p.exhausted = false;
    }
    p.stance = stance;

    const maxSpeed =
      stance === 'sneak'
        ? this.tileSize * 2.05
        : stance === 'sprint'
        ? this.tileSize * 4.55
        : this.tileSize * 3.1;

    const targetVx = ix * maxSpeed;
    const targetVy = iy * maxSpeed;
    const accel = moving ? 13.5 : 16.0;
    const blend = Math.min(1, accel * dt);
    p.vx += (targetVx - p.vx) * blend;
    p.vy += (targetVy - p.vy) * blend;
    p.speed = Math.hypot(p.vx, p.vy);

    // Smooth circle-vs-tile-AABB corner sliding for player
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    this._resolvePlayerSlide(p);

    // Smooth body orientation (face movement direction when moving)
    if (p.speed > 14 && p.throwTimer <= 0.05) {
      const targetAngle = Math.atan2(p.vy, p.vx);
      p.angle = lerpAngle(p.angle, targetAngle, 13.5 * dt);
    }

    // Smooth posture interpolation
    p.crouchLerp += ((stance === 'sneak' ? 1 : 0) - p.crouchLerp) * Math.min(1, dt * 10);
    p.leanLerp += ((stance === 'sprint' && moving ? 1 : 0) - p.leanLerp) * Math.min(1, dt * 10);

    // Gait cycle & acoustic footstep rings
    const normSpeed = p.speed / (this.tileSize * 3.1);
    if (p.speed > 10) {
      p.gaitPhase += dt * (4.0 + normSpeed * 5.6);
      p.footstepTimer -= dt;
      if (p.footstepTimer <= 0) {
        const tx = Math.floor(p.x / this.tileSize);
        const ty = Math.floor(p.y / this.tileSize);
        const onQuietTile =
          tx >= 0 && ty >= 0 && tx < this.cols && ty < this.rows && this.level.grid[ty * this.cols + tx] === TILE.QUIET;

        this.audio?.playFootstep(stance, onQuietTile);

        if (stance === 'sprint') {
          p.footstepTimer = 0.22;
          const r = this.tileSize * (onQuietTile ? 3.0 : 4.5);
          this.emitSoundWave(p.x, p.y, r, onQuietTile ? 0.65 : 0.78, 'sprinting steps', false, '#fb923c');
          this._spawnDust(p.x, p.y, p.angle + Math.PI, 'rgba(148, 163, 184, 0.35)', 1.0);
        } else if (stance === 'walk') {
          p.footstepTimer = 0.34;
          if (!onQuietTile) {
            this.emitSoundWave(p.x, p.y, this.tileSize * 2.35, 0.66, 'footsteps', false, '#38bdf8');
          } else {
            // Very soft visual ring only (quiet vent muffles sound)
            this.soundEvents.push({
              worldX: p.x,
              worldY: p.y,
              radius: this.tileSize * 0.9,
              currentRadius: 4,
              baseConfidence: 0.2,
              label: 'muffled step',
              isPebble: false,
              color: 'rgba(56,189,248,0.45)',
              age: 0,
              maxAge: 0.45,
              consumedBy: new Set(this.guards.map((g) => g.id)), // Inaudible
            });
          }
        } else {
          p.footstepTimer = 0.48;
          // Sneaking emits tiny visual ripple, virtually silent
          this.soundEvents.push({
            worldX: p.x,
            worldY: p.y,
            radius: this.tileSize * 0.65,
            currentRadius: 4,
            baseConfidence: 0.1,
            label: 'silent step',
            isPebble: false,
            color: 'rgba(45,212,191,0.35)',
            age: 0,
            maxAge: 0.38,
            consumedBy: new Set(this.guards.map((g) => g.id)),
          });
        }
      }
    } else {
      p.footstepTimer = Math.min(p.footstepTimer, 0.12);
    }
  }

  _updatePebbles(dt) {
    for (let i = this.pebbles.length - 1; i >= 0; i--) {
      const pb = this.pebbles[i];
      pb.age += dt;
      const t = Math.min(1, pb.age / pb.duration);
      pb.x = pb.startX + (pb.endX - pb.startX) * t;
      pb.y = pb.startY + (pb.endY - pb.startY) * t;
      // Parabolic arc height
      pb.z = 4 * t * (1 - t) * 52;

      if (t >= 1) {
        this.audio?.playPebbleBounce(1.0);
        this.emitSoundWave(
          pb.endX,
          pb.endY,
          this.tileSize * 6.0,
          0.84,
          'pebble impact',
          true,
          '#facc15'
        );
        for (let k = 0; k < 7; k++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 25 + Math.random() * 55;
          this.particles.push({
            x: pb.endX,
            y: pb.endY,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            size: 2.2,
            color: '#fde047',
            age: 0,
            maxAge: 0.35 + Math.random() * 0.2,
          });
        }
        this.pebbles.splice(i, 1);
      }
    }
  }

  _updateSoundEvents(dt) {
    for (let i = this.soundEvents.length - 1; i >= 0; i--) {
      const s = this.soundEvents[i];
      s.age += dt;
      const progress = Math.min(1, s.age / s.maxAge);
      // Fast ease-out ring expansion
      s.currentRadius = s.radius * (1 - Math.pow(1 - progress, 2.4));
      if (s.age >= s.maxAge) {
        this.soundEvents.splice(i, 1);
      }
    }
  }

  _updateRadioArcs(dt) {
    for (let i = this.radioArcs.length - 1; i >= 0; i--) {
      const arc = this.radioArcs[i];
      arc.age += dt;
      if (arc.age >= arc.maxAge) {
        this.radioArcs.splice(i, 1);
      }
    }
  }

  _updateVisionCones(dt, clearBelief) {
    const visibleSets = [];
    for (const g of this.guards) {
      const tip = getFlashlightTip(g);
      const safeOrigin = resolveSafeRayOrigin(
        this.level.grid,
        this.cols,
        this.rows,
        this.tileSize,
        g.x,
        g.y,
        tip.x,
        tip.y
      );
      const cone = computeVisionCone(
        this.level.grid,
        this.cols,
        this.rows,
        this.tileSize,
        safeOrigin.x,
        safeOrigin.y,
        g.getEyeAngle(),
        g.fovRad,
        g.visionRange,
        48
      );
      this.visionCones.set(g.id, cone);
      visibleSets.push(cone.visibleTiles);
    }

    if (clearBelief) {
      this.beliefMap.clearVisible(visibleSets, dt);
    }
  }

  _spawnDust(x, y, dirAngle, color, scale = 1) {
    const spread = (Math.random() - 0.5) * 0.9;
    const sp = (18 + Math.random() * 24) * scale;
    this.particles.push({
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      vx: Math.cos(dirAngle + spread) * sp,
      vy: Math.sin(dirAngle + spread) * sp,
      size: (3.2 + Math.random() * 2.5) * scale,
      color,
      age: 0,
      maxAge: 0.35 + Math.random() * 0.25,
    });
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.92;
      pt.vy *= 0.92;
      if (pt.age >= pt.maxAge) {
        this.particles.splice(i, 1);
      }
    }
  }

  _resolvePlayerSlide(p) {
    const r = p.radius;
    const grid = this.level.grid;
    const ts = this.tileSize;
    for (let pass = 0; pass < 2; pass++) {
      const minTx = Math.floor((p.x - r) / ts) - 1;
      const maxTx = Math.floor((p.x + r) / ts) + 1;
      const minTy = Math.floor((p.y - r) / ts) - 1;
      const maxTy = Math.floor((p.y + r) / ts) + 1;
      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          if (!isWallTile(grid, tx, ty)) continue;
          const rx = tx * ts;
          const ry = ty * ts;
          const closestX = Math.max(rx, Math.min(p.x, rx + ts));
          const closestY = Math.max(ry, Math.min(p.y, ry + ts));
          const dx = p.x - closestX;
          const dy = p.y - closestY;
          const dSq = dx * dx + dy * dy;
          if (dSq < r * r && dSq > 1e-6) {
            const d = Math.sqrt(dSq);
            const nx = dx / d;
            const ny = dy / d;
            const overlap = r - d;
            p.x += nx * overlap;
            p.y += ny * overlap;
            const vn = p.vx * nx + p.vy * ny;
            if (vn < 0) {
              p.vx -= vn * nx;
              p.vy -= vn * ny;
            }
          }
        }
      }
      p.x = Math.max(r + 2, Math.min(this.width - r - 2, p.x));
      p.y = Math.max(r + 2, Math.min(this.height - r - 2, p.y));
    }
  }
}
