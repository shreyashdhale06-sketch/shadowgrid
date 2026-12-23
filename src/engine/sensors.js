/**
 * ShadowGrid — Perception & Raycast Sensors
 *
 * ============================================================================
 * INFORMATION BARRIER AUDIT BOUNDARY
 * ============================================================================
 * THIS IS THE ONLY MODULE PERMITTED TO COMPARE TRUE `player` COORDINATES
 * AGAINST GUARD VISION CONES AND HEARING RADII.
 *
 * Output contract:
 *  - Emits ONLY deeply frozen (immutable) `PerceptionEvent` objects:
 *    {
 *      type: 'SIGHT' | 'SOUND' | 'RADIO',
 *      tileX, tileY, worldX, worldY,
 *      timestamp, confidence, sourceGuardId, detail
 *    }
 *  - Never attaches a reference to `player` or `world` onto any emitted event.
 *  - Pure raycast helpers (`castRay`, `hasLineOfSight`, `computeVisionCone`)
 *    operate solely on the static wall grid and may be reused safely by the
 *    renderer and BeliefMap negative-evidence clearer.
 * ============================================================================
 */

import { isWallTile } from '../levels/levels.js';

export function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleDiff(from, to) {
  return normalizeAngle(to - from);
}

/**
 * Fast DDA grid raycast returning exact hit distance and hit point.
 * Depends ONLY on static wall grid.
 */
export function castRay(grid, cols, rows, tileSize, ox, oy, angle, maxDist) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);

  let mapX = Math.floor(ox / tileSize);
  let mapY = Math.floor(oy / tileSize);

  const deltaDistX = dx === 0 ? 1e30 : Math.abs(tileSize / dx);
  const deltaDistY = dy === 0 ? 1e30 : Math.abs(tileSize / dy);

  let stepX, sideDistX;
  if (dx < 0) {
    stepX = -1;
    sideDistX = ((ox - mapX * tileSize) / tileSize) * deltaDistX;
  } else {
    stepX = 1;
    sideDistX = (((mapX + 1) * tileSize - ox) / tileSize) * deltaDistX;
  }

  let stepY, sideDistY;
  if (dy < 0) {
    stepY = -1;
    sideDistY = ((oy - mapY * tileSize) / tileSize) * deltaDistY;
  } else {
    stepY = 1;
    sideDistY = (((mapY + 1) * tileSize - oy) / tileSize) * deltaDistY;
  }

  let dist = 0;
  let hit = false;
  let side = 0;

  while (dist < maxDist) {
    if (sideDistX < sideDistY) {
      dist = sideDistX;
      sideDistX += deltaDistX;
      mapX += stepX;
      side = 0;
    } else {
      dist = sideDistY;
      sideDistY += deltaDistY;
      mapY += stepY;
      side = 1;
    }

    if (dist > maxDist) {
      dist = maxDist;
      break;
    }

    if (isWallTile(grid, mapX, mapY)) {
      hit = true;
      break;
    }
  }

  const finalDist = Math.min(dist, maxDist);
  return {
    x: ox + dx * finalDist,
    y: oy + dy * finalDist,
    dist: finalDist,
    hit,
    side,
  };
}

/**
 * Checks unobstructed line of sight between two world points.
 * Counts how many wall tiles sit between them (for acoustic attenuation).
 */
export function hasLineOfSight(grid, cols, rows, tileSize, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-3) return true;
  const angle = Math.atan2(dy, dx);
  const res = castRay(grid, cols, rows, tileSize, x1, y1, angle, dist);
  return res.dist >= dist - 2.5;
}

export function countWallIntersections(grid, cols, rows, tileSize, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return 0;
  const steps = Math.ceil(dist / (tileSize * 0.35));
  let walls = 0;
  let lastKey = -1;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const tx = Math.floor((x1 + dx * t) / tileSize);
    const ty = Math.floor((y1 + dy * t) / tileSize);
    const key = ty * cols + tx;
    if (key !== lastKey && isWallTile(grid, tx, ty)) {
      walls++;
    }
    lastKey = key;
  }
  return walls;
}

/**
 * Safe origin helper: if a flashlight tip is pressed against a wall,
 * pulls it slightly back along center -> tip so rays never start inside a solid tile.
 */
export function resolveSafeRayOrigin(grid, cols, rows, tileSize, cx, cy, tx, ty) {
  const dx = tx - cx;
  const dy = ty - cy;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.5) return { x: cx, y: cy };
  const angle = Math.atan2(dy, dx);
  const hit = castRay(grid, cols, rows, tileSize, cx, cy, angle, dist + 2);
  if (hit.hit && hit.dist < dist + 2) {
    const safe = Math.max(0, hit.dist - 2.5);
    return { x: cx + Math.cos(angle) * safe, y: cy + Math.sin(angle) * safe };
  }
  return { x: tx, y: ty };
}

/**
 * Generates razor-sharp, flicker-free raycasted polygon points for a guard's vision cone.
 * Combines uniform arc samples with exact wall-corner vertex rays (+/- epsilon)
 * sorted angularly within [facingAngle - fov/2, facingAngle + fov/2].
 * Also returns a deduplicated Set of visible tile indices for BeliefMap negative clearing.
 */
export function computeVisionCone(
  grid,
  cols,
  rows,
  tileSize,
  originX,
  originY,
  facingAngle,
  fovRad,
  range,
  rayCount = 48
) {
  const halfFov = fovRad * 0.5;
  const eps = 0.00045;
  const relAngles = [];

  // 1. Uniform arc samples keep curved outer range smooth
  for (let i = 0; i <= rayCount; i++) {
    relAngles.push(-halfFov + (fovRad * i) / rayCount);
  }

  // 2. Exact wall-corner rays eliminate corner shimmer / stair-step flickering
  const minTx = Math.max(0, Math.floor((originX - range) / tileSize) - 1);
  const maxTx = Math.min(cols - 1, Math.ceil((originX + range) / tileSize) + 1);
  const minTy = Math.max(0, Math.floor((originY - range) / tileSize) - 1);
  const maxTy = Math.min(rows - 1, Math.ceil((originY + range) / tileSize) + 1);
  const maxRangeSq = (range + tileSize * 0.25) * (range + tileSize * 0.25);

  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (!isWallTile(grid, tx, ty)) continue;
      // Only inspect exposed edges facing open space for speed & precision
      const exposedLeft = !isWallTile(grid, tx - 1, ty);
      const exposedRight = !isWallTile(grid, tx + 1, ty);
      const exposedTop = !isWallTile(grid, tx, ty - 1);
      const exposedBottom = !isWallTile(grid, tx, ty + 1);
      if (!exposedLeft && !exposedRight && !exposedTop && !exposedBottom) continue;

      const x0 = tx * tileSize;
      const y0 = ty * tileSize;
      const x1 = x0 + tileSize;
      const y1 = y0 + tileSize;

      const corners = [];
      if (exposedLeft || exposedTop) corners.push([x0, y0]);
      if (exposedRight || exposedTop) corners.push([x1, y0]);
      if (exposedLeft || exposedBottom) corners.push([x0, y1]);
      if (exposedRight || exposedBottom) corners.push([x1, y1]);

      for (const [vx, vy] of corners) {
        const dx = vx - originX;
        const dy = vy - originY;
        const dSq = dx * dx + dy * dy;
        if (dSq < 4 || dSq > maxRangeSq) continue;
        const rel = angleDiff(facingAngle, Math.atan2(dy, dx));
        if (Math.abs(rel) <= halfFov + eps * 2) {
          const rA = Math.max(-halfFov, Math.min(halfFov, rel - eps));
          const rB = Math.max(-halfFov, Math.min(halfFov, rel));
          const rC = Math.max(-halfFov, Math.min(halfFov, rel + eps));
          relAngles.push(rA, rB, rC);
        }
      }
    }
  }

  relAngles.sort((a, b) => a - b);

  // Deduplicate ultra-close angles so polygons stay clean & fast
  const uniqueAngles = [];
  for (let i = 0; i < relAngles.length; i++) {
    if (uniqueAngles.length === 0 || relAngles[i] - uniqueAngles[uniqueAngles.length - 1] > 0.00018) {
      uniqueAngles.push(relAngles[i]);
    }
  }

  const points = [{ x: originX, y: originY }];
  const visibleTileSet = new Set();

  // Origin tile is always confirmed clear
  const otx = Math.floor(originX / tileSize);
  const oty = Math.floor(originY / tileSize);
  if (otx >= 0 && oty >= 0 && otx < cols && oty < rows && !isWallTile(grid, otx, oty)) {
    visibleTileSet.add(oty * cols + otx);
  }

  for (let i = 0; i < uniqueAngles.length; i++) {
    const a = facingAngle + uniqueAngles[i];
    const hit = castRay(grid, cols, rows, tileSize, originX, originY, a, range);
    points.push({ x: hit.x, y: hit.y });

    // Sample tiles along the unobstructed ray for negative evidence clearing
    const sampleStep = tileSize * 0.45;
    const steps = Math.floor(hit.dist / sampleStep);
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    for (let s = 1; s <= steps; s++) {
      const sx = originX + cosA * s * sampleStep;
      const sy = originY + sinA * s * sampleStep;
      const tx = Math.floor(sx / tileSize);
      const ty = Math.floor(sy / tileSize);
      if (tx >= 0 && ty >= 0 && tx < cols && ty < rows && !isWallTile(grid, tx, ty)) {
        visibleTileSet.add(ty * cols + tx);
      }
    }
  }

  return { originX, originY, points, visibleTiles: visibleTileSet };
}

/**
 * Helper to create a strictly immutable PerceptionEvent.
 */
export function createPerceptionEvent({
  type,
  tileX,
  tileY,
  worldX,
  worldY,
  timestamp,
  confidence,
  sourceGuardId = null,
  detail = '',
}) {
  return Object.freeze({
    type,
    tileX,
    tileY,
    worldX,
    worldY,
    timestamp,
    confidence: Math.max(0, Math.min(1, confidence)),
    sourceGuardId,
    detail,
  });
}

/**
 * Evaluates all guards' line-of-sight against the TRUE player position,
 * plus evaluates active sound waves against guard hearing radii.
 *
 * Returns { eventsByGuardId: Map<string, PerceptionEvent[]>, globalEvents: PerceptionEvent[] }
 * No `player` reference escapes this function.
 */
export function perceiveWorld({
  player,
  guards,
  soundEvents,
  grid,
  cols,
  rows,
  tileSize,
  timestamp,
}) {
  const eventsByGuardId = new Map();
  const globalEvents = [];

  for (const g of guards) {
    const list = [];
    eventsByGuardId.set(g.id, list);

    // 1. SIGHT CHECK (Vision cone + wall raycast)
    const eyeAngle = g.getEyeAngle();
    const dx = player.x - g.x;
    const dy = player.y - g.y;
    const dist = Math.hypot(dx, dy);

    // Crouch slightly reduces detection distance in dim shadow corners
    const stanceRangeFactor = player.stance === 'sneak' ? 0.88 : player.stance === 'sprint' ? 1.08 : 1.0;
    const effectiveRange = g.visionRange * stanceRangeFactor;

    let sawPlayer = false;
    if (dist <= effectiveRange) {
      const angleToPlayer = Math.atan2(dy, dx);
      const diff = Math.abs(angleDiff(eyeAngle, angleToPlayer));
      const inCloseProximity = dist < tileSize * 0.72; // Peripheral bump awareness

      if (diff <= g.fovRad * 0.5 || inCloseProximity) {
        const clear = hasLineOfSight(grid, cols, rows, tileSize, g.x, g.y, player.x, player.y);
        if (clear) {
          const distFactor = 1 - Math.min(1, dist / (effectiveRange * 1.15));
          const confidence = Math.max(0.75, 0.78 + distFactor * 0.22);
          const ev = createPerceptionEvent({
            type: 'SIGHT',
            tileX: Math.floor(player.x / tileSize),
            tileY: Math.floor(player.y / tileSize),
            worldX: player.x,
            worldY: player.y,
            timestamp,
            confidence,
            sourceGuardId: g.id,
            detail: player.stance === 'sprint' ? 'sprinting target' : 'visual contact',
          });
          list.push(ev);
          globalEvents.push(ev);
          sawPlayer = true;
        }
      }
    }

    // 2. SOUND CHECK (Footstep rings & distraction pebble waves — no player leak!)
    if (!sawPlayer) {
      for (const s of soundEvents) {
        if (s.consumedBy.has(g.id)) continue;
        const sdx = s.worldX - g.x;
        const sdy = s.worldY - g.y;
        const sDist = Math.hypot(sdx, sdy);
        const maxHear = Math.min(s.radius, g.hearingRange * (s.isPebble ? 1.35 : 1.0));
        if (sDist <= maxHear) {
          const wallsBetween = countWallIntersections(
            grid,
            cols,
            rows,
            tileSize,
            g.x,
            g.y,
            s.worldX,
            s.worldY
          );
          const attenuatedRadius = maxHear * Math.pow(0.74, wallsBetween);
          if (sDist <= attenuatedRadius) {
            s.consumedBy.add(g.id);
            const rawConf = s.isPebble ? 0.84 : s.baseConfidence;
            const confidence = Math.max(0.55, Math.min(0.88, rawConf * (1 - (sDist / attenuatedRadius) * 0.28)));
            const ev = createPerceptionEvent({
              type: 'SOUND',
              tileX: Math.floor(s.worldX / tileSize),
              tileY: Math.floor(s.worldY / tileSize),
              worldX: s.worldX,
              worldY: s.worldY,
              timestamp,
              confidence,
              sourceGuardId: g.id,
              detail: s.label,
            });
            list.push(ev);
            globalEvents.push(ev);
          }
        }
      }
    }
  }

  return { eventsByGuardId, globalEvents };
}

/**
 * Physical touch check handled in world.js/sensors.js so guardAgent never reads player.
 */
export function isPlayerCaptured(player, guards, tileSize) {
  const catchDist = tileSize * 0.56;
  for (const g of guards) {
    const d = Math.hypot(player.x - g.x, player.y - g.y);
    if (d <= catchDist && (g.state === 'CHASE' || d <= tileSize * 0.42)) {
      return g;
    }
  }
  return null;
}
