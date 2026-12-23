/**
 * ShadowGrid — Procedural Articulated Top-Down Character Renderer
 * Renders multi-part human rigs (boots, shoulders, torso armor, swinging arms,
 * helmet/visor, tactical flashlight, shoulder radio) with sine-wave gait cycle.
 *
 * Exports `getFlashlightTip(guard)` so vision beam origin attaches cleanly
 * to the physical flashlight lens tip!
 */

import { GUARD_STATE } from '../ai/guardAgent.js';

export const STATE_COLORS = Object.freeze({
  PATROL: { main: '#f5b955', glow: 'rgba(245, 185, 85, 0.34)', badgeBg: 'rgba(30, 38, 52, 0.88)', text: '#fde68a' },
  SUSPICIOUS: { main: '#fb923c', glow: 'rgba(251, 146, 60, 0.42)', badgeBg: 'rgba(67, 29, 10, 0.9)', text: '#fed7aa' },
  CHASE: { main: '#f43f5e', glow: 'rgba(244, 63, 94, 0.52)', badgeBg: 'rgba(76, 5, 25, 0.92)', text: '#fecdd3' },
  SEARCH: { main: '#fb923c', glow: 'rgba(251, 146, 60, 0.38)', badgeBg: 'rgba(54, 28, 12, 0.9)', text: '#fdba74' },
  RETURN: { main: '#60a5fa', glow: 'rgba(96, 165, 250, 0.28)', badgeBg: 'rgba(23, 37, 64, 0.88)', text: '#bfdbfe' },
});

function roundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Exact world coordinates of a guard's right-hand flashlight lens tip.
 * Mirrors the exact head/arm rotation, sprint lean, and flashlight sway
 * used in `drawGuardRig` so vision beam origin stays locked to the lens.
 */
export function getFlashlightTip(guard) {
  const leanOffset = (guard.leanAmount || 0) * 3.1;
  const swayBob = Math.sin(guard.gaitPhase) * (guard.leanAmount || 0) * 1.4;
  const localX = 20.5 + leanOffset + swayBob;
  const localY = 10.0;
  const eyeA = guard.getEyeAngle();
  const c = Math.cos(eyeA);
  const s = Math.sin(eyeA);
  return {
    x: guard.x + localX * c - localY * s,
    y: guard.y + localX * s + localY * c,
  };
}

/**
 * Draw the Player operative rig with counter-twisting shoulders,
 * articulated upper/lower arm bends, and dynamic stride animation.
 */
export function drawPlayerRig(ctx, player) {
  const { x, y, angle, gaitPhase, speed, crouchLerp, leanLerp, throwTimer } = player;
  const normSpeed = Math.min(1.4, speed / 120);
  const strideAmp = normSpeed * (1 - crouchLerp * 0.48);
  const phaseSin = Math.sin(gaitPhase);
  const phaseCos = Math.cos(gaitPhase);
  const footSwing = phaseSin * (6.8 + leanLerp * 2.2) * strideAmp;
  const leftFootLift = Math.max(0, phaseCos) * strideAmp;
  const rightFootLift = Math.max(0, -phaseCos) * strideAmp;
  const armSwing = -phaseSin * (5.5 + leanLerp * 2.6) * strideAmp;
  const torsoTwist = -phaseSin * (0.11 + leanLerp * 0.08) * strideAmp;
  const bobY = Math.sin(gaitPhase * 2) * (0.9 + leanLerp * 0.6) * strideAmp;
  const bodyScale = 1 - crouchLerp * 0.13;
  const leanOffset = leanLerp * 4.4;

  ctx.save();
  ctx.translate(x, y);

  // Subtle stance aura ring on ground (cyan sneak, muted walk, warm sprint)
  const ringColor =
    player.stance === 'sneak'
      ? 'rgba(45, 212, 191, 0.35)'
      : player.stance === 'sprint'
      ? 'rgba(251, 146, 60, 0.46)'
      : 'rgba(56, 189, 248, 0.28)';
  ctx.beginPath();
  ctx.arc(0, 0, 18 * bodyScale + (player.stance === 'sprint' ? 2.5 : 0), 0, Math.PI * 2);
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = player.stance === 'sneak' ? 1.5 : 2;
  if (player.stance === 'sneak') ctx.setLineDash([4, 4]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Soft ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
  ctx.beginPath();
  ctx.ellipse(2, 4, (15 + leanLerp * 2) * bodyScale, 12.5 * bodyScale, angle, 0, Math.PI * 2);
  ctx.fill();

  ctx.rotate(angle);
  ctx.scale(bodyScale, bodyScale);
  ctx.translate(leanOffset, bobY);

  // Alternating tactical boots with subtle lift scale during stride
  ctx.fillStyle = '#0f172a';
  const lLen = 9.5 + leftFootLift * 1.8;
  const rLen = 9.5 + rightFootLift * 1.8;
  roundedRect(ctx, -4.5 + footSwing, -8.8, lLen, 5.2, 2.5);
  ctx.fill();
  roundedRect(ctx, -4.5 - footSwing, 3.6, rLen, 5.2, 2.5);
  ctx.fill();
  ctx.fillStyle = '#475569';
  ctx.fillRect(0.5 + footSwing, -8.0, 3.2, 3.6);
  ctx.fillRect(0.5 - footSwing, 4.4, 3.2, 3.6);

  // Upper body rotates with counter-twist opposite the stepping legs
  ctx.save();
  ctx.rotate(torsoTwist);

  // Sleek stealth backpack
  ctx.fillStyle = '#1e293b';
  roundedRect(ctx, -10.8, -7, 7, 14, 2.5);
  ctx.fill();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-8.8, -4);
  ctx.lineTo(-8.8, 4);
  ctx.stroke();

  // Articulated Left Arm (upper arm + bent forearm + gloved hand)
  ctx.save();
  ctx.translate(-0.5, -10.8);
  const leftSwing = armSwing - crouchLerp * 2;
  const leftElbowAngle = -0.22 - Math.max(0, leftSwing) * 0.055;
  ctx.rotate(leftSwing * 0.045);
  ctx.fillStyle = '#1e293b';
  roundedRect(ctx, -3, -2.5, 8.2, 5, 2.4);
  ctx.fill();
  ctx.translate(4.6, 0);
  ctx.rotate(leftElbowAngle);
  ctx.fillStyle = '#263348';
  roundedRect(ctx, -1.5, -2.3, 7.8, 4.6, 2.2);
  ctx.fill();
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.arc(6.2, 0, 2.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Articulated Right Arm (swings opposite left, or flicks forward throwing pebble)
  ctx.save();
  ctx.translate(-0.5, 10.8);
  const throwFlick = throwTimer > 0 ? Math.sin((throwTimer / 0.25) * Math.PI) * 9 : 0;
  const rightSwing = -armSwing + throwFlick;
  const rightElbowAngle = 0.22 + Math.max(0, rightSwing) * 0.055;
  ctx.rotate(-rightSwing * 0.045);
  ctx.fillStyle = '#1e293b';
  roundedRect(ctx, -3, -2.5, 8.2, 5, 2.4);
  ctx.fill();
  ctx.translate(4.6, 0);
  ctx.rotate(rightElbowAngle);
  ctx.fillStyle = '#263348';
  roundedRect(ctx, -1.5, -2.3, 7.8, 4.6, 2.2);
  ctx.fill();
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(6.2, 0, 2.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Shoulders / torso stealth suit
  ctx.fillStyle = '#1f2937';
  roundedRect(ctx, -6.5, -11.8, 13.5, 23.6, 6.2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Subtle sculpted shoulder pads
  ctx.fillStyle = '#162032';
  roundedRect(ctx, -4, -12.1, 8, 4.6, 2.1);
  ctx.fill();
  roundedRect(ctx, -4, 7.5, 8, 4.6, 2.1);
  ctx.fill();

  // Chest harness detail
  ctx.fillStyle = '#0f172a';
  roundedRect(ctx, -3, -7.2, 8, 14.4, 2.5);
  ctx.fill();
  ctx.fillStyle = player.stance === 'sneak' ? '#2dd4bf' : '#38bdf8';
  ctx.fillRect(1.5, -5.2, 2.2, 10.4);

  ctx.restore(); // End torso twist

  // Head / hood stabilizes forward slightly against torso twist
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(1.2, 0, 7.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(0.4, 0, 6.3, Math.PI * 0.45, Math.PI * 1.55);
  ctx.fill();

  // Directional goggles / visor
  ctx.fillStyle = player.stance === 'sneak' ? '#2dd4bf' : '#38bdf8';
  ctx.shadowColor = player.stance === 'sneak' ? '#2dd4bf' : '#38bdf8';
  ctx.shadowBlur = 6;
  roundedRect(ctx, 4.6, -4.6, 3.6, 9.2, 1.8);
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.restore();

  // Subtle stamina arc right beneath player when sprinting or recharging
  if (player.stamina < 0.99) {
    const bw = 28;
    const bh = 3.2;
    ctx.save();
    ctx.translate(x - bw / 2, y + 21);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    roundedRect(ctx, 0, 0, bw, bh, 1.6);
    ctx.fill();
    ctx.fillStyle = player.exhausted ? '#f43f5e' : '#38bdf8';
    roundedRect(ctx, 0, 0, bw * player.stamina, bh, 1.6);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Draw a Tactical Guard rig with dynamic shoulder twist, articulated arm/leg
 * sprint cycle, flashlight sway synced to `getFlashlightTip`, radio pulse,
 * head sweep, and floating pill label.
 */
export function drawGuardRig(ctx, guard, time) {
  const { x, y, angle, gaitPhase, speed, state, leanAmount, radioPulseTimer } = guard;
  const eyeAngle = guard.getEyeAngle();
  const stColor = STATE_COLORS[state] || STATE_COLORS.PATROL;
  const normSpeed = Math.min(1.5, speed / 95);
  const phaseSin = Math.sin(gaitPhase);
  const phaseCos = Math.cos(gaitPhase);
  const isChaseSprint = state === GUARD_STATE.CHASE && speed > 45;

  const footSwing = phaseSin * (isChaseSprint ? 8.8 : 6.0) * Math.min(1.15, normSpeed);
  const leftLift = Math.max(0, phaseCos) * Math.min(1, normSpeed);
  const rightLift = Math.max(0, -phaseCos) * Math.min(1, normSpeed);
  const armSwing = -phaseSin * (isChaseSprint ? 7.2 : 4.2) * Math.min(1.15, normSpeed);
  const torsoTwist = -phaseSin * (isChaseSprint ? 0.14 : 0.06) * Math.min(1, normSpeed);
  const bobY = Math.sin(gaitPhase * 2) * (isChaseSprint ? 1.25 : 0.55) * Math.min(1, normSpeed);
  const leanOffset = leanAmount * 4.5;
  const swayBob = phaseSin * leanAmount * 1.4;

  // Expanding radio broadcast pulse ring around shoulder
  if (radioPulseTimer > 0) {
    const p = 1 - radioPulseTimer / 1.1;
    const rad = 16 + Math.max(0, p) * 34;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(251, 146, 60, ${(1 - Math.max(0, p)) * 0.7})`;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(x, y);

  // Soft ground contact shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
  ctx.beginPath();
  ctx.ellipse(2.5, 4.5, 16 + leanAmount * 2.2, 13.5, angle, 0, Math.PI * 2);
  ctx.fill();

  // Body rotated to movement angle
  ctx.save();
  ctx.rotate(angle);
  ctx.translate(leanOffset, bobY);

  // Alternating tactical boots with subtle lift length
  ctx.fillStyle = '#090d16';
  roundedRect(ctx, -4.8 + footSwing, -9.2, 10 + leftLift * 2.0, 5.5, 2.5);
  ctx.fill();
  roundedRect(ctx, -4.8 - footSwing, 3.7, 10 + rightLift * 2.0, 5.5, 2.5);
  ctx.fill();
  ctx.fillStyle = '#334155';
  ctx.fillRect(0.2 + footSwing, -8.3, 3.0, 3.6);
  ctx.fillRect(0.2 - footSwing, 4.6, 3.0, 3.6);

  // Upper torso twists opposite legs while sprinting/walking
  ctx.save();
  ctx.rotate(torsoTwist);

  // Tactical belt / rear comms pack
  ctx.fillStyle = '#1f2937';
  roundedRect(ctx, -10.2, -7.5, 6.5, 15, 2.2);
  ctx.fill();
  // Antenna stub
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(-10.8, -5.8, 2.2, 1.8);

  // Articulated Left Arm (upper arm + bent forearm pumping during chase)
  ctx.save();
  ctx.translate(-0.5, -11.2);
  const leftElbow = isChaseSprint ? -0.46 - Math.max(0, armSwing) * 0.04 : -0.18;
  ctx.rotate(armSwing * 0.052);
  ctx.fillStyle = '#2d3748';
  roundedRect(ctx, -3, -2.7, 8.2, 5.4, 2.4);
  ctx.fill();
  ctx.translate(4.5, 0);
  ctx.rotate(leftElbow);
  ctx.fillStyle = '#3b475c';
  roundedRect(ctx, -1.5, -2.4, 7.6, 4.8, 2.2);
  ctx.fill();
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.arc(6.0, 0, 2.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Shoulders / armored vest
  ctx.fillStyle = '#293241';
  roundedRect(ctx, -7, -12.4, 14.5, 24.8, 6);
  ctx.fill();
  ctx.strokeStyle = stColor.main;
  ctx.lineWidth = state === GUARD_STATE.CHASE ? 1.8 : 1.15;
  ctx.stroke();

  // Armor shoulder pads
  ctx.fillStyle = '#1b2230';
  roundedRect(ctx, -4.5, -12.8, 9, 5.4, 2.1);
  ctx.fill();
  roundedRect(ctx, -4.5, 7.4, 9, 5.4, 2.1);
  ctx.fill();

  // Glowing shoulder radio unit on left shoulder
  const radioBlink = radioPulseTimer > 0 ? 1 : Math.sin(time * 3 + guard.id.charCodeAt(1)) > 0.85 ? 0.85 : 0.35;
  ctx.fillStyle = radioPulseTimer > 0 ? '#fb923c' : guard.accent;
  ctx.globalAlpha = radioBlink;
  ctx.beginPath();
  ctx.arc(-1, -10.1, radioPulseTimer > 0 ? 2.8 : 1.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Armor plate core
  ctx.fillStyle = '#161d29';
  roundedRect(ctx, -3.5, -6.8, 8.5, 13.6, 2.2);
  ctx.fill();

  ctx.restore(); // End torso twist
  ctx.restore(); // End body rotation

  // Head + Right Flashlight Arm rotate with exact `eyeAngle` (body + head sweep + sprint sway)
  ctx.save();
  ctx.rotate(eyeAngle);
  ctx.translate(leanAmount * 3.1 + swayBob, 0);

  // Right upper arm + extended forearm holding flashlight
  ctx.fillStyle = '#2d3748';
  roundedRect(ctx, -2, 7.1, 8.0, 5.2, 2.4);
  ctx.fill();
  ctx.fillStyle = '#3b475c';
  roundedRect(ctx, 4.2, 7.4, 7.5, 4.8, 2.1);
  ctx.fill();
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.arc(10.6, 9.8, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Tactical flashlight housing synced to `getFlashlightTip` (tip at ~20.5, 10.0)
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 0.8;
  roundedRect(ctx, 9.5, 7.9, 11.2, 4.2, 1.4);
  ctx.fill();
  ctx.stroke();
  // Glowing lens tip
  ctx.fillStyle = stColor.main;
  ctx.shadowColor = stColor.main;
  ctx.shadowBlur = state === GUARD_STATE.CHASE ? 14 : 9;
  ctx.fillRect(19.0, 8.4, 2.3, 3.2);
  ctx.shadowBlur = 0;

  // Tactical helmet
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.arc(1, 0, 7.9, 0, Math.PI * 2);
  ctx.fill();
  // Helmet crown highlight
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(0, 0, 6.2, Math.PI * 0.5, Math.PI * 1.5);
  ctx.fill();
  // Helmet brim / visor stripe tinted by state
  ctx.fillStyle = stColor.main;
  roundedRect(ctx, 4.8, -4.4, 3.4, 8.8, 1.5);
  ctx.fill();
  // Accent stripe
  ctx.fillStyle = guard.accent;
  ctx.fillRect(-3.8, -1.2, 6.2, 2.4);

  ctx.restore(); // End head/flashlight rotation
  ctx.restore(); // End translate(x,y)

  // Floating pill-style state label above guard
  drawGuardBadge(ctx, guard, stColor);
}

function drawGuardBadge(ctx, guard, stColor) {
  const label = `${guard.id} · ${guard.state}`;
  ctx.save();
  ctx.font = '700 9.5px "Inter", "Segoe UI", system-ui, sans-serif';
  const textW = ctx.measureText(label).width;
  const padX = 6.5;
  const bw = textW + padX * 2;
  const bh = 16;
  const bx = guard.x - bw / 2;
  const by = guard.y - 31;

  ctx.fillStyle = stColor.badgeBg;
  ctx.strokeStyle = stColor.main;
  ctx.lineWidth = 1.1;
  roundedRect(ctx, bx, by, bw, bh, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = stColor.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, guard.x, by + bh / 2 + 0.5);

  // Crisp `!` / `?` alert popup with springy scale
  if (guard.alertPopupTimer > 0 && guard.alertIcon) {
    const t = Math.min(1, guard.alertPopupTimer / 0.25);
    const popScale = 0.75 + Math.sin(t * Math.PI * 0.5) * 0.4;
    const py = by - 14 - (1 - Math.min(1, guard.alertPopupTimer)) * 3;
    ctx.save();
    ctx.translate(guard.x, py);
    ctx.scale(popScale, popScale);

    const isBang = guard.alertIcon === '!';
    ctx.fillStyle = isBang ? '#f43f5e' : '#fb923c';
    ctx.shadowColor = isBang ? '#f43f5e' : '#fb923c';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 13px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(guard.alertIcon, 0, 0.8);
    ctx.restore();
  }

  ctx.restore();
}
