/**
 * ShadowGrid — Procedural Web Audio Synthesizer
 * Zero external audio files. Unlocked on first user gesture.
 */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.unlocked = false;
    this.tensionTimer = 0;
    this.noiseBuffer = null;
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.42;
      this.master.connect(this.ctx.destination);

      // Build reusable short noise buffer
      const length = this.ctx.sampleRate * 0.5;
      this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      this.unlocked = true;
    } catch {
      // Fail gracefully if audio unavailable
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  playFootstep(stance = 'walk', isQuietTile = false) {
    if (!this.unlocked || this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const baseFreq = isQuietTile ? 300 : stance === 'sprint' ? 680 : stance === 'sneak' ? 280 : 460;
    filter.frequency.setValueAtTime(baseFreq + (Math.random() - 0.5) * 90, now);
    filter.Q.value = isQuietTile ? 1.8 : 2.2;

    const gain = this.ctx.createGain();
    let vol = stance === 'sprint' ? 0.17 : stance === 'sneak' ? 0.045 : 0.095;
    if (isQuietTile) vol *= 0.55;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(now, Math.random() * 0.25, 0.095);
  }

  playPebbleBounce(intensity = 1.0) {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    const freqs = [2450, 3220];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f * (0.94 + Math.random() * 0.12), now + idx * 0.018);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 0.11 + idx * 0.018);

      const gain = this.ctx.createGain();
      const v = (idx === 0 ? 0.22 : 0.12) * intensity;
      gain.gain.setValueAtTime(0.001, now + idx * 0.018);
      gain.gain.linearRampToValueAtTime(v, now + idx * 0.018 + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.13 + idx * 0.018);

      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now + idx * 0.018);
      osc.stop(now + 0.15 + idx * 0.018);
    });
  }

  playRadioChirp() {
    if (!this.unlocked || this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Brief squelch burst
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850;
    bp.Q.value = 3.2;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.11, now + 0.015);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    nSrc.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.master);
    nSrc.start(now, 0.05, 0.1);

    // Two-tone tactical chirp
    const tones = [1180, 1540];
    tones.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      const t0 = now + 0.03 + i * 0.055;
      osc.frequency.setValueAtTime(f, t0);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.065, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.048);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + 0.055);
    });
  }

  playSuspiciousSting() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(610, now + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playAlertSting() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freqs = [290, 580, 870];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.12, now + 0.06);
      osc.frequency.exponentialRampToValueAtTime(f * 0.92, now + 0.34);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, now);
      lp.frequency.exponentialRampToValueAtTime(600, now + 0.35);

      const g = this.ctx.createGain();
      const v = idx === 0 ? 0.13 : 0.08;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(v, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.36);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.38);
    });
  }

  playTensionPulse() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(66, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.2, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  updateTension(dt, chaseActive) {
    if (!chaseActive || !this.unlocked || this.muted) {
      this.tensionTimer = 0.2;
      return;
    }
    this.tensionTimer -= dt;
    if (this.tensionTimer <= 0) {
      this.playTensionPulse();
      this.tensionTimer = 0.62;
    }
  }

  playOutcome(escaped) {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = escaped ? [523.25, 659.25, 783.99, 1046.5] : [220, 185, 138.59];
    notes.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = escaped ? 'triangle' : 'sawtooth';
      const t0 = now + i * 0.095;
      osc.frequency.setValueAtTime(f, t0);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = escaped ? 2400 : 800;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(escaped ? 0.14 : 0.11, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + (escaped ? 0.38 : 0.42));
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + 0.45);
    });
  }
}
