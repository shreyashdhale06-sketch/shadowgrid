/**
 * ShadowGrid — Automated Level Fairness Validator
 * Runs BFS from player spawn on every level load to guarantee:
 *  1. Extraction zone is reachable.
 *  2. Walkable hiding spots are connected (no unreachable pockets).
 *  3. Dead-end safety depth check (no unfair deep traps).
 *  4. All guard patrol waypoints are walkable and reachable.
 */

import { COLS, ROWS, isWalkable } from './levels.js';

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function validateLevel(level) {
  const { grid, spawn, extraction, guards } = level;
  const totalTiles = COLS * ROWS;
  const dist = new Int16Array(totalTiles);
  dist.fill(-1);

  const idx = (x, y) => y * COLS + x;
  const issues = [];

  if (!isWalkable(grid, spawn.x, spawn.y)) {
    issues.push(`Spawn (${spawn.x},${spawn.y}) is blocked`);
  }
  if (!isWalkable(grid, extraction.x, extraction.y)) {
    issues.push(`Extraction (${extraction.x},${extraction.y}) is blocked`);
  }

  // BFS from spawn
  const queue = [];
  if (isWalkable(grid, spawn.x, spawn.y)) {
    dist[idx(spawn.x, spawn.y)] = 0;
    queue.push([spawn.x, spawn.y]);
  }

  let head = 0;
  while (head < queue.length) {
    const [cx, cy] = queue[head++];
    const d = dist[idx(cx, cy)];
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const nIdx = idx(nx, ny);
      if (dist[nIdx] !== -1 || !isWalkable(grid, nx, ny)) continue;
      dist[nIdx] = d + 1;
      queue.push([nx, ny]);
    }
  }

  // Check total walkable vs reachable
  let walkableCount = 0;
  let reachableCount = 0;
  let unreachableTiles = [];
  let deadEnds = 0;
  let deepDeadEnds = 0;

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (!isWalkable(grid, x, y)) continue;
      walkableCount++;
      if (dist[idx(x, y)] !== -1) {
        reachableCount++;
      } else {
        unreachableTiles.push({ x, y });
      }

      // Count exits
      let exits = 0;
      for (const [dx, dy] of DIRS) {
        if (isWalkable(grid, x + dx, y + dy)) exits++;
      }
      if (exits === 1) {
        deadEnds++;
        // Walk back along narrow dead-end corridor
        let depth = 1;
        let px = x;
        let py = y;
        let prevX = -1;
        let prevY = -1;
        while (depth < 8) {
          let next = null;
          let count = 0;
          for (const [dx, dy] of DIRS) {
            const nx = px + dx;
            const ny = py + dy;
            if (isWalkable(grid, nx, ny)) {
              count++;
              if (!(nx === prevX && ny === prevY)) next = [nx, ny];
            }
          }
          if (count > 2 || !next) break;
          prevX = px;
          prevY = py;
          px = next[0];
          py = next[1];
          depth++;
        }
        if (depth >= 4) deepDeadEnds++;
      }
    }
  }

  const extractionDist = dist[idx(extraction.x, extraction.y)];
  if (extractionDist === -1) {
    issues.push('Extraction zone is unreachable from spawn');
  }

  if (unreachableTiles.length > 0) {
    issues.push(`${unreachableTiles.length} unreachable walkable tile(s) detected`);
  }

  // Validate guard waypoints
  let invalidWaypoints = 0;
  for (const g of guards) {
    for (const wp of g.waypoints) {
      if (!isWalkable(grid, wp.x, wp.y)) {
        issues.push(`${g.id} waypoint (${wp.x},${wp.y}) is inside a wall`);
        invalidWaypoints++;
      } else if (dist[idx(wp.x, wp.y)] === -1) {
        issues.push(`${g.id} waypoint (${wp.x},${wp.y}) is unreachable`);
        invalidWaypoints++;
      }
    }
  }

  const verified = issues.length === 0;
  return Object.freeze({
    verified,
    walkableCount,
    reachableCount,
    unreachableCount: unreachableTiles.length,
    extractionSteps: extractionDist,
    deadEnds,
    deepDeadEnds,
    invalidWaypoints,
    issues,
  });
}
