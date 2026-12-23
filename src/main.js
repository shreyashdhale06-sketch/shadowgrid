/**
 * ShadowGrid — Main Application Entry Point
 * Wires World, Renderer, AudioEngine, Telemetry, HUD, input handling,
 * high-DPI resize, and the 60fps requestAnimationFrame loop.
 */

import { AudioEngine } from './engine/audio.js';
import { World, ROUND_PHASE } from './engine/world.js';
import { Renderer } from './render/renderer.js';
import { Telemetry } from './ui/telemetry.js';
import { HUD } from './ui/hud.js';

const canvas = document.getElementById('game-canvas');
const audio = new AudioEngine();
const telemetry = new Telemetry();
const renderer = new Renderer(canvas);

let hud = null;

const world = new World(audio, {
  onRoundEnd(summary) {
    telemetry.recordRound(summary);
    hud?.syncAll();
  },
  onLog(logs) {
    hud?.renderLogs(logs);
  },
  onStateChange() {
    hud?.syncAll();
  },
});

hud = new HUD(world, audio, telemetry);

function handleResize() {
  const vh = document.documentElement.clientHeight || window.innerHeight;
  const vw = document.documentElement.clientWidth || window.innerWidth;
  renderer.resize(vw, vh, world);
}
window.addEventListener('resize', handleResize);
if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => handleResize());
  const topBar = document.querySelector('.hud-top');
  const bottomBar = document.querySelector('.hud-bottom');
  if (topBar) ro.observe(topBar);
  if (bottomBar) ro.observe(bottomBar);
}
handleResize();

// Keyboard state
const keys = new Set();
function getInput() {
  return {
    up: keys.has('KeyW') || keys.has('ArrowUp'),
    down: keys.has('KeyS') || keys.has('ArrowDown'),
    left: keys.has('KeyA') || keys.has('ArrowLeft'),
    right: keys.has('KeyD') || keys.has('ArrowRight'),
    sneak: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    sprint: keys.has('Space'),
  };
}

function isTypingTarget(el) {
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

window.addEventListener('keydown', (e) => {
  if (isTypingTarget(e.target)) return;

  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }

  keys.add(e.code);

  if (e.repeat) return;

  audio.unlock();

  if (e.code === 'KeyH') {
    world.toggleHeatmap();
    hud.syncAll();
  } else if (e.code === 'KeyM') {
    world.toggleMode();
    hud.syncAll();
  } else if (e.code === 'KeyR') {
    if (world.phase === ROUND_PHASE.BRIEFING) {
      world.startPlaying();
    } else {
      world.resetRound(ROUND_PHASE.PLAYING);
    }
    hud.syncAll();
  } else if (e.code === 'KeyT') {
    hud.toggleDrawer();
  } else if (e.code === 'KeyV') {
    audio.toggleMute();
    hud.syncAll();
  } else if (e.code === 'Digit1') {
    world.loadLevel(0, world.phase === ROUND_PHASE.BRIEFING);
    hud.syncAll();
  } else if (e.code === 'Digit2') {
    world.loadLevel(1, world.phase === ROUND_PHASE.BRIEFING);
    hud.syncAll();
  } else if (e.code === 'Digit3') {
    world.loadLevel(2, world.phase === ROUND_PHASE.BRIEFING);
    hud.syncAll();
  } else if (e.code === 'Enter' && world.phase === ROUND_PHASE.BRIEFING) {
    world.startPlaying();
    hud.syncAll();
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
});

// Mouse tracking for hover tooltip & pebble throwing
canvas.addEventListener('mousemove', (e) => {
  const pt = renderer.screenToWorld(e.clientX, e.clientY);
  world.mouseWorld = pt;
  const tx = Math.floor(pt.x / world.tileSize);
  const ty = Math.floor(pt.y / world.tileSize);
  if (tx >= 0 && ty >= 0 && tx < world.cols && ty < world.rows) {
    world.hoverTile = { x: tx, y: ty };
  } else {
    world.hoverTile = null;
  }
});

canvas.addEventListener('mouseleave', () => {
  world.hoverTile = null;
});

canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  audio.unlock();
  if (world.phase !== ROUND_PHASE.PLAYING) return;
  const pt = renderer.screenToWorld(e.clientX, e.clientY);
  world.throwPebble(pt.x, pt.y);
});

// 60fps Fixed-Clamped Loop
let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  world.step(dt, getInput());
  renderer.render(world);
  hud.updateLive();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
