// Driving HUD: speedometer, gear, minimap, region/reality chips, quick buttons and mobile touch controls.
import type { InputManager } from '../controls/input';
import type { RealityId } from '../world/worldSettings';
import { clamp } from '../utilities/math';
import { $$, $ } from './dom';

export type HudAction =
  | 'camera' | 'reset' | 'world' | 'photo' | 'pause' | 'rec' | 'garage' | 'map' | 'replay' | 'forge'
  | 'reality:origin' | 'reality:cyber' | 'reality:void';

export interface MinimapData {
  roads: { x: number; z: number }[];
  marks: { x: number; z: number; found: boolean }[];
  buildings: { x: number; z: number }[];
}

export interface HudInfo {
  speedKmh: number;
  gear: string;
  rpm: number;
  vehicleName: string;
  regionName: string;
  regionColor: string;
  reality: RealityId;
  coins: number;
  cameraLabel: string;
  fps: number;
  showFps: boolean;
  surface: string;
  x: number;
  z: number;
  yaw: number;
  recActive: boolean;
  recElapsed: number;
  prompt: string | null;
  minimap: MinimapData | null;
  worldHalf: number;
}

const SPEED_ARC_LEN = 2 * Math.PI * 54 * 0.75;

export class Hud {
  readonly root: HTMLElement;
  input: InputManager;
  private onAction: (a: HudAction) => void;
  private minimap: HTMLCanvasElement | null = null;
  private minimapCtx: CanvasRenderingContext2D | null = null;
  private speedArc: SVGCircleElement | null = null;
  private speedNum: HTMLElement | null = null;
  private gearEl: HTMLElement | null = null;
  private vehicleEl: HTMLElement | null = null;
  private regionEl: HTMLElement | null = null;
  private surfaceEl: HTMLElement | null = null;
  private realityEl: HTMLElement | null = null;
  private coinsEl: HTMLElement | null = null;
  private fpsEl: HTMLElement | null = null;
  private camEl: HTMLElement | null = null;
  private promptEl: HTMLElement | null = null;
  private recBtn: HTMLElement | null = null;
  private recTimeEl: HTMLElement | null = null;
  private steerWheel: HTMLElement | null = null;
  private steerButtons: HTMLElement | null = null;
  private realityBtns: HTMLElement[] = [];
  private lastPrompt: string | null = null;
  private steerPointer: number | null = null;
  private steerStartX = 0;
  private minimapFrame = 0;

  constructor(root: HTMLElement, input: InputManager, onAction: (a: HudAction) => void) {
    this.root = root;
    this.input = input;
    this.onAction = onAction;
    this.build();
    this.bind();
  }

  private build(): void {
    this.root.innerHTML = `
      <div class="hud-tl">
        <div class="chip region"><span class="chip-dot" id="hud-region-dot"></span><div class="chip-text"><b id="hud-region">Neon City</b><small id="hud-surface">Road</small></div></div>
        <div class="chip reality" id="hud-reality" data-reality="origin"><i></i><b>ORIGIN</b></div>
      </div>
      <div class="hud-tr">
        <div class="chip coins" title="GlitchCoins"><span class="coin-mark">◈</span><b id="hud-coins">0</b></div>
        <div class="chip fps hidden" id="hud-fps">-- FPS</div>
        <div class="hud-btns">
          <button class="hud-btn" data-hud="map" title="World Map (M)">MAP</button>
          <button class="hud-btn" data-hud="camera" title="Camera (C)">CAM</button>
          <button class="hud-btn" data-hud="reset" title="Reset vehicle (R)">⟲</button>
          <button class="hud-btn" data-hud="world" title="World Controller (F)">WORLD</button>
          <button class="hud-btn" data-hud="photo" title="Photo Mode (P)">PHOTO</button>
          <button class="hud-btn rec-btn" data-hud="rec" title="Record journey for Replay Theatre">● REC</button>
          <button class="hud-btn" data-hud="pause" title="Pause (Esc)">❚❚</button>
        </div>
      </div>
      <div class="hud-minimap-wrap"><canvas id="minimap" width="320" height="320"></canvas><span class="minimap-n">N</span></div>
      <div class="hud-speedo">
        <svg viewBox="0 0 140 140" class="speedo-svg" aria-hidden="true">
          <circle cx="70" cy="70" r="54" class="speedo-track" transform="rotate(135 70 70)" stroke-dasharray="${SPEED_ARC_LEN} 999"></circle>
          <circle cx="70" cy="70" r="54" class="speedo-fill" transform="rotate(135 70 70)" stroke-dasharray="${SPEED_ARC_LEN} 999" stroke-dashoffset="${SPEED_ARC_LEN}"></circle>
        </svg>
        <div class="speedo-core">
          <div class="speedo-num" id="hud-speed">0</div>
          <div class="speedo-unit">KM/H</div>
          <div class="speedo-sub"><span class="gear" id="hud-gear">N</span><span class="veh" id="hud-vehicle">STRYDE</span></div>
        </div>
      </div>
      <div class="hud-reality-btns">
        <button class="reality-btn" data-reality-btn="origin"><i></i>ORIGIN</button>
        <button class="reality-btn" data-reality-btn="cyber"><i></i>CYBER</button>
        <button class="reality-btn" data-reality-btn="void"><i></i>VOID</button>
      </div>
      <div class="hud-prompt hidden" id="hud-prompt"></div>
      <div class="hud-touch">
        <div class="steer" id="steer-wheel"><div class="steer-ring"></div><div class="steer-hub">⇆</div></div>
        <div class="steer-buttons hidden" id="steer-buttons">
          <button data-steer="left" aria-label="Steer left">◀</button>
          <button data-steer="right" aria-label="Steer right">▶</button>
        </div>
        <div class="pedals">
          <button class="pedal hand" data-pedal="hand">HB</button>
          <button class="pedal brake" data-pedal="brake">BRAKE</button>
          <button class="pedal gas" data-pedal="gas">GO</button>
        </div>
      </div>
      <div class="hud-rec-time hidden" id="hud-rec-time">● 0:00</div>
    `;
    this.minimap = $('#minimap', this.root) as HTMLCanvasElement | null;
    this.minimapCtx = this.minimap ? this.minimap.getContext('2d') : null;
    this.speedArc = this.root.querySelector('.speedo-fill') as SVGCircleElement | null;
    this.speedNum = $('#hud-speed', this.root);
    this.gearEl = $('#hud-gear', this.root);
    this.vehicleEl = $('#hud-vehicle', this.root);
    this.regionEl = $('#hud-region', this.root);
    this.surfaceEl = $('#hud-surface', this.root);
    this.realityEl = $('#hud-reality', this.root);
    this.coinsEl = $('#hud-coins', this.root);
    this.fpsEl = $('#hud-fps', this.root);
    this.promptEl = $('#hud-prompt', this.root);
    this.recBtn = $('[data-hud="rec"]', this.root);
    this.recTimeEl = $('#hud-rec-time', this.root);
    this.steerWheel = $('#steer-wheel', this.root);
    this.steerButtons = $('#steer-buttons', this.root);
    this.realityBtns = $$('[data-reality-btn]', this.root);
    this.camEl = null;
  }

  private bind(): void {
    // HUD action buttons.
    $$('[data-hud]', this.root).forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const act = btn.getAttribute('data-hud') as HudAction;
        this.onAction(act);
      });
    });
    // Reality buttons.
    for (const btn of this.realityBtns) {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const r = btn.getAttribute('data-reality-btn') as RealityId;
        this.onAction(`reality:${r}` as HudAction);
      });
    }
    // Prompt (garage button).
    this.promptEl?.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-hud="garage"]')) this.onAction('garage');
    });

    // --- Touch steering wheel ---
    const wheel = this.steerWheel;
    if (wheel) {
      wheel.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.steerPointer = e.pointerId;
        this.steerStartX = e.clientX;
        wheel.setPointerCapture?.(e.pointerId);
        wheel.classList.add('active');
      });
      wheel.addEventListener('pointermove', (e) => {
        if (this.steerPointer !== e.pointerId) return;
        const rect = wheel.getBoundingClientRect();
        const radius = rect.width * 0.42;
        const dx = e.clientX - this.steerStartX;
        const steer = clamp(-dx / radius, -1, 1);
        this.input.virtual.steerWheel = steer;
        const ring = wheel.querySelector('.steer-ring') as HTMLElement | null;
        if (ring) ring.style.transform = `rotate(${steer * -110}deg)`;
      });
      const endSteer = (e: PointerEvent) => {
        if (this.steerPointer !== e.pointerId) return;
        this.steerPointer = null;
        this.input.virtual.steerWheel = 0;
        wheel.classList.remove('active');
        const ring = wheel.querySelector('.steer-ring') as HTMLElement | null;
        if (ring) ring.style.transform = 'rotate(0deg)';
      };
      wheel.addEventListener('pointerup', endSteer);
      wheel.addEventListener('pointercancel', endSteer);
      wheel.addEventListener('lostpointercapture', endSteer);
    }

    // --- Touch steering buttons ---
    $$('[data-steer]', this.root).forEach((btn) => {
      const dir = btn.getAttribute('data-steer') === 'left' ? 1 : -1;
      const down = (e: PointerEvent) => {
        e.preventDefault();
        this.input.virtual.steerButtons = dir;
        btn.classList.add('pressed');
        btn.setPointerCapture?.(e.pointerId);
      };
      const up = () => {
        if (this.input.virtual.steerButtons === dir) this.input.virtual.steerButtons = 0;
        btn.classList.remove('pressed');
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
    });

    // --- Pedals ---
    $$('[data-pedal]', this.root).forEach((btn) => {
      const kind = btn.getAttribute('data-pedal');
      const set = (on: boolean) => {
        if (kind === 'gas') this.input.virtual.throttle = on ? 1 : 0;
        else if (kind === 'brake') this.input.virtual.brake = on ? 1 : 0;
        else if (kind === 'hand') this.input.virtual.handbrake = on;
        btn.classList.toggle('pressed', on);
      };
      const down = (e: PointerEvent) => {
        e.preventDefault();
        set(true);
        btn.setPointerCapture?.(e.pointerId);
      };
      const up = () => set(false);
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    });
  }

  setVisible(v: boolean): void {
    this.root.classList.toggle('hidden', !v);
    if (!v) {
      this.input.virtual.throttle = 0;
      this.input.virtual.brake = 0;
      this.input.virtual.steerWheel = 0;
      this.input.virtual.steerButtons = 0;
      this.input.virtual.handbrake = false;
    }
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  setTouch(touch: boolean, style: 'wheel' | 'buttons'): void {
    this.root.classList.toggle('touch', touch);
    this.steerWheel?.classList.toggle('hidden', !touch || style !== 'wheel');
    this.steerButtons?.classList.toggle('hidden', !touch || style !== 'buttons');
  }

  /** Apply control size and opacity preferences through CSS variables. */
  setControlStyle(size: number, opacity: number): void {
    this.root.style.setProperty('--ctrl-size', String(size));
    this.root.style.setProperty('--ctrl-opacity', String(opacity));
  }

  setPrompt(text: string | null): void {
    if (text === this.lastPrompt) return;
    this.lastPrompt = text;
    if (!this.promptEl) return;
    if (!text) {
      this.promptEl.classList.add('hidden');
      return;
    }
    this.promptEl.classList.remove('hidden');
    this.promptEl.innerHTML = `<span>${text}</span><button class="btn tiny primary" data-hud="garage">OPEN GARAGE</button>`;
    $('[data-hud="garage"]', this.promptEl)?.addEventListener('click', () => this.onAction('garage'));
  }

  update(info: HudInfo): void {
    const speedFrac = clamp(info.speedKmh / 380, 0, 1);
    if (this.speedNum) this.speedNum.textContent = String(Math.round(info.speedKmh));
    if (this.speedArc) this.speedArc.style.strokeDashoffset = String(SPEED_ARC_LEN * (1 - speedFrac));
    if (this.gearEl) this.gearEl.textContent = info.gear;
    if (this.vehicleEl) this.vehicleEl.textContent = info.vehicleName;
    if (this.regionEl) {
      this.regionEl.textContent = info.regionName;
      const dot = $('#hud-region-dot', this.root);
      if (dot) dot.style.background = info.regionColor;
    }
    if (this.surfaceEl) this.surfaceEl.textContent = `${info.surface} · ${info.cameraLabel}`;
    if (this.realityEl) {
      this.realityEl.dataset.reality = info.reality;
      const b = this.realityEl.querySelector('b');
      if (b) b.textContent = info.reality.toUpperCase();
    }
    if (this.coinsEl) this.coinsEl.textContent = String(info.coins);
    if (this.fpsEl) {
      this.fpsEl.classList.toggle('hidden', !info.showFps);
      if (info.showFps) this.fpsEl.textContent = `${Math.round(info.fps)} FPS`;
    }
    for (const btn of this.realityBtns) {
      btn.classList.toggle('active', btn.getAttribute('data-reality-btn') === info.reality);
    }
    if (this.recBtn) {
      this.recBtn.classList.toggle('recording', info.recActive);
      this.recBtn.textContent = info.recActive ? '■ STOP' : '● REC';
    }
    if (this.recTimeEl) {
      this.recTimeEl.classList.toggle('hidden', !info.recActive);
      if (info.recActive) {
        const s = Math.floor(info.recElapsed);
        this.recTimeEl.textContent = `● ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      }
    }
    // Minimap redraw at ~8 Hz to save battery.
    this.minimapFrame++;
    if (this.minimapFrame % 8 === 1 || this.minimapFrame < 4) this.drawMinimap(info);
  }

  private drawMinimap(info: HudInfo): void {
    const ctx = this.minimapCtx;
    const cv = this.minimap;
    if (!ctx || !cv) return;
    const w = cv.width;
    const h = cv.height;
    const cx = w / 2;
    const cy = h / 2;
    const range = 260; // meters shown from centre to edge
    const scale = cx / range;
    ctx.clearRect(0, 0, w, h);
    // Background and region quadrants.
    ctx.fillStyle = '#0b111c';
    ctx.fillRect(0, 0, w, h);
    // Region tint relative to the player.
    const regionCol: Record<string, string> = { city: 'rgba(0,229,255,0.07)', desert: 'rgba(240,162,75,0.08)', mountain: 'rgba(74,222,128,0.07)', sky: 'rgba(139,92,246,0.09)' };
    const px = info.x;
    const pz = info.z;
    const quads: [string, number, number][] = [
      ['city', -1, -1], ['desert', 1, -1], ['mountain', -1, 1], ['sky', 1, 1],
    ];
    for (const [name, sx, sz] of quads) {
      ctx.fillStyle = regionCol[name];
      const x0 = sx < 0 ? -4000 : 0;
      const x1 = sx < 0 ? 0 : 4000;
      const z0 = sz < 0 ? -4000 : 0;
      const z1 = sz < 0 ? 0 : 4000;
      ctx.fillRect(cx + (x0 - px) * scale, cy + (z0 - pz) * scale, (x1 - x0) * scale, (z1 - z0) * scale);
    }
    // Roads.
    if (info.minimap) {
      ctx.fillStyle = 'rgba(245,247,250,0.72)';
      for (const r of info.minimap.roads) {
        const x = cx + (r.x - px) * scale;
        const y = cy + (r.z - pz) * scale;
        if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue;
        ctx.fillRect(x - 1.6, y - 1.6, 3.2, 3.2);
      }
      // Landmarks.
      for (const m of info.minimap.marks) {
        const x = cx + (m.x - px) * scale;
        const y = cy + (m.z - pz) * scale;
        if (x < 6 || y < 6 || x > w - 6 || y > h - 6) continue;
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = m.found ? '#00e5ff' : 'rgba(148,163,184,0.55)';
        ctx.fill();
        if (!m.found) {
          ctx.strokeStyle = 'rgba(245,247,250,0.5)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
    }
    // Player arrow.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-info.yaw + Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fillStyle = '#00e5ff';
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.restore();
    // Border ring.
    ctx.strokeStyle = 'rgba(0,229,255,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
  }

  dispose(): void {
    this.root.innerHTML = '';
  }
}
