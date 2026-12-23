/**
 * ShadowGrid — HUD, AI Reasoning Ticker, Overlays & Telemetry Drawer Controller
 */

import { ROUND_PHASE } from '../engine/world.js';
import { LEVELS } from '../levels/levels.js';

export class HUD {
  constructor(world, audio, telemetry) {
    this.world = world;
    this.audio = audio;
    this.telemetry = telemetry;
    this.drawerOpen = false;
    this.inspectorOpen = false;

    this.els = {
      levelBtns: document.getElementById('level-buttons'),
      modeBtn: document.getElementById('btn-mode'),
      modeLabel: document.getElementById('mode-label'),
      heatmapBtn: document.getElementById('btn-heatmap'),
      audioBtn: document.getElementById('btn-audio'),
      restartBtn: document.getElementById('btn-restart'),
      timer: document.getElementById('round-timer'),
      verifiedBtn: document.getElementById('btn-verified'),
      inspectorPopover: document.getElementById('inspector-popover'),
      inspectorBody: document.getElementById('inspector-body'),
      telemetryBtn: document.getElementById('btn-telemetry'),
      telemetryCount: document.getElementById('telemetry-count'),

      tickerList: document.getElementById('ticker-list'),
      stanceBadge: document.getElementById('stance-badge'),

      briefingOverlay: document.getElementById('briefing-overlay'),
      briefingTester: document.getElementById('briefing-tester-id'),
      startBtn: document.getElementById('btn-start'),

      resultOverlay: document.getElementById('result-overlay'),
      resultTag: document.getElementById('result-tag'),
      resultTitle: document.getElementById('result-title'),
      resultSub: document.getElementById('result-sub'),
      resultTime: document.getElementById('result-time'),
      resultDetect: document.getElementById('result-detect'),
      resultMode: document.getElementById('result-mode'),
      playAgainBtn: document.getElementById('btn-play-again'),
      switchCompareBtn: document.getElementById('btn-switch-compare'),

      drawer: document.getElementById('telemetry-drawer'),
      drawerClose: document.getElementById('drawer-close'),
      drawerTester: document.getElementById('drawer-tester-id'),
      statSmartRate: document.getElementById('stat-smart-rate'),
      statSmartTime: document.getElementById('stat-smart-time'),
      statSmartCount: document.getElementById('stat-smart-count'),
      statSimpleRate: document.getElementById('stat-simple-rate'),
      statSimpleTime: document.getElementById('stat-simple-time'),
      statSimpleCount: document.getElementById('stat-simple-count'),
      logTbody: document.getElementById('telemetry-tbody'),
      exportCsvBtn: document.getElementById('btn-export-csv'),
      clearLogBtn: document.getElementById('btn-clear-log'),
    };

    this._buildLevelButtons();
    this._bindEvents();
    this.syncAll();
    this.renderTelemetry();
  }

  _buildLevelButtons() {
    this.els.levelBtns.innerHTML = '';
    LEVELS.forEach((lvl, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.levelIdx = String(idx);
      btn.innerHTML = `<span class="kbd-mini">${lvl.key}</span>${lvl.name.split(' ')[0]}`;
      btn.title = `${lvl.name} — ${lvl.subtitle}`;
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.world.loadLevel(idx, this.world.phase === ROUND_PHASE.BRIEFING);
        this.syncAll();
      });
      this.els.levelBtns.appendChild(btn);
    });
  }

  _bindEvents() {
    this.els.modeBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.world.toggleMode();
      this.syncAll();
    });

    this.els.heatmapBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.world.toggleHeatmap();
      this.syncAll();
    });

    this.els.audioBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.toggleMute();
      this.syncAll();
    });

    this.els.restartBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.world.resetRound(ROUND_PHASE.PLAYING);
      this.syncAll();
    });

    this.els.verifiedBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.inspectorOpen = !this.inspectorOpen;
      this.els.inspectorPopover.classList.toggle('open', this.inspectorOpen);
      this._renderInspector();
    });

    document.addEventListener('click', (e) => {
      if (
        this.inspectorOpen &&
        !this.els.inspectorPopover.contains(e.target) &&
        e.target !== this.els.verifiedBtn
      ) {
        this.inspectorOpen = false;
        this.els.inspectorPopover.classList.remove('open');
      }
    });

    this.els.startBtn.addEventListener('click', () => {
      this.telemetry.setTesterId(this.els.briefingTester.value);
      this.els.drawerTester.value = this.telemetry.testerId;
      this.audio.unlock();
      this.world.startPlaying();
      this.syncAll();
    });

    this.els.briefingTester.value = this.telemetry.testerId;
    this.els.drawerTester.value = this.telemetry.testerId;

    this.els.briefingTester.addEventListener('input', (e) => {
      this.telemetry.setTesterId(e.target.value);
      this.els.drawerTester.value = this.telemetry.testerId;
    });

    this.els.drawerTester.addEventListener('input', (e) => {
      this.telemetry.setTesterId(e.target.value);
      this.els.briefingTester.value = this.telemetry.testerId;
    });

    this.els.playAgainBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.world.resetRound(ROUND_PHASE.PLAYING);
      this.syncAll();
    });

    this.els.switchCompareBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.world.toggleMode();
      this.world.resetRound(ROUND_PHASE.PLAYING);
      this.syncAll();
    });

    this.els.telemetryBtn.addEventListener('click', () => this.toggleDrawer());
    this.els.drawerClose.addEventListener('click', () => this.toggleDrawer(false));

    this.els.exportCsvBtn.addEventListener('click', () => {
      this.telemetry.exportCSV();
    });

    this.els.clearLogBtn.addEventListener('click', () => {
      if (this.telemetry.records.length === 0) return;
      this.telemetry.clear();
    });

    this.telemetry.onChange = () => this.renderTelemetry();
  }

  toggleDrawer(forceState) {
    this.drawerOpen = typeof forceState === 'boolean' ? forceState : !this.drawerOpen;
    this.els.drawer.classList.toggle('open', this.drawerOpen);
    this.els.telemetryBtn.classList.toggle('active', this.drawerOpen);
    if (this.drawerOpen) this.renderTelemetry();
  }

  syncAll() {
    const w = this.world;

    // Level selector active state
    this.els.levelBtns.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.levelIdx) === w.levelIndex);
    });

    // Mode button
    const isSmart = w.mode === 'SMART';
    this.els.modeBtn.classList.toggle('smart', isSmart);
    this.els.modeBtn.classList.toggle('simple', !isSmart);
    this.els.modeLabel.textContent = isSmart ? 'SMART AI' : 'SIMPLE AI';

    // Heatmap & Audio buttons
    this.els.heatmapBtn.classList.toggle('active', w.showHeatmap);
    this.els.audioBtn.classList.toggle('active', !this.audio.muted);
    this.els.audioBtn.querySelector('.icon-label').textContent = this.audio.muted ? 'MUTED' : 'SFX';

    // Level verified badge
    const v = w.validation;
    this.els.verifiedBtn.classList.toggle('verified', v.verified);
    this.els.verifiedBtn.classList.toggle('warn', !v.verified);
    this.els.verifiedBtn.querySelector('.badge-text').textContent = v.verified
      ? 'Level Verified'
      : 'Check Layout';
    this._renderInspector();

    // Overlays
    this.els.briefingOverlay.classList.toggle('hidden', w.phase !== ROUND_PHASE.BRIEFING);
    const isEnded = w.phase === ROUND_PHASE.CAUGHT || w.phase === ROUND_PHASE.ESCAPED;
    this.els.resultOverlay.classList.toggle('hidden', !isEnded);

    if (isEnded) {
      const escaped = w.phase === ROUND_PHASE.ESCAPED;
      this.els.resultOverlay.classList.toggle('escaped', escaped);
      this.els.resultOverlay.classList.toggle('caught', !escaped);
      this.els.resultTag.textContent = escaped ? 'OPERATION COMPLETE' : 'SIGNAL COMPROMISED';
      this.els.resultTitle.textContent = escaped ? 'EXTRACTED' : 'CAUGHT';
      this.els.resultSub.textContent = escaped
        ? `Evaded all 4 tactical units across ${w.level.name}.`
        : `Intercepted by ${w.caughtByGuard || 'patrol'} in ${w.level.name}.`;
      this.els.resultTime.textContent = `${w.elapsedTime.toFixed(2)}s`;
      this.els.resultDetect.textContent = w.firstDetection;
      this.els.resultMode.textContent = w.mode;
      this.els.switchCompareBtn.textContent =
        w.mode === 'SMART' ? 'Retry in SIMPLE Mode' : 'Retry in SMART Mode';
    }

    this.renderLogs(w.reasoningLog);
  }

  updateLive() {
    this.els.timer.textContent = `${this.world.elapsedTime.toFixed(1)}s`;
    if (this.world.player) {
      const s = this.world.player.stance;
      this.els.stanceBadge.textContent =
        s === 'sneak' ? 'SNEAK · QUIET' : s === 'sprint' ? 'SPRINT · LOUD' : 'WALK';
      this.els.stanceBadge.className = `stance-pill ${s}`;
    }
  }

  renderLogs(logs) {
    const items = logs.slice(0, 3);
    if (items.length === 0) {
      this.els.tickerList.innerHTML = `<div class="ticker-row dim">[0.0s] Awaiting sensor events...</div>`;
      return;
    }
    this.els.tickerList.innerHTML = items
      .map((entry, idx) => {
        const actorCls =
          entry.actor === 'NET'
            ? 'actor-net'
            : entry.actor === 'SYS'
            ? 'actor-sys'
            : entry.actor === 'SFX'
            ? 'actor-sfx'
            : 'actor-guard';
        return `<div class="ticker-row ${idx === 0 ? 'latest' : ''}">
          <span class="t-time">[${entry.time.toFixed(1)}s]</span>
          <span class="t-actor ${actorCls}">${entry.actor}</span>
          <span class="t-msg">${escapeHtml(entry.message)}</span>
        </div>`;
      })
      .join('');
  }

  _renderInspector() {
    const v = this.world.validation;
    const lvl = this.world.level;
    this.els.inspectorBody.innerHTML = `
      <div class="insp-title">${escapeHtml(lvl.name)} — BFS Fairness Audit</div>
      <div class="insp-grid">
        <div><span>Status</span><strong class="${v.verified ? 'ok' : 'bad'}">${v.verified ? 'PASS' : 'WARN'}</strong></div>
        <div><span>Walkable Reachable</span><strong>${v.reachableCount} / ${v.walkableCount}</strong></div>
        <div><span>Spawn → Exit</span><strong>${v.extractionSteps} tiles</strong></div>
        <div><span>Dead-Ends (Deep)</span><strong>${v.deadEnds} (${v.deepDeadEnds})</strong></div>
        <div><span>Guard Waypoints</span><strong>${v.invalidWaypoints === 0 ? 'All Valid' : `${v.invalidWaypoints} Bad`}</strong></div>
      </div>
      ${
        v.issues.length > 0
          ? `<div class="insp-issues">${v.issues.map((i) => `• ${escapeHtml(i)}`).join('<br>')}</div>`
          : `<div class="insp-note">Zero isolated pockets detected. All flanking corridors verified reachable from spawn.</div>`
      }
      <div class="insp-barrier">
        <strong>Anti-Cheat Barrier:</strong> Guard AI reads only frozen <code>PerceptionEvent</code>s &amp; <code>BeliefMap</code> — zero reference to player object.
      </div>
    `;
  }

  renderTelemetry() {
    const stats = this.telemetry.getStats();
    this.els.telemetryCount.textContent = String(stats.totalRounds);

    this.els.statSmartRate.textContent =
      stats.SMART.catchRate !== null ? `${stats.SMART.catchRate}%` : '—';
    this.els.statSmartTime.textContent =
      stats.SMART.avgTimeToCatch !== null ? `${stats.SMART.avgTimeToCatch}s` : '—';
    this.els.statSmartCount.textContent = `${stats.SMART.total} round${stats.SMART.total === 1 ? '' : 's'}`;

    this.els.statSimpleRate.textContent =
      stats.SIMPLE.catchRate !== null ? `${stats.SIMPLE.catchRate}%` : '—';
    this.els.statSimpleTime.textContent =
      stats.SIMPLE.avgTimeToCatch !== null ? `${stats.SIMPLE.avgTimeToCatch}s` : '—';
    this.els.statSimpleCount.textContent = `${stats.SIMPLE.total} round${stats.SIMPLE.total === 1 ? '' : 's'}`;

    if (this.telemetry.records.length === 0) {
      this.els.logTbody.innerHTML = `<tr><td colspan="6" class="empty-row">No rounds logged yet. Play a round to start collecting Smart vs. Simple data!</td></tr>`;
      return;
    }

    this.els.logTbody.innerHTML = this.telemetry.records
      .slice(0, 60)
      .map(
        (r) => `
        <tr>
          <td>${escapeHtml(r.testerId)}</td>
          <td>${escapeHtml(r.level.split(' ')[0])}</td>
          <td><span class="pill ${r.mode === 'SMART' ? 'p-smart' : 'p-simple'}">${r.mode}</span></td>
          <td><span class="pill ${r.result === 'ESCAPED' ? 'p-win' : 'p-lose'}">${r.result}</span></td>
          <td class="mono">${r.timeSec.toFixed(1)}s</td>
          <td><span class="pill p-det">${r.firstDetection}</span></td>
        </tr>`
      )
      .join('');
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
