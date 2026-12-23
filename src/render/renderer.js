/**
 * ShadowGrid — Main High-DPI Canvas Renderer
 * Dark neo-tactical stealth aesthetic with:
 *  - Architectural slate floor tiles & subtle grid seams
 *  - Quiet vent grates / acoustic floor strips
 *  - 3D-extruded top-down walls & cover pillars/server racks with drop shadows
 *  - Glowing animated Extraction Terminal & security camera props
 *  - Translucent thermal BeliefMap heatmap (blue -> amber -> crimson)
 *  - Crisp 2D raycasted vision cones anchored to each guard's flashlight tip
 *  - Dashed radio-wave arcs linking guards during radio alerts
 *  - Sound waves, arcing pebbles, hover probability tooltip, pebble range ring
 */

import { TILE, isWallTile } from '../levels/levels.js';
import { PEBBLE_MAX_RANGE, ROUND_PHASE } from '../engine/world.js';
import { drawPlayerRig, drawGuardRig, getFlashlightTip, STATE_COLORS } from './characterRenderer.js';

function thermalColor(p) {
  // Smooth blue -> cyan -> amber -> crimson gradient
  const c = Math.max(0, Math.min(1, p));
  let r, g, b;
  if (c < 0.35) {
    const t = c / 0.35;
    r = Math.round(30 + t * 20);
    g = Math.round(115 + t * 115);
    b = Math.round(240 - t * 20);
  } else if (c < 0.7) {
    const t = (c - 0.35) / 0.35;
    r = Math.round(50 + t * 200);
    g = Math.round(230 - t * 75);
    b = Math.round(220 - t * 190);
  } else {
    const t = (c - 0.7) / 0.3;
    r = Math.round(250 - t * 10);
    g = Math.round(155 - t * 110);
    b = Math.round(30 + t * 35);
  }
  const alpha = 0.08 + Math.pow(c, 0.75) * 0.56;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.viewWidth = 1;
    this.viewHeight = 1;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    // Offscreen static map layer cache per level for blazing 60fps
    this.staticCanvas = document.createElement('canvas');
    this.staticCtx = this.staticCanvas.getContext('2d');
    this.cachedLevelId = null;
  }

  resize(width, height, world) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewWidth = Math.max(1, width);
    this.viewHeight = Math.max(1, height);
    this.canvas.width = Math.round(this.viewWidth * this.dpr);
    this.canvas.height = Math.round(this.viewHeight * this.dpr);

    // Dynamically reserve exact space for top HUD & bottom reasoning ticker (zero overlap on any viewport!)
    const padX = 16;
    const topBar = document.querySelector('.hud-top');
    const bottomBar = document.querySelector('.hud-bottom');
    const padTop = topBar ? Math.ceil(topBar.getBoundingClientRect().bottom + 8) : 64;
    const padBottom = bottomBar ? Math.ceil(this.viewHeight - bottomBar.getBoundingClientRect().top + 8) : 64;
    const availW = Math.max(180, this.viewWidth - padX * 2);
    const availH = Math.max(140, this.viewHeight - padTop - padBottom);

    this.scale = Math.min(availW / world.width, availH / world.height);
    this.offsetX = (this.viewWidth - world.width * this.scale) * 0.5;
    this.offsetY = padTop + (availH - world.height * this.scale) * 0.5;
  }

  screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - this.offsetX) / this.scale,
      y: (sy - this.offsetY) / this.scale,
    };
  }

  _buildStaticMap(world) {
    const { level, cols, rows, tileSize } = world;
    const theme = level.theme;
    this.staticCanvas.width = world.width;
    this.staticCanvas.height = world.height;
    const ctx = this.staticCtx;

    // Base architectural floor tiles
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const px = x * tileSize;
        const py = y * tileSize;
        const t = level.grid[y * cols + x];

        if (t === TILE.QUIET) {
          ctx.fillStyle = theme.quietA;
          ctx.fillRect(px, py, tileSize, tileSize);
          // Subtle diagonal acoustic vent slats
          ctx.fillStyle = theme.quietStripe;
          for (let s = 4; s < tileSize; s += 8) {
            ctx.fillRect(px + 4, py + s, tileSize - 8, 2.2);
          }
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py + 0.5, tileSize - 1, tileSize - 1);
        } else {
          ctx.fillStyle = (x + y) % 2 === 0 ? theme.floorA : theme.floorB;
          ctx.fillRect(px, py, tileSize, tileSize);

          // Micro architectural seam & corner rivet
          ctx.strokeStyle = theme.floorSeam;
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py + 0.5, tileSize - 1, tileSize - 1);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
          ctx.fillRect(px + 2, py + 2, 2, 2);
        }
      }
    }

    // Subtle floor decals / markings
    if (level.props) {
      for (const prop of level.props) {
        if (prop.type === 'floorLabel') {
          ctx.save();
          ctx.font = '700 10px "Inter", "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(prop.text, prop.x * tileSize, prop.y * tileSize);
          ctx.restore();
        } else if (prop.type === 'vaultRing') {
          const cx = prop.x * tileSize;
          const cy = prop.y * tileSize;
          ctx.save();
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.2)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, tileSize * 2.1, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.arc(cx, cy, tileSize * 1.45, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        } else if (prop.type === 'desk') {
          const cx = prop.x * tileSize;
          const cy = prop.y * tileSize;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.fillStyle = 'rgba(0,0,0,0.3)';
          ctx.fillRect(-20, -10, 44, 24);
          ctx.fillStyle = '#252f41';
          ctx.fillRect(-22, -12, 44, 24);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
          ctx.strokeRect(-22, -12, 44, 24);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
          ctx.fillRect(-14, -7, 12, 6);
          ctx.fillRect(4, -7, 10, 6);
          ctx.restore();
        }
      }
    }

    // Soft cast shadows beneath walls & cover
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (!isWallTile(level.grid, x, y)) continue;
        const px = x * tileSize;
        const py = y * tileSize;
        ctx.fillRect(px + 7, py + 9, tileSize, tileSize);
      }
    }

    // 3D-extruded walls & cover racks
    const extrude = 9;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const t = level.grid[y * cols + x];
        if (t !== TILE.WALL && t !== TILE.COVER) continue;
        const px = x * tileSize;
        const py = y * tileSize;

        if (t === TILE.WALL) {
          // South vertical face (extrusion)
          ctx.fillStyle = theme.wallFront;
          ctx.fillRect(px, py + tileSize - extrude, tileSize, extrude);
          // Top slab
          ctx.fillStyle = theme.wallTop;
          ctx.fillRect(px, py - extrude * 0.4, tileSize, tileSize - extrude * 0.6);
          // Top bevel highlight
          ctx.fillStyle = theme.wallHighlight;
          ctx.fillRect(px, py - extrude * 0.4, tileSize, 2);
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py - extrude * 0.4 + 0.5, tileSize - 1, tileSize - extrude * 0.6 - 1);
        } else {
          // Cover pillar / Server rack
          const inset = 3;
          ctx.fillStyle = theme.coverFront;
          ctx.fillRect(px + inset, py + tileSize - extrude, tileSize - inset * 2, extrude - 1);
          ctx.fillStyle = theme.coverTop;
          ctx.fillRect(px + inset, py + inset - 3, tileSize - inset * 2, tileSize - inset - extrude + 2);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.lineWidth = 1;
          ctx.strokeRect(
            px + inset + 0.5,
            py + inset - 2.5,
            tileSize - inset * 2 - 1,
            tileSize - inset - extrude + 1
          );

          // Level-specific cover detail
          if (theme.name === 'server') {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(px + 8, py + 8, tileSize - 16, tileSize - 22);
            ctx.fillStyle = theme.coverAccent;
            ctx.fillRect(px + 11, py + 11, 5, 2.5);
            ctx.fillStyle = '#4ade80';
            ctx.fillRect(px + 20, py + 11, 3, 2.5);
            ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
            ctx.fillRect(px + 11, py + 18, tileSize - 22, 2);
          } else {
            ctx.fillStyle = theme.coverAccent;
            ctx.globalAlpha = 0.25;
            ctx.fillRect(px + 8, py + 5, tileSize - 16, 3);
            ctx.globalAlpha = 1;
          }
        }
      }
    }

    this.cachedLevelId = level.id;
  }

  render(world) {
    if (this.cachedLevelId !== world.level.id) {
      this._buildStaticMap(world);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Outer frame backdrop (sleek dark tactical slate)
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);

    // Subtle radial ambient glow behind arena
    const bgGrad = ctx.createRadialGradient(
      this.viewWidth * 0.5,
      this.viewHeight * 0.5,
      60,
      this.viewWidth * 0.5,
      this.viewHeight * 0.5,
      Math.max(this.viewWidth, this.viewHeight) * 0.72
    );
    bgGrad.addColorStop(0, 'rgba(30, 41, 59, 0.32)');
    bgGrad.addColorStop(1, 'rgba(9, 13, 20, 0.95)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);

    // Smooth harmonic micro-shake + subtle dynamic zoom during chases
    const zoom = 1 + (world.chaseIntensity || 0) * 0.018;
    const cx = this.viewWidth * 0.5;
    const cy = this.viewHeight * 0.5;
    ctx.translate(cx + (world.shakeOffsetX || 0), cy + (world.shakeOffsetY || 0));
    ctx.scale(zoom, zoom);
    ctx.translate(-cx + this.offsetX, -cy + this.offsetY);
    ctx.scale(this.scale, this.scale);

    // Outer map border glow
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.9)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-4, -4, world.width + 8, world.height + 8);
    ctx.restore();

    // 1. Cached static world
    ctx.drawImage(this.staticCanvas, 0, 0);

    // 2. Animated subtle LED blinkers on Server Labyrinth racks
    if (world.level.theme.name === 'server') {
      this._drawServerBlinkers(ctx, world);
    }

    // 3. Shared Suspicion Heatmap (BeliefMap)
    if (world.showHeatmap) {
      this._drawHeatmap(ctx, world);
    }

    // 4. Guard patrol / search route hints (subtle)
    this._drawSearchClaimMarkers(ctx, world);

    // 5. Extraction Terminal Zone
    this._drawExtractionZone(ctx, world);

    // 6. Sound Waves
    this._drawSoundWaves(ctx, world);

    // 7. Pebble throw preview reticle (when playing)
    if (world.phase === ROUND_PHASE.PLAYING) {
      this._drawThrowPreview(ctx, world);
    }

    // 8. Raycasted Vision Cones (anchored smoothly to guard flashlight tips)
    this._drawVisionCones(ctx, world);

    // 9. Radio-wave dashed arcs connecting guards during radio alerts
    this._drawRadioArcs(ctx, world);

    // 10. Decorative rotating security cameras
    this._drawCameras(ctx, world);

    // 11. Particles (dust / sparks)
    this._drawParticles(ctx, world);

    // 12. Player & Guard Articulated Rigs
    if (world.player) {
      drawPlayerRig(ctx, world.player);
    }
    for (const g of world.guards) {
      drawGuardRig(ctx, g, world.globalTime);
    }

    // 13. Flying Arcing Pebbles
    this._drawPebbles(ctx, world);

    // 14. Hover Probability Tooltip (when Heatmap ON)
    if (world.showHeatmap && world.hoverTile && world.phase === ROUND_PHASE.PLAYING) {
      this._drawHoverTooltip(ctx, world);
    }

    // Crisp inner hairline border
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, world.width, world.height);

    ctx.restore();

    // Screen-space chase tension & spotted crimson vignette pulse
    const vigAlpha =
      (world.chaseIntensity || 0) * (0.20 + Math.sin(world.globalTime * 7.2) * 0.05) +
      (world.spotFlash || 0) * 0.28;
    if (vigAlpha > 0.01) {
      ctx.save();
      ctx.scale(this.dpr, this.dpr);
      const vg = ctx.createRadialGradient(
        this.viewWidth * 0.5,
        this.viewHeight * 0.5,
        Math.min(this.viewWidth, this.viewHeight) * 0.34,
        this.viewWidth * 0.5,
        this.viewHeight * 0.5,
        Math.max(this.viewWidth, this.viewHeight) * 0.68
      );
      vg.addColorStop(0, 'rgba(244, 63, 94, 0)');
      vg.addColorStop(1, `rgba(225, 29, 72, ${Math.min(0.45, vigAlpha).toFixed(3)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);
      ctx.restore();
    }
  }

  _drawServerBlinkers(ctx, world) {
    const { level, cols, rows, tileSize, globalTime } = world;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (level.grid[y * cols + x] !== TILE.COVER) continue;
        const hash = (x * 17 + y * 31) % 7;
        const blink = Math.sin(globalTime * (2.5 + hash * 0.4) + hash) > 0.2;
        if (!blink) continue;
        ctx.fillStyle = hash % 2 === 0 ? 'rgba(34, 211, 238, 0.85)' : 'rgba(74, 222, 128, 0.8)';
        ctx.fillRect(x * tileSize + 27, y * tileSize + 11, 3, 2.5);
      }
    }
  }

  _drawHeatmap(ctx, world) {
    const { beliefMap, cols, rows, tileSize, level } = world;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const p = beliefMap.displayProb[i];
        if (p < 0.025 || isWallTile(level.grid, x, y)) continue;
        const px = x * tileSize;
        const py = y * tileSize;

        ctx.fillStyle = thermalColor(p);
        ctx.fillRect(px + 2, py + 2, tileSize - 4, tileSize - 4);

        // Crisp subtle border on hot cells
        if (p > 0.38) {
          ctx.strokeStyle =
            p > 0.78 ? 'rgba(244, 63, 94, 0.55)' : 'rgba(251, 191, 36, 0.36)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 2.5, py + 2.5, tileSize - 5, tileSize - 5);
        }

        // Tiny numeric probability value inside high-probability tiles
        if (p > 0.28) {
          ctx.font = '700 9px "Inter", "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${Math.round(p * 100)}`, px + tileSize * 0.5, py + tileSize * 0.5);
        }
      }
    }
  }

  _drawSearchClaimMarkers(ctx, world) {
    if (!world.showHeatmap) return;
    const { tileSize, squadTargets, guards } = world;
    for (const [guardId, tile] of squadTargets.entries()) {
      const g = guards.find((gg) => gg.id === guardId);
      if (!g || !tile) continue;
      const tx = (tile.x + 0.5) * tileSize;
      const ty = (tile.y + 0.5) * tileSize;
      ctx.save();
      ctx.strokeStyle = g.accent;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(g.x, g.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.setLineDash([]);

      // Target reticle diamond
      ctx.translate(tx, ty);
      ctx.rotate(Math.PI / 4);
      ctx.strokeRect(-6, -6, 12, 12);
      ctx.restore();
    }
  }

  _drawExtractionZone(ctx, world) {
    const ex = world.level.extraction;
    const ts = world.tileSize;
    const cx = (ex.x + 0.5) * ts;
    const cy = (ex.y + 0.5) * ts;
    const r = ex.radius * ts * 0.72;
    const pulse = Math.sin(world.globalTime * 3.2) * 0.5 + 0.5;

    ctx.save();
    // Radial glow pad
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r * 1.45);
    grad.addColorStop(0, `rgba(16, 185, 129, ${0.38 + pulse * 0.14})`);
    grad.addColorStop(0.65, 'rgba(16, 185, 129, 0.12)');
    grad.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
    ctx.fill();

    // Rotating dashed outer ring
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(world.globalTime * 0.65);
    ctx.strokeStyle = `rgba(52, 211, 153, ${0.55 + pulse * 0.35})`;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Inner terminal beacon
    ctx.fillStyle = '#064e3b';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Upward chevron extraction icon
    ctx.strokeStyle = '#a7f3d0';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + 2);
    ctx.lineTo(cx, cy - 4);
    ctx.lineTo(cx + 5, cy + 2);
    ctx.stroke();

    ctx.font = '800 9.5px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#6ee7b7';
    ctx.textAlign = 'center';
    ctx.fillText('EXTRACT', cx, cy + r + 13);
    ctx.restore();
  }

  _drawVisionCones(ctx, world) {
    for (const g of world.guards) {
      const cone = world.visionCones.get(g.id);
      if (!cone || cone.points.length < 3) continue;

      const ox = cone.originX ?? getFlashlightTip(g).x;
      const oy = cone.originY ?? getFlashlightTip(g).y;
      const st = STATE_COLORS[g.state] || STATE_COLORS.PATROL;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      for (let i = 1; i < cone.points.length; i++) {
        ctx.lineTo(cone.points[i].x, cone.points[i].y);
      }
      ctx.closePath();

      const grad = ctx.createRadialGradient(ox, oy, 2, ox, oy, g.visionRange);
      if (g.state === 'CHASE') {
        grad.addColorStop(0, 'rgba(244, 63, 94, 0.52)');
        grad.addColorStop(0.55, 'rgba(244, 63, 94, 0.24)');
        grad.addColorStop(1, 'rgba(244, 63, 94, 0.02)');
      } else if (g.state === 'SUSPICIOUS' || g.state === 'SEARCH') {
        grad.addColorStop(0, 'rgba(251, 146, 60, 0.45)');
        grad.addColorStop(0.55, 'rgba(251, 146, 60, 0.20)');
        grad.addColorStop(1, 'rgba(251, 146, 60, 0.02)');
      } else {
        grad.addColorStop(0, 'rgba(253, 224, 130, 0.36)');
        grad.addColorStop(0.55, 'rgba(245, 185, 85, 0.14)');
        grad.addColorStop(1, 'rgba(245, 185, 85, 0.01)');
      }

      ctx.fillStyle = grad;
      ctx.fill();

      // Subtle crisp outer beam edge (no flickering on corners)
      ctx.strokeStyle = st.glow;
      ctx.lineWidth = 1.05;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawSoundWaves(ctx, world) {
    for (const s of world.soundEvents) {
      const alpha = Math.max(0, 1 - s.age / s.maxAge);
      ctx.save();
      ctx.beginPath();
      ctx.arc(s.worldX, s.worldY, s.currentRadius, 0, Math.PI * 2);
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = alpha * (s.isPebble ? 0.85 : 0.6);
      ctx.lineWidth = s.isPebble ? 2.6 : 1.7;
      ctx.stroke();

      if (s.isPebble && s.currentRadius > 22) {
        ctx.beginPath();
        ctx.arc(s.worldX, s.worldY, s.currentRadius * 0.65, 0, Math.PI * 2);
        ctx.globalAlpha = alpha * 0.45;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawRadioArcs(ctx, world) {
    for (const arc of world.radioArcs) {
      const progress = arc.age / arc.maxAge;
      const alpha = Math.max(0, 1 - progress);
      const mx = (arc.fromX + arc.toX) * 0.5;
      const my = (arc.fromY + arc.toY) * 0.5;
      const dx = arc.toX - arc.fromX;
      const dy = arc.toY - arc.fromY;
      const nx = -dy * 0.16;
      const ny = dx * 0.16;

      ctx.save();
      ctx.strokeStyle = arc.color;
      ctx.globalAlpha = alpha * 0.9;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 6]);
      ctx.lineDashOffset = -world.globalTime * 48;
      ctx.beginPath();
      ctx.moveTo(arc.fromX, arc.fromY);
      ctx.quadraticCurveTo(mx + nx, my + ny, arc.toX, arc.toY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Small signal badge traveling along arc
      const t = (world.globalTime * 1.8) % 1;
      const inv = 1 - t;
      const px = inv * inv * arc.fromX + 2 * inv * t * (mx + nx) + t * t * arc.toX;
      const py = inv * inv * arc.fromY + 2 * inv * t * (my + ny) + t * t * arc.toY;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawThrowPreview(ctx, world) {
    const p = world.player;
    const m = world.mouseWorld;
    if (!p || !m) return;
    const dx = m.x - p.x;
    const dy = m.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 24) return;
    if (m.x < 0 || m.y < 0 || m.x > world.width || m.y > world.height) return;

    const clamped = Math.min(dist, PEBBLE_MAX_RANGE);
    const tx = p.x + (dx / dist) * clamped;
    const ty = p.y + (dy / dist) * clamped;

    ctx.save();
    ctx.strokeStyle = world.pebbleCooldown > 0 ? 'rgba(148,163,184,0.22)' : 'rgba(250, 204, 21, 0.38)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(tx, ty, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = world.pebbleCooldown > 0 ? 'rgba(148,163,184,0.3)' : 'rgba(250, 204, 21, 0.75)';
    ctx.beginPath();
    ctx.arc(tx, ty, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawPebbles(ctx, world) {
    for (const pb of world.pebbles) {
      // Ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.ellipse(pb.x, pb.y + 2, 4.5, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      // Arcing metallic pebble
      ctx.fillStyle = '#fde047';
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.arc(pb.x, pb.y - pb.z, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  _drawCameras(ctx, world) {
    if (!world.level.props) return;
    const ts = world.tileSize;
    for (const prop of world.level.props) {
      if (prop.type !== 'camera') continue;
      const cx = prop.x * ts;
      const cy = prop.y * ts;
      const sweep = prop.angle + Math.sin(world.globalTime * 0.8 + cx) * 0.35;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(sweep);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.fillRect(-5, -4, 14, 8);
      ctx.strokeRect(-5, -4, 14, 8);
      // Blinking red LED
      ctx.fillStyle = Math.sin(world.globalTime * 4 + cy) > 0 ? '#ef4444' : '#7f1d1d';
      ctx.beginPath();
      ctx.arc(6, 0, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawParticles(ctx, world) {
    for (const pt of world.particles) {
      const a = 1 - pt.age / pt.maxAge;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.6 + a * 0.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawHoverTooltip(ctx, world) {
    if (!world.showHeatmap) return;
    const { x, y } = world.hoverTile;
    if (x < 0 || y < 0 || x >= world.cols || y >= world.rows) return;
    const tile = world.level.grid[y * world.cols + x];
    if (tile === TILE.WALL || tile === TILE.COVER) return;
    const p = world.beliefMap.getProb(x, y);
    if (p <= 0.01) return; // Zero clutter during chase/stealth (never show P=0%)

    const ts = world.tileSize;
    const kind = tile === TILE.QUIET ? 'QUIET VENT' : 'FLOOR';

    // Highlight hovered tile
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(x * ts + 1, y * ts + 1, ts - 2, ts - 2);

    const text = `(${x},${y}) · ${kind} · P=${Math.round(p * 100)}%`;
    ctx.font = '600 10.5px "Inter", "Segoe UI", system-ui, sans-serif';
    const tw = ctx.measureText(text).width + 14;
    const th = 22;
    let bx = (x + 1) * ts + 6;
    let by = y * ts - 4;
    if (bx + tw > world.width) bx = x * ts - tw - 6;
    if (by < 4) by = y * ts + ts + 4;

    ctx.fillStyle = 'rgba(11, 17, 29, 0.92)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, tw, th, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + 7, by + th * 0.5 + 0.5);
    ctx.restore();
  }
}
