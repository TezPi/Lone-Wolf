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
    this.playTone(840, 110, 0.22, 'sawtooth', 0.19, 0);
    this.playTone(620, 88, 0.26, 'sawtooth', 0.17, 0.1);
    this.playTone(115, 40, 0.55, 'triangle', 0.25, 0.15);
  }

  public playPoisonDeath() {
    if (this.muted || !this.ctx) return;
    // Bubbling toxic hiss + sickly descending warble
    const bubs = [0, 0.08, 0.17, 0.28, 0.4];
    for (let i = 0; i < bubs.length; i++) {
      this.playTone(320 + i * 75, 580 + i * 90, 0.07, 'sine', 0.11, bubs[i]);
    }
    this.playTone(260, 82, 0.55, 'sawtooth', 0.13, 0.25);
  }

  public playHeartBreak() {
    if (this.muted || !this.ctx) return;
    // Bittersweet crystalline shatter + sad descending minor triad
    this.playTone(880, 740, 0.28, 'sine', 0.12, 0);
    this.playTone(659.25, 523.25, 0.35, 'triangle', 0.12, 0.16);
    this.playTone(440, 311.13, 0.65, 'sine', 0.14, 0.34);
  }

  public playSoulAscend() {
    if (this.muted || !this.ctx) return;
    // Ethereal rising harmonic shimmer as spirit ascends
    this.playTone(523.25, 659.25, 0.55, 'sine', 0.08, 0);
    this.playTone(659.25, 880, 0.65, 'sine', 0.08, 0.2);
    this.playTone(880, 1174.66, 0.9, 'sine', 0.07, 0.42);
  }

  public playThunderCrack() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const len = this.ctx.sampleRate * 0.7;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * 0.18));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.65);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
  }

  public playCardDealCeremony(faction: 'villager' | 'werewolf' | 'neutral') {
    if (this.muted || !this.ctx) return;
    // Crisp card swoosh deal (0s) -> suspense tremble (0.65s) -> dramatic 3D flip chord (1.05s)!
    this.playTone(180, 520, 0.16, 'triangle', 0.12, 0.05);
    this.playTone(260, 420, 0.14, 'sine', 0.09, 0.72);
    if (faction === 'werewolf') {
      // Menacing crimson minor power chord
      this.playTone(220, 220, 0.6, 'sawtooth', 0.11, 1.05);
      this.playTone(261.63, 261.63, 0.6, 'triangle', 0.12, 1.08);
      this.playTone(329.63, 311.13, 0.75, 'sine', 0.13, 1.12);
    } else if (faction === 'neutral') {
      // Mysterious arcane crystalline shimmer
      this.playTone(440, 440, 0.45, 'sine', 0.11, 1.05);
      this.playTone(622.25, 622.25, 0.55, 'triangle', 0.11, 1.13);
      this.playTone(880, 932.33, 0.75, 'sine', 0.1, 1.22);
    } else {
      // Warm heroic emerald villager chime
      this.playTone(392.0, 392.0, 0.35, 'triangle', 0.12, 1.05);
      this.playTone(493.88, 493.88, 0.4, 'triangle', 0.12, 1.13);
      this.playTone(587.33, 783.99, 0.65, 'sine', 0.14, 1.21);
    }
  }

  public playSkillCast(faction: 'villager' | 'werewolf' | 'neutral') {
    if (this.muted || !this.ctx) return;
    if (faction === 'werewolf') {
      this.playTone(260, 120, 0.24, 'sawtooth', 0.14, 0);
      this.playTone(180, 95, 0.28, 'triangle', 0.14, 0.08);
    } else if (faction === 'neutral') {
      this.playTone(480, 740, 0.18, 'sine', 0.12, 0);
      this.playTone(680, 960, 0.22, 'triangle', 0.1, 0.09);
    } else {
      this.playTone(420, 660, 0.18, 'triangle', 0.13, 0);
      this.playTone(660, 880, 0.25, 'sine', 0.12, 0.09);
    }
  }

  public playExecutionSequence() {
    if (this.muted || !this.ctx) return;
    // Stage 1 (0.0..0.95s): Heavy wooden gallows rising from ground thuds
    this.playTone(95, 48, 0.28, 'triangle', 0.2, 0.05);
    this.playTone(115, 55, 0.32, 'square', 0.15, 0.85);

    // Stage 2 (1.05..2.32s): Accelerating timpani drumroll + tense rope creak
    const beatTimes = [1.08, 1.38, 1.64, 1.86, 2.04, 2.18, 2.3];
    for (let i = 0; i < beatTimes.length; i++) {
      this.playTone(135 + i * 8, 62, 0.085, 'triangle', 0.14 + i * 0.012, beatTimes[i]);
    }
    this.playTone(230, 340, 0.32, 'sawtooth', 0.065, 1.9);

    // Stage 3 (2.48s = hangProgress 0.40): Metallic latch click -> TRAPDOOR SLAM -> taut rope snap!
    this.playTone(1450, 920, 0.045, 'square', 0.14, 2.46); // iron latch release
    this.playTone(125, 36, 0.48, 'square', 0.26, 2.52); // heavy trapdoor slam!
    this.playTone(320, 140, 0.16, 'sawtooth', 0.16, 2.66); // taut rope catch
    this.playTone(196, 178, 1.35, 'sine', 0.14, 2.72); // solemn village bell toll

    // Stage 4 (3.35s = hangProgress 0.54): Ethereal rising soul chime + Fate Card flip cue!
    this.playTone(523.25, 659.25, 0.5, 'sine', 0.08, 3.35);
    this.playTone(659.25, 880, 0.65, 'sine', 0.08, 3.55);
    this.playTone(300, 660, 0.14, 'triangle', 0.11, 3.72); // Fate Card reveal flip!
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
