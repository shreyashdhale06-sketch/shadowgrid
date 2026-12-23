/**
 * ShadowGrid — A* Grid Pathfinding
 * Pure spatial pathfinding operating ONLY on the static wall grid.
 * Prevents corner clipping on diagonal steps.
 */

import { isWallTile } from '../levels/levels.js';

const NEIGHBORS = [
  { dx: 1, dy: 0, cost: 1 },
  { dx: -1, dy: 0, cost: 1 },
  { dx: 0, dy: 1, cost: 1 },
  { dx: 0, dy: -1, cost: 1 },
  { dx: 1, dy: 1, cost: 1.4142 },
  { dx: -1, dy: 1, cost: 1.4142 },
  { dx: 1, dy: -1, cost: 1.4142 },
  { dx: -1, dy: -1, cost: 1.4142 },
];

class MinHeap {
  constructor() {
    this.items = [];
  }
  push(node) {
    this.items.push(node);
    this._siftUp(this.items.length - 1);
  }
  pop() {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      this._siftDown(0);
    }
    return top;
  }
  get size() {
    return this.items.length;
  }
  _siftUp(i) {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[i].f >= this.items[p].f) break;
      [this.items[i], this.items[p]] = [this.items[p], this.items[i]];
      i = p;
    }
  }
  _siftDown(i) {
    const n = this.items.length;
    while (true) {
      let smallest = i;
      const l = i * 2 + 1;
      const r = i * 2 + 2;
      if (l < n && this.items[l].f < this.items[smallest].f) smallest = l;
      if (r < n && this.items[r].f < this.items[smallest].f) smallest = r;
      if (smallest === i) break;
      [this.items[i], this.items[smallest]] = [this.items[smallest], this.items[i]];
      i = smallest;
    }
  }
}

export function findPath(grid, cols, rows, startX, startY, goalX, goalY) {
  const sx = Math.max(0, Math.min(cols - 1, Math.floor(startX)));
  const sy = Math.max(0, Math.min(rows - 1, Math.floor(startY)));
  let gx = Math.max(0, Math.min(cols - 1, Math.floor(goalX)));
  let gy = Math.max(0, Math.min(rows - 1, Math.floor(goalY)));

  if (isWallTile(grid, gx, gy)) {
    // Snap to closest walkable neighbor
    let best = null;
    let bestD = Infinity;
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        const tx = gx + ox;
        const ty = gy + oy;
        if (!isWallTile(grid, tx, ty)) {
          const d = ox * ox + oy * oy;
          if (d < bestD) {
            bestD = d;
            best = [tx, ty];
          }
        }
      }
    }
    if (!best) return [];
    [gx, gy] = best;
  }

  if (sx === gx && sy === gy) return [{ x: gx, y: gy }];

  const total = cols * rows;
  const gScore = new Float32Array(total);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);

  const idx = (x, y) => y * cols + x;
  const startIdx = idx(sx, sy);
  const goalIdx = idx(gx, gy);

  const h = (x, y) => {
    const dx = Math.abs(x - gx);
    const dy = Math.abs(y - gy);
    return dx + dy + (1.4142 - 2) * Math.min(dx, dy);
  };

  gScore[startIdx] = 0;
  const open = new MinHeap();
  open.push({ x: sx, y: sy, i: startIdx, f: h(sx, sy) });

  let iterations = 0;
  while (open.size > 0 && iterations++ < 2500) {
    const cur = open.pop();
    if (cur.i === goalIdx) {
      const path = [];
      let ci = goalIdx;
      while (ci !== -1 && ci !== startIdx) {
        const py = Math.floor(ci / cols);
        const px = ci - py * cols;
        path.push({ x: px, y: py });
        ci = cameFrom[ci];
      }
      path.reverse();
      return path;
    }
    if (closed[cur.i]) continue;
    closed[cur.i] = 1;

    for (const n of NEIGHBORS) {
      const nx = cur.x + n.dx;
      const ny = cur.y + n.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (isWallTile(grid, nx, ny)) continue;

      // Prevent diagonal corner clipping
      if (n.dx !== 0 && n.dy !== 0) {
        if (isWallTile(grid, cur.x + n.dx, cur.y) || isWallTile(grid, cur.x, cur.y + n.dy)) {
          continue;
        }
      }

      const ni = idx(nx, ny);
      if (closed[ni]) continue;

      const tentative = gScore[cur.i] + n.cost;
      if (tentative < gScore[ni]) {
        cameFrom[ni] = cur.i;
        gScore[ni] = tentative;
        open.push({ x: nx, y: ny, i: ni, f: tentative + h(nx, ny) });
      }
    }
  }

  return [];
}
