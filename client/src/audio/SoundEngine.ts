// Procedural Web Audio Synthesizer — crackling campfire ambience & cozy-spooky SFX
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private campfireRunning = false;
  private campfireGain: GainNode | null = null;
  private crackleTimer: ReturnType<typeof setInterval> | null = null;

  public unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.campfireRunning) {
      this.startCampfireAmbience();
    }
  }

  public isMuted() {
    return this.muted;
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (this.campfireGain && this.ctx) {
      this.campfireGain.gain.setTargetAtTime(m ? 0 : 0.09, this.ctx.currentTime, 0.1);
    }
  }

  private startCampfireAmbience() {
    if (!this.ctx || this.campfireRunning) return;
    this.campfireRunning = true;

    // Warm low-pass filtered noise bed for steady hearth fire rumble
    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.2;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;

    const gain = this.ctx.createGain();
    gain.gain.value = this.muted ? 0 : 0.09;
    this.campfireGain = gain;

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start();

    // Gentle randomized wood crackle pops
    this.crackleTimer = setInterval(() => {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      if (Math.random() > 0.42) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1400 + Math.random() * 2400, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.035);
      g.gain.setValueAtTime(0.035, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.045);
    }, 320);
  }

  public playClick() {
    this.playTone(540, 320, 0.055, 'triangle', 0.12);
  }

  public playCardFlip() {
    this.playTone(260, 620, 0.12, 'sine', 0.1);
  }

  public playPoint() {
    this.playTone(420, 680, 0.08, 'triangle', 0.12);
  }

  public playWolfHowl() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 520;
    filter.Q.value = 4;

    osc.frequency.setValueAtTime(240, now);
    osc.frequency.linearRampToValueAtTime(490, now + 0.45);
    osc.frequency.linearRampToValueAtTime(440, now + 1.0);
    osc.frequency.exponentialRampToValueAtTime(210, now + 1.6);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.65);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 1.7);
  }

  public playDawnChime() {
    this.playTone(440, 440, 0.22, 'sine', 0.12, 0);
    this.playTone(554.37, 554.37, 0.22, 'sine', 0.12, 0.12);
    this.playTone(659.25, 659.25, 0.45, 'sine', 0.14, 0.24);
  }

  public playGunshot() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const len = this.ctx.sampleRate * 0.25;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * 0.045));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    src.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
  }

  public playPotionSplash() {
    this.playTone(680, 290, 0.14, 'sine', 0.15);
    this.playTone(920, 1280, 0.18, 'triangle', 0.09, 0.08);
  }

  public playGavel() {
    this.playTone(170, 75, 0.11, 'square', 0.16, 0);
    this.playTone(165, 70, 0.13, 'square', 0.16, 0.18);
  }

  public playBell() {
    this.playTone(880, 860, 0.7, 'sine', 0.18, 0);
    this.playTone(1320, 1300, 0.5, 'sine', 0.09, 0.02);
  }

  public playFireBurst() {
    this.playTone(140, 62, 0.42, 'sawtooth', 0.2);
  }

  public playBearGrowl() {
    this.playTone(115, 78, 0.55, 'sawtooth', 0.22);
  }

  public playSleepChime() {
    // Cozy quiet night hush when eyelids close
    this.playTone(329.63, 293.66, 0.42, 'sine', 0.09, 0);
    this.playTone(246.94, 196.0, 0.65, 'sine', 0.08, 0.24);
  }

  public playVerdictVote(guilty: boolean) {
    if (guilty) {
      this.playTone(190, 95, 0.11, 'square', 0.14, 0);
    } else {
      this.playTone(520, 740, 0.13, 'triangle', 0.11, 0);
    }
  }

  public playCrownChime() {
    this.playTone(523.25, 523.25, 0.18, 'triangle', 0.13, 0);
    this.playTone(659.25, 659.25, 0.18, 'triangle', 0.13, 0.11);
    this.playTone(783.99, 783.99, 0.42, 'triangle', 0.15, 0.22);
  }

  public playNightSlash() {
    if (this.muted || !this.ctx) return;
    // Dramatic crimson claw slash + low impact at Dawn
    this.playTone(760, 120, 0.22, 'sawtooth', 0.18, 0);
    this.playTone(540, 88, 0.26, 'sawtooth', 0.16, 0.11);
    this.playTone(110, 42, 0.5, 'triangle', 0.24, 0.16);
  }

  public playExecutionSequence() {
    if (this.muted || !this.ctx) return;
    // Suspenseful low wooden drumbeats -> tense rope creak -> dramatic gallows drop thud!
    const beatTimes = [0, 0.28, 0.56, 0.82, 1.05, 1.24, 1.4];
    for (const d of beatTimes) {
      this.playTone(135, 62, 0.09, 'triangle', 0.15, d);
    }
    // Rope tension creak
    this.playTone(220, 310, 0.35, 'sawtooth', 0.08, 1.55);
    this.playTone(290, 180, 0.25, 'sawtooth', 0.08, 1.88);
    // Heavy dramatic drop thud + eerie bell toll
    this.playTone(115, 38, 0.42, 'square', 0.24, 2.15);
    this.playTone(196, 185, 1.2, 'sine', 0.14, 2.25);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    delay = 0
  ) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + dur);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  public dispose() {
    if (this.crackleTimer) clearInterval(this.crackleTimer);
    this.ctx?.close().catch(() => {});
  }
}
