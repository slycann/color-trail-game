// Sound effects synthesized in the browser with Web Audio, so there are no audio files to load.

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = false;

  /** Browsers only allow audio after a tap/click/key press. */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq = 800): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master);
    src.start();
  }

  /** Chime that climbs the scale as the combo grows. */
  match(combo: number): void {
    const step = PENTA[Math.min(PENTA.length - 1, Math.floor(combo / 3) % PENTA.length)];
    const f = 523.25 * Math.pow(2, step / 12);
    this.tone(f, 0.18, 'triangle', 0.35);
    this.tone(f * 2, 0.12, 'sine', 0.12, 0.02);
  }

  miss(): void {
    this.tone(160, 0.35, 'sawtooth', 0.25, 0, 60);
    this.noise(0.25, 0.4, 600);
  }

  shielded(): void {
    this.tone(880, 0.12, 'square', 0.12, 0, 440);
    this.tone(660, 0.2, 'triangle', 0.2, 0.05);
  }

  gate(): void {
    this.tone(300, 0.3, 'sine', 0.25, 0, 900);
    this.noise(0.2, 0.12, 2400);
  }

  pickup(): void {
    [0, 4, 7, 12].forEach((s, i) => this.tone(659.25 * Math.pow(2, s / 12), 0.14, 'triangle', 0.25, i * 0.05));
  }

  jump(): void {
    this.tone(320, 0.22, 'sine', 0.22, 0, 760);
    this.noise(0.12, 0.08, 3000);
  }

  land(): void {
    this.tone(140, 0.12, 'sine', 0.25, 0, 80);
    this.noise(0.08, 0.15, 500);
  }

  /** Big coin-shower arpeggio for a Jackpot hit. */
  jackpot(): void {
    [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => this.tone(659.25 * Math.pow(2, s / 12), 0.2, 'square', 0.12, i * 0.045));
    [0, 7, 12].forEach((s, i) => this.tone(1318.5 * Math.pow(2, s / 12), 0.25, 'triangle', 0.12, 0.3 + i * 0.06));
  }

  turbo(): void {
    this.tone(110, 0.45, 'sawtooth', 0.14, 0, 440);
    this.noise(0.35, 0.1, 1400);
  }

  magnet(): void {
    this.tone(520, 0.12, 'sine', 0.18, 0, 260);
    this.tone(520, 0.12, 'sine', 0.18, 0.12, 260);
  }

  move(): void {
    this.tone(1200, 0.035, 'sine', 0.05);
  }

  countdown(go: boolean): void {
    this.tone(go ? 880 : 440, go ? 0.35 : 0.15, 'square', 0.15);
  }

  level(): void {
    [0, 4, 7, 12, 16].forEach((s, i) => this.tone(523.25 * Math.pow(2, s / 12), 0.16, 'triangle', 0.22, i * 0.07));
  }

  gameOver(): void {
    [12, 7, 4, 0].forEach((s, i) => this.tone(392 * Math.pow(2, s / 12), 0.28, 'triangle', 0.25, i * 0.14));
  }
}

export const sfx = new Sfx();
