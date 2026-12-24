// Procedural Web Audio sound system: engine, wind, tires, rain, ambience, UI and reality transitions.
import { clamp, damp } from '../utilities/math';

export type AudioBus = 'master' | 'engine' | 'environment' | 'effects' | 'interface';

export interface AudioSettings {
  master: number;
  engine: number;
  environment: number;
  effects: number;
  interface: number;
  muted: boolean;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  master: 0.8, engine: 0.6, environment: 0.55, effects: 0.65, interface: 0.6, muted: false,
};

export interface AudioState {
  rpm: number;
  throttle: number;
  speed: number;
  maxSpeed: number;
  slip: number;
  grounded: boolean;
  surface: string;
  region: string;
  weather: string;
  rainIntensity: number;
  wind: number;
  reality: string;
  electric: boolean;
  inGarage: boolean;
  paused: boolean;
}

export class AudioSystem {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses: Record<AudioBus, GainNode> | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private ambGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  settings: AudioSettings = { ...DEFAULT_AUDIO_SETTINGS };
  started = false;
  failed = false;
  private smooth = { rpm: 0.2, speed: 0, slip: 0 };

  /** Must be called from a user gesture (click/tap/keydown). Safe to call multiple times. */
  init(): boolean {
    if (this.started || this.failed) return this.started;
    try {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) {
        this.failed = true;
        return false;
      }
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      const mkBus = () => {
        const g = ctx.createGain();
        g.connect(this.master);
        return g;
      };
      this.buses = {
        master: this.master,
        engine: mkBus(),
        environment: mkBus(),
        effects: mkBus(),
        interface: mkBus(),
      };
      this.applyVolumes();

      // Noise buffer shared by wind, rain and ambience.
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;

      // Engine (oscillators + lowpass).
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 500;
      this.engineFilter.Q.value = 2.5;
      this.engineGain.connect(this.engineFilter);
      this.engineFilter.connect(this.buses.engine);
      this.engineOsc = ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 60;
      this.engineOsc.connect(this.engineGain);
      this.engineOsc.start();
      this.engineSub = ctx.createOscillator();
      this.engineSub.type = 'square';
      this.engineSub.frequency.value = 30;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.35;
      this.engineSub.connect(subGain);
      subGain.connect(this.engineGain);
      this.engineSub.start();

      // Wind noise.
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 420;
      this.windFilter.Q.value = 0.7;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      this.addNoiseLoop(this.windFilter, this.windGain, this.buses.environment);

      // Tire screech noise.
      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1900;
      screechFilter.Q.value = 5;
      this.screechGain = ctx.createGain();
      this.screechGain.gain.value = 0;
      this.addNoiseLoop(screechFilter, this.screechGain, this.buses.effects);

      // Rain noise.
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'lowpass';
      rainFilter.frequency.value = 2600;
      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0;
      this.addNoiseLoop(rainFilter, this.rainGain, this.buses.environment);

      // Low ambience drone.
      const ambFilter = ctx.createBiquadFilter();
      ambFilter.type = 'lowpass';
      ambFilter.frequency.value = 180;
      this.ambGain = ctx.createGain();
      this.ambGain.gain.value = 0.25;
      this.addNoiseLoop(ambFilter, this.ambGain, this.buses.environment);

      this.started = true;
      void ctx.resume().catch(() => undefined);
      return true;
    } catch {
      this.failed = true;
      return false;
    }
  }

  private addNoiseLoop(filter: BiquadFilterNode, gain: GainNode, dest: AudioNode): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start();
  }

  setSettings(settings: AudioSettings): void {
    this.settings = { ...settings };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.buses) return;
    const s = this.settings;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.05);
    this.buses.engine.gain.setTargetAtTime(s.engine, t, 0.05);
    this.buses.environment.gain.setTargetAtTime(s.environment, t, 0.05);
    this.buses.effects.gain.setTargetAtTime(s.effects, t, 0.05);
    this.buses.interface.gain.setTargetAtTime(s.interface, t, 0.05);
  }

  update(dt: number, state: AudioState): void {
    if (!this.started || !this.ctx || !this.engineOsc || !this.engineSub || !this.engineFilter || !this.engineGain) return;
    if (this.ctx.state === 'suspended') return;
    const t = this.ctx.currentTime;
    const s = this.smooth;
    s.rpm = damp(s.rpm, state.rpm, 6, dt);
    s.speed = damp(s.speed, clamp(Math.abs(state.speed) / Math.max(1, state.maxSpeed), 0, 1), 4, dt);
    s.slip = damp(s.slip, state.slip, 8, dt);

    const speedKmh = Math.abs(state.speed) * 3.6;
    const baseFreq = state.electric ? 120 + s.speed * 520 + s.rpm * 260 : 46 + s.rpm * 150 + s.speed * 70;
    this.engineOsc.type = state.electric ? 'triangle' : 'sawtooth';
    this.engineOsc.frequency.setTargetAtTime(baseFreq, t, 0.04);
    this.engineSub.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(state.electric ? 1600 + s.speed * 2400 : 380 + s.rpm * 1700 + s.speed * 600, t, 0.06);
    const engVol = state.paused || state.inGarage ? 0.05 : 0.18 + s.rpm * 0.2 + Math.abs(state.throttle) * 0.12;
    this.engineGain.gain.setTargetAtTime(engVol, t, 0.06);

    if (this.windGain && this.windFilter) {
      const windVol = clamp(s.speed * 0.5 + state.wind * 0.12, 0, 0.6) * (state.paused ? 0.2 : 1);
      this.windGain.gain.setTargetAtTime(windVol, t, 0.15);
      this.windFilter.frequency.setTargetAtTime(320 + speedKmh * 3.2, t, 0.1);
    }
    if (this.screechGain) {
      const sc = state.grounded ? s.slip * 0.35 : 0;
      this.screechGain.gain.setTargetAtTime(sc, t, 0.05);
    }
    if (this.rainGain) {
      const rain = state.weather === 'rain' ? state.rainIntensity * 0.5 : 0.0;
      this.rainGain.gain.setTargetAtTime(rain, t, 0.3);
    }
    if (this.ambGain) {
      const region = state.region;
      const amb = region === 'city' ? 0.22 : region === 'desert' ? 0.16 : region === 'mountain' ? 0.2 : region === 'sky' ? 0.26 : 0.2;
      this.ambGain.gain.setTargetAtTime(state.inGarage ? 0.1 : amb, t, 0.4);
    }
  }

  playUi(kind: 'click' | 'confirm' | 'back' | 'error' | 'coin'): void {
    if (!this.started || !this.ctx || !this.buses) return;
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = kind === 'error' ? 'square' : 'sine';
      const f0 = kind === 'confirm' ? 620 : kind === 'coin' ? 880 : kind === 'back' ? 300 : kind === 'error' ? 180 : 520;
      const f1 = kind === 'confirm' ? 930 : kind === 'coin' ? 1320 : kind === 'back' ? 220 : kind === 'error' ? 120 : 660;
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f1, t + 0.08);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(g);
      g.connect(this.buses.interface);
      osc.start(t);
      osc.stop(t + 0.2);
    } catch {
      /* audio is optional */
    }
  }

  playRealityTransition(target: string): void {
    if (!this.started || !this.ctx || !this.buses || !this.noiseBuffer) return;
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      osc.type = 'sawtooth';
      const start = target === 'void' ? 420 : target === 'cyber' ? 180 : 280;
      const end = target === 'void' ? 70 : target === 'cyber' ? 720 : 140;
      osc.frequency.setValueAtTime(start, t);
      osc.frequency.exponentialRampToValueAtTime(end, t + 0.7);
      lp.frequency.setValueAtTime(2200, t);
      lp.frequency.exponentialRampToValueAtTime(320, t + 0.7);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.buses.effects);
      osc.start(t);
      osc.stop(t + 0.9);

      // Noise whoosh.
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const nf = this.ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.setValueAtTime(300, t);
      nf.frequency.exponentialRampToValueAtTime(3600, t + 0.5);
      nf.Q.value = 1.2;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.exponentialRampToValueAtTime(0.14, t + 0.1);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
      src.connect(nf);
      nf.connect(ng);
      ng.connect(this.buses.effects);
      src.start(t);
      src.stop(t + 0.8);
    } catch {
      /* ignore */
    }
  }

  playCrash(intensity: number): void {
    if (!this.started || !this.ctx || !this.buses || !this.noiseBuffer) return;
    try {
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(900 + intensity * 1200, t);
      lp.frequency.exponentialRampToValueAtTime(140, t + 0.25);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(clamp(0.12 + intensity * 0.25, 0.05, 0.4), t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      src.connect(lp);
      lp.connect(g);
      g.connect(this.buses.effects);
      src.start(t);
      src.stop(t + 0.35);
    } catch {
      /* ignore */
    }
  }

  dispose(): void {
    try {
      this.ctx?.close();
    } catch {
      /* ignore */
    }
    this.started = false;
  }
}
