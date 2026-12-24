// UI core: landing screen, HUD host, panel layers, pause, settings, world controller, map and snapshots.
import type { Game } from '../core/Game';
import { Hud, type HudInfo } from './hud';
import { $, $$, attachToastLayer, confirmDialog, escapeHtml, htmlToElement, toast as domToast } from './dom';
import { bindGaragePanel, renderGaragePanel, syncGarageUI } from './garagePanel';
import { bindForgePanel, renderForgePanel, updateForgePanel } from './forgePanel';
import { bindPhotoPanel, bindReplayList, bindGhostPanel, bindTheatre, renderGhostPanel, renderPhotoPanel, renderReplayList, renderTheatre, updateTheatrePanel } from './replayPanels';
import { WORLD_PRESETS, type WeatherType } from '../world/worldSettings';
import { LANDMARKS, REGIONS, WORLD_HALF, GARAGE_LOCATIONS, type RegionId } from '../world/worldConfig';
import { REALITY_INFO, REALITY_ORDER, defaultMixPresets, type RealityId, type RealityMix } from '../reality/reality';
import { QUALITY_PRESETS, type QualityId } from '../rendering/quality';
import { ACTION_LABELS, type Action } from '../controls/input';
import { downloadJson, pickJsonFile, storageUsage } from '../utilities/storage';
import { wrapExport } from '../storage/save';
import { formatNumber } from '../utilities/math';
import { formatDuration } from './dom';

export type PanelName = 'pause' | 'settings' | 'world' | 'map' | 'garage' | 'snapshots' | 'ghosts' | 'replay' | 'forge' | 'photo' | 'theatre';

const CUSTOM_WORLD_PRESETS_KEY = 'customWorldPresets';

interface CustomWorldPreset {
  id: string;
  name: string;
  settings: Record<string, unknown>;
}

export class UI {
  readonly root: HTMLElement;
  readonly game: Game;
  readonly hud: Hud;
  openPanelName: PanelName | null = null;
  private landingEl: HTMLElement;
  private panelLayer: HTMLElement;
  private fadeLayer: HTMLElement;
  private rebindAction: Action | null = null;
  private mapView = { x: 0, z: 0, zoom: 0.34, dragging: false, lastX: 0, lastY: 0 };
  private mapCanvas: HTMLCanvasElement | null = null;
  private mapDragPointer: number | null = null;
  private joyState = { active: false, x: 0, y: 0, id: -1 as number };
  private theatreBarHidden = false;
  private storageBytes = 0;
  private lastDt = 0.016;

  constructor(root: HTMLElement, game: Game) {
    this.root = root;
    this.game = game;
    this.root.innerHTML = `
      <section id="landing" class="screen"></section>
      <div id="hud" class="hud hidden"></div>
      <div id="panel-layer"></div>
      <div id="fade-layer"></div>
      <div id="toast-layer"></div>
    `;
    this.landingEl = $('#landing', this.root)!;
    this.panelLayer = $('#panel-layer', this.root)!;
    this.fadeLayer = $('#fade-layer', this.root)!;
    attachToastLayer($('#toast-layer', this.root)!);
    this.hud = new Hud($('#hud', this.root)!, game.input ?? ({ virtual: {}, joystick: {}, trigger: () => undefined, onAction: () => undefined } as unknown as Game['input']), (a) => {
      if (game.ready) game.handleHudAction(a);
    });
    this.renderLanding();
    this.bindGlobalKeys();
  }

  // ---------------------------------------------------------------------------
  // HUD proxy
  // ---------------------------------------------------------------------------

  setHudVisible(v: boolean): void {
    this.hud.setVisible(v);
  }

  updateHud(info: HudInfo): void {
    this.hud.update(info);
  }

  // ---------------------------------------------------------------------------
  // Landing screen
  // ---------------------------------------------------------------------------

  showLanding(v: boolean): void {
    this.landingEl.classList.toggle('hidden', !v);
  }

  renderLanding(): void {
    const g = this.game;
    const hasSave = !!(g.player && g.player.hasSave);
    const discovered = g.player?.discovered?.length ?? 0;
    const coins = g.currency?.coins ?? 0;
    const vehicleName = g.player?.vehicle ?? 'stryde';
    const vehicle = g.player?.configs?.[vehicleName]?.name || vehicleName.toUpperCase();
    this.landingEl.innerHTML = `
      <div class="landing-top">
        <div class="brand"><span class="brand-mark">◈</span><span class="brand-name">GLITCHWORKS</span><span class="brand-sub">GAME STUDIO</span></div>
        <div class="landing-top-actions">
          <button class="btn ghost small" data-landing="settings">SETTINGS</button>
        </div>
      </div>
      <div class="landing-main">
        <div class="landing-copy">
          <div class="landing-eyebrow">OPEN-WORLD DRIVING SANDBOX</div>
          <h1 class="title">SHIFT<span>DRIVE</span></h1>
          <p class="slogan">Drive Anywhere. Build Anything. Rewrite Reality.</p>
          <p class="lede">Four connected regions. Three overlapping realities. One open road with no races and no pressure.</p>
          <div class="landing-primary">
            <button class="btn primary xl" data-landing="drive">DRIVE NOW</button>
            <button class="btn xl ${hasSave ? '' : 'disabled'}" data-landing="continue" ${hasSave ? '' : 'disabled'}>CONTINUE</button>
          </div>
          <div class="landing-grid">
            <button class="tile-btn" data-landing="garage"><b>GARAGE</b><span>Vehicle Lab &amp; customization</span></button>
            <button class="tile-btn" data-landing="forge"><b>ROADFORGE</b><span>Build roads &amp; structures</span></button>
            <button class="tile-btn" data-landing="replay"><b>REPLAY THEATRE</b><span>Watch and edit journeys</span></button>
            <button class="tile-btn" data-landing="snapshots"><b>WORLD SNAPSHOTS</b><span>Save and load worlds</span></button>
          </div>
          <div class="landing-stats">
            <div><small>GARAGE</small><b>${escapeHtml(String(vehicle))}</b></div>
            <div><small>GLITCHCOINS</small><b>◈ ${formatNumber(coins)}</b></div>
            <div><small>DISCOVERIES</small><b>${discovered} / ${LANDMARKS.length}</b></div>
            <div><small>REALITY</small><b>${escapeHtml((g.settings?.reality?.current ?? 'origin').toUpperCase())}</b></div>
          </div>
        </div>
      </div>
      <div class="landing-hint">Drag to orbit the live vehicle showcase</div>
    `;
    $$('[data-landing]', this.landingEl).forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const act = btn.getAttribute('data-landing');
        g.audio.init();
        g.audio.playUi('click');
        if (act === 'drive') g.startDriving();
        else if (act === 'continue') g.continueGame();
        else if (act === 'garage') g.openPanel('garage');
        else if (act === 'forge') g.openPanel('forge');
        else if (act === 'replay') g.openPanel('replay');
        else if (act === 'snapshots') g.openPanel('snapshots');
        else if (act === 'settings') g.openPanel('settings');
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Panel management
  // ---------------------------------------------------------------------------

  showPanel(name: PanelName): void {
    this.openPanelName = name;
    this.theatreBarHidden = false;
    this.joyState.active = false;
    this.renderPanel();
    this.panelLayer.scrollTop = 0;
  }

  hidePanel(): void {
    this.openPanelName = null;
    this.panelLayer.innerHTML = '';
    this.mapCanvas = null;
    this.joyState.active = false;
  }

  /** Re-render the open panel (keeps modal scroll position when possible). */
  refresh(): void {
    if (!this.openPanelName) return;
    if (this.openPanelName === 'garage') {
      syncGarageUI(this);
      return;
    }
    if (this.openPanelName === 'forge') {
      // Forge re-render would rebuild the preview panel; just refresh status via update.
      return;
    }
    this.renderPanel();
  }

  private renderPanel(): void {
    const name = this.openPanelName;
    if (!name) return;
    const g = this.game;
    if (name === 'garage') {
      this.panelLayer.innerHTML = renderGaragePanel(this);
      bindGaragePanel(this, this.panelLayer);
      syncGarageUI(this);
      return;
    }
    if (name === 'forge') {
      this.panelLayer.innerHTML = renderForgePanel(this);
      bindForgePanel(this, this.panelLayer);
      return;
    }
    if (name === 'photo') {
      this.panelLayer.innerHTML = renderPhotoPanel(this);
      bindPhotoPanel(this, this.panelLayer);
      return;
    }
    if (name === 'theatre') {
      this.panelLayer.innerHTML = renderTheatre(this);
      bindTheatre(this, this.panelLayer);
      return;
    }
    if (name === 'ghosts') {
      this.panelLayer.innerHTML = renderGhostPanel(this);
      bindGhostPanel(this, this.panelLayer);
      return;
    }
    if (name === 'replay') {
      this.panelLayer.innerHTML = renderReplayList(this);
      bindReplayList(this, this.panelLayer);
      return;
    }
    let html = '';
    if (name === 'pause') html = this.renderPause();
    else if (name === 'settings') html = this.renderSettings();
    else if (name === 'world') html = this.renderWorldController();
    else if (name === 'map') html = this.renderMapPanel();
    else if (name === 'snapshots') html = this.renderSnapshots();
    this.panelLayer.innerHTML = html;
    this.bindPanel(name);
    void g;
  }

  private bindModalBasics(el: HTMLElement): void {
    $$('[data-close-panel]', el).forEach((b) => b.addEventListener('click', () => this.game.closePanel()));
    const backdrop = el.querySelector('.modal-backdrop') as HTMLElement | null;
    if (backdrop) {
      backdrop.addEventListener('pointerdown', (e) => {
        if (e.target === backdrop && backdrop.dataset.static !== 'true') this.game.closePanel();
      });
    }
  }

  private bindGlobalKeys(): void {
    // Key capture for rebinding controls, runs before the InputManager handler.
    window.addEventListener('keydown', (e) => {
      if (this.rebindAction) {
        e.preventDefault();
        e.stopPropagation();
        const action = this.rebindAction;
        this.rebindAction = null;
        if (e.code !== 'Escape') {
          this.game.settings.controls.keyMap[action] = e.code;
          this.game.applyCameraAndControls();
          this.game.saveSettings();
        }
        this.refresh();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (e.code === 'KeyH' && this.game.ready && this.game.mode === 'play' && !this.openPanelName) {
        this.game.toggleHud();
      }
    }, true);
  }

  // ---------------------------------------------------------------------------
  // Pause
  // ---------------------------------------------------------------------------

  private renderPause(): string {
    const g = this.game;
    const p = g.playerCar.groundPosition;
    const region = REGIONS[regionOf(p.x, p.z)];
    return `
      <div class="modal-backdrop pause-backdrop">
        <div class="modal pause-modal">
          <header>
            <div><h2>PAUSED</h2><p class="sub">${escapeHtml(region.name)} · ${escapeHtml(g.playerCar.spec.name)} · ◈ ${formatNumber(g.currency.coins)}</p></div>
            <button class="icon-btn" data-close-panel aria-label="Resume">✕</button>
          </header>
          <div class="modal-body">
            <div class="pause-grid">
              <button class="btn primary" data-panel-act="resume">Resume</button>
              <button class="btn" data-panel-act="garage">Garage</button>
              <button class="btn" data-panel-act="world">World Controller</button>
              <button class="btn" data-panel-act="map">Map &amp; Journal</button>
              <button class="btn" data-panel-act="forge">ROADFORGE</button>
              <button class="btn" data-panel-act="replay">Replay Theatre</button>
              <button class="btn" data-panel-act="photo">Photo Mode</button>
              <button class="btn" data-panel-act="ghosts">Ghost Traffic</button>
              <button class="btn" data-panel-act="save">Save World</button>
              <button class="btn" data-panel-act="settings">Settings</button>
              <button class="btn" data-panel-act="landing">Main Menu</button>
            </div>
            <p class="hint-line">Progress auto-saves on this device. Use Settings → Saves to export or import a save file.</p>
          </div>
        </div>
      </div>`;
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------

  private renderSettings(): string {
    const s = this.game.settings;
    const q = s.graphics.quality;
    const qBtn = (id: 'auto' | QualityId, label: string) => `<button class="seg ${q === id ? 'active' : ''}" data-quality="${id}">${label}</button>`;
    const actions = Object.keys(ACTION_LABELS) as Action[];
    const keys = actions.map((a) => `
      <div class="rebind-row">
        <span>${escapeHtml(ACTION_LABELS[a])}</span>
        <button class="key-btn ${this.rebindAction === a ? 'listening' : ''}" data-rebind="${a}">${this.rebindAction === a ? 'Press a key…' : escapeHtml(keyLabel(s.controls.keyMap[a]))}</button>
      </div>`).join('');
    const camMode = s.camera.mode;
    const f = (v: number) => formatNum(v);
    return `
      <div class="modal-backdrop">
        <div class="modal settings-modal">
          <header><div><h2>SETTINGS</h2><p class="sub">Graphics, audio, camera, controls and saves</p></div><button class="icon-btn" data-close-panel aria-label="Close">✕</button></header>
          <div class="modal-body settings-body">
            <section class="set-section">
              <h3>Graphics</h3>
              <div class="segmented">${qBtn('auto', 'AUTO')}${qBtn('low', 'LOW')}${qBtn('medium', 'MEDIUM')}${qBtn('high', 'HIGH')}${qBtn('ultra', 'ULTRA')}</div>
              <p class="hint-line">Current preset: <b>${QUALITY_PRESETS[this.game.qualityId]?.label ?? 'MEDIUM'}</b>. ${escapeHtml(this.game.recommendReason || '')}</p>
              <label class="toggle-row"><input type="checkbox" data-toggle="showFps" ${s.graphics.showFps ? 'checked' : ''}><span>Show FPS counter</span></label>
              <label class="toggle-row"><input type="checkbox" data-toggle="dynamicRes" ${s.graphics.dynamicResolution ? 'checked' : ''}><span>Dynamic resolution scaling (keeps frame rate stable)</span></label>
            </section>
            <section class="set-section">
              <h3>Camera</h3>
              <label class="ctrl-row"><span class="ctrl-label">Field of view</span><input type="range" data-set="fov" min="40" max="95" step="1" value="${s.camera.fov}"><output>${f(s.camera.fov)}°</output></label>
              <label class="ctrl-row"><span class="ctrl-label">Sensitivity</span><input type="range" data-set="sensitivity" min="0.3" max="2.5" step="0.05" value="${s.camera.sensitivity}"><output>${f(s.camera.sensitivity)}</output></label>
              <label class="ctrl-row"><span class="ctrl-label">Chase distance</span><input type="range" data-set="distance" min="5" max="14" step="0.2" value="${s.camera.distance}"><output>${f(s.camera.distance)} m</output></label>
              <label class="toggle-row"><input type="checkbox" data-toggle="shake" ${s.camera.shake ? 'checked' : ''}><span>Camera shake</span></label>
              <p class="hint-line">Default camera mode: <b>${escapeHtml(camMode)}</b>. Press C in game to cycle cameras.</p>
            </section>
            <section class="set-section">
              <h3>Audio</h3>
              <label class="toggle-row"><input type="checkbox" data-toggle="muted" ${s.audio.muted ? 'checked' : ''}><span>Mute all audio</span></label>
              ${(['master', 'engine', 'environment', 'effects', 'interface'] as const).map((b) => `
                <label class="ctrl-row"><span class="ctrl-label">${b[0].toUpperCase() + b.slice(1)}</span><input type="range" data-audio="${b}" min="0" max="1" step="0.02" value="${s.audio[b]}"><output>${Math.round(s.audio[b] * 100)}%</output></label>`).join('')}
              <p class="hint-line">All audio is generated in the browser. Sound starts after your first tap or click.</p>
            </section>
            <section class="set-section">
              <h3>Controls</h3>
              <label class="toggle-row"><input type="checkbox" data-toggle="touchControls" ${s.controls.touchControls ? 'checked' : ''}><span>Show virtual touch controls</span></label>
              <div class="segmented small"><button class="seg ${s.controls.steeringStyle === 'wheel' ? 'active' : ''}" data-steerstyle="wheel">Steering wheel</button><button class="seg ${s.controls.steeringStyle === 'buttons' ? 'active' : ''}" data-steerstyle="buttons">Left / Right buttons</button></div>
              <label class="ctrl-row"><span class="ctrl-label">Steering sensitivity</span><input type="range" data-ctl="steerSensitivity" min="0.5" max="1.6" step="0.05" value="${s.controls.steerSensitivity}"><output>${f(s.controls.steerSensitivity)}</output></label>
              <label class="ctrl-row"><span class="ctrl-label">Control size</span><input type="range" data-ctl="controlSize" min="0.8" max="1.35" step="0.05" value="${s.controls.controlSize}"><output>${f(s.controls.controlSize)}×</output></label>
              <label class="ctrl-row"><span class="ctrl-label">Control opacity</span><input type="range" data-ctl="controlOpacity" min="0.35" max="1" step="0.05" value="${s.controls.controlOpacity}"><output>${Math.round(s.controls.controlOpacity * 100)}%</output></label>
              <div class="rebind-grid">${keys}</div>
              <p class="hint-line">Tap a key button, then press the new key. Escape cancels. Gamepads are supported automatically.</p>
            </section>
            <section class="set-section">
              <h3>Saves</h3>
              <p class="hint-line">Saves are stored on this device only. Export a save file to move progress to another device or browser.</p>
              <div class="btn-row">
                <button class="btn primary" data-save-act="save">Save now</button>
                <button class="btn" data-save-act="export">Export save</button>
                <button class="btn" data-save-act="import">Import save</button>
                <button class="btn" data-save-act="usage">Check storage</button>
                <button class="btn danger" data-save-act="reset">Reset progress</button>
              </div>
              <p class="hint-line" id="storage-usage">${this.storageBytes ? `Approx. storage used: ${(this.storageBytes / 1024).toFixed(0)} KB` : ''}</p>
            </section>
          </div>
        </div>
      </div>`;
  }

  private bindPanel(name: PanelName): void {
    const el = this.panelLayer;
    const g = this.game;
    this.bindModalBasics(el);

    if (name === 'pause') {
      $$('[data-panel-act]', el).forEach((btn) => {
        btn.addEventListener('click', async () => {
          const act = btn.getAttribute('data-panel-act');
          if (act === 'resume') g.closePanel();
          else if (act === 'landing') {
            const ok = await confirmDialog('Return to Main Menu?', 'Your progress is saved on this device.', 'Main Menu');
            if (ok) g.backToLanding();
          } else if (act === 'save') {
            g.saveAll();
            this.toast('World and progress saved on this device.', 'good');
          } else if (act === 'garage' || act === 'world' || act === 'map' || act === 'forge' || act === 'replay' || act === 'photo' || act === 'settings' || act === 'ghosts') {
            g.openPanel(act as PanelName);
          }
        });
      });
      return;
    }

    if (name === 'settings') {
      // Quality buttons.
      $$('[data-quality]', el).forEach((btn) => btn.addEventListener('click', () => {
        g.settings.graphics.quality = btn.getAttribute('data-quality') as 'auto' | QualityId;
        g.applyQuality();
        g.saveSettings();
        this.refresh();
      }));
      // Camera sliders.
      $$('[data-set]', el).forEach((inp) => {
        const input = inp as HTMLInputElement;
        input.addEventListener('input', () => {
          const key = input.dataset.set!;
          const v = Number(input.value);
          const out = input.nextElementSibling as HTMLElement | null;
          if (key === 'fov') { g.settings.camera.fov = v; if (out) out.textContent = `${v}°`; }
          if (key === 'sensitivity') { g.settings.camera.sensitivity = v; if (out) out.textContent = v.toFixed(2); }
          if (key === 'distance') { g.settings.camera.distance = v; if (out) out.textContent = `${v.toFixed(1)} m`; }
          g.rig.settings = g.settings.camera;
          if (key === 'fov') { g.rig.camera.fov = v; g.rig.camera.updateProjectionMatrix(); }
          g.saveSettings();
        });
      });
      // Audio sliders.
      $$('[data-audio]', el).forEach((inp) => {
        const input = inp as HTMLInputElement;
        input.addEventListener('input', () => {
          const bus = input.dataset.audio as 'master' | 'engine' | 'environment' | 'effects' | 'interface';
          const v = Number(input.value);
          g.settings.audio[bus] = v;
          const out = input.nextElementSibling as HTMLElement | null;
          if (out) out.textContent = `${Math.round(v * 100)}%`;
          g.applyAudio();
          g.saveSettings();
        });
      });
      // Controls sliders.
      $$('[data-ctl]', el).forEach((inp) => {
        const input = inp as HTMLInputElement;
        input.addEventListener('input', () => {
          const key = input.dataset.ctl as 'steerSensitivity' | 'controlSize' | 'controlOpacity';
          const v = Number(input.value);
          g.settings.controls[key] = v;
          const out = input.nextElementSibling as HTMLElement | null;
          if (out) out.textContent = key === 'controlOpacity' ? `${Math.round(v * 100)}%` : key === 'controlSize' ? `${v.toFixed(2)}×` : v.toFixed(2);
          g.applyCameraAndControls();
          g.saveSettings();
        });
      });
      // Steering style.
      $$('[data-steerstyle]', el).forEach((btn) => btn.addEventListener('click', () => {
        g.settings.controls.steeringStyle = btn.getAttribute('data-steerstyle') as 'wheel' | 'buttons';
        g.applyCameraAndControls();
        g.saveSettings();
        this.refresh();
      }));
      // Toggles.
      $$('[data-toggle]', el).forEach((inp) => {
        const input = inp as HTMLInputElement;
        input.addEventListener('change', () => {
          const key = input.dataset.toggle;
          if (key === 'showFps') g.settings.graphics.showFps = input.checked;
          if (key === 'dynamicRes') g.settings.graphics.dynamicResolution = input.checked;
          if (key === 'shake') g.settings.camera.shake = input.checked;
          if (key === 'muted') { g.settings.audio.muted = input.checked; g.applyAudio(); }
          if (key === 'touchControls') {
            g.settings.controls.touchControls = input.checked;
            g.ui.hud.root.classList.toggle('touch', this.game.isTouch && input.checked);
            g.applyCameraAndControls();
          }
          g.saveSettings();
        });
      });
      // Key rebinding.
      $$('[data-rebind]', el).forEach((btn) => btn.addEventListener('click', () => {
        this.rebindAction = btn.getAttribute('data-rebind') as Action;
        this.refresh();
      }));
      // Save actions.
      $$('[data-save-act]', el).forEach((btn) => btn.addEventListener('click', async () => {
        const act = btn.getAttribute('data-save-act');
        if (act === 'save') { g.saveAll(); this.toast('Saved on this device.', 'good'); }
        else if (act === 'export') {
          downloadJson(`shift-drive-save-${new Date().toISOString().slice(0, 10)}.json`, wrapExport('save', g.exportSave()));
          this.toast('Save file exported.', 'good');
        } else if (act === 'import') {
          const raw = await pickJsonFile();
          if (raw === null) { this.toast('Import cancelled or file is not valid JSON.', 'warn'); return; }
          const ok = await confirmDialog('Import save?', 'This replaces your current local progress and settings.', 'Import');
          if (!ok) return;
          if (g.importSave(raw)) this.toast('Save imported and validated.', 'good');
          else this.toast('That file is not a valid SHIFT DRIVE save.', 'error');
          this.refresh();
        } else if (act === 'usage') {
          const usage = await storageUsage();
          this.storageBytes = usage.approxBytes;
          const line = $('#storage-usage', el);
          if (line) line.textContent = `Approx. storage used: ${(usage.approxBytes / 1024).toFixed(0)} KB · Local database: ${usage.available ? 'available' : 'unavailable (using memory only)'}`;
        } else if (act === 'reset') {
          const ok = await confirmDialog('Reset all progress?', 'This deletes your vehicles, coins, roads, snapshots, ghosts and replays on this device. This cannot be undone.', 'Reset everything', true);
          if (!ok) return;
          await g.resetProgress();
          this.toast('Progress reset.', 'info');
          g.closePanel();
        }
      }));
      return;
    }

    if (name === 'world') this.bindWorldController(el);
    if (name === 'map') this.bindMapPanel(el);
    if (name === 'snapshots') this.bindSnapshots(el);
  }

  // ---------------------------------------------------------------------------
  // World Controller
  // ---------------------------------------------------------------------------

  private worldSlider(id: string, label: string, value: number, min: number, max: number, step: number, unit: string): string {
    return `<label class="ctrl-row"><span class="ctrl-label">${label}</span><input type="range" data-world="${id}" min="${min}" max="${max}" step="${step}" value="${value}"><output data-wout="${id}">${formatNum(value)}${unit}</output></label>`;
  }

  private renderWorldController(): string {
    const w = this.game.settings.world;
    const weathers: WeatherType[] = ['clear', 'cloudy', 'rain', 'fog', 'dust'];
    const custom = this.loadCustomWorldPresets();
    const mix = this.game.settings.reality.mix;
    const seg = (key: keyof RealityMix, label: string) => `
      <div class="mix-row"><span class="ctrl-label">${label}</span><div class="segmented small">
        ${REALITY_ORDER.map((r) => `<button class="seg ${mix[key] === r ? 'active' : ''}" data-mix="${key}:${r}">${r.toUpperCase()}</button>`).join('')}
      </div></div>`;
    return `
      <div class="modal-backdrop">
        <div class="modal world-modal">
          <header><div><h2>WORLD CONTROLLER</h2><p class="sub">Change the environment live · Reality Mixer</p></div><button class="icon-btn" data-close-panel>✕</button></header>
          <div class="modal-body world-body">
            <section class="set-section">
              <h3>Presets</h3>
              <div class="chip-row">${WORLD_PRESETS.map((p) => `<button class="chip-btn" data-preset="${p.id}" title="${escapeHtml(p.desc)}">${escapeHtml(p.name)}</button>`).join('')}</div>
              <div class="btn-row">
                <input class="text-input" id="world-preset-name" placeholder="Preset name" maxlength="32">
                <button class="btn small" data-world-act="save-preset">Save preset</button>
                <button class="btn small" data-world-act="defaults">Restore defaults</button>
              </div>
              ${custom.length ? `<div class="chip-row">${custom.map((p) => `<span class="chip-btn saved"><button data-load-wpreset="${p.id}">${escapeHtml(p.name)}</button><button class="x" data-del-wpreset="${p.id}" aria-label="Delete preset">✕</button></span>`).join('')}</div>` : ''}
            </section>
            <section class="set-section">
              <h3>Environment</h3>
              <div class="segmented small">${weathers.map((x) => `<button class="seg ${w.weather === x ? 'active' : ''}" data-weather="${x}">${x.toUpperCase()}</button>`).join('')}</div>
              ${this.worldSlider('timeOfDay', 'Time of day', w.timeOfDay, 0, 24, 0.25, 'h')}
              ${this.worldSlider('cycleSpeed', 'Day/night cycle speed', w.cycleSpeed, 0, 4, 0.05, '×')}
              ${this.worldSlider('rainIntensity', 'Rain intensity', w.rainIntensity, 0, 1, 0.05, '')}
              ${this.worldSlider('fogDensity', 'Fog density', w.fogDensity, 0, 1, 0.02, '')}
              ${this.worldSlider('cloudDensity', 'Cloud density', w.cloudDensity, 0, 1, 0.05, '')}
              ${this.worldSlider('wind', 'Wind & particles', w.wind, 0, 1, 0.05, '')}
              ${this.worldSlider('lighting', 'Environmental lighting', w.lighting, 0.5, 1.8, 0.05, '×')}
            </section>
            <section class="set-section">
              <h3>Simulation</h3>
              ${this.worldSlider('trafficDensity', 'Traffic density', w.trafficDensity, 0, 1, 0.05, '')}
              ${this.worldSlider('ghostDensity', 'Ghost density', w.ghostDensity, 0, 1, 0.05, '')}
              ${this.worldSlider('gravity', 'Fictional gravity', w.gravity, 0.4, 24, 0.1, ' m/s²')}
              ${this.worldSlider('roadFriction', 'Fictional road friction', w.roadFriction, 0.3, 1.6, 0.05, '×')}
              ${this.worldSlider('simSpeed', 'Simulation speed', w.simSpeed, 0.25, 2, 0.05, '×')}
            </section>
            <section class="set-section">
              <h3>Reality Mixer</h3>
              <p class="hint-line">Combine properties from different realities. Optional — normal driving does not need it.</p>
              ${seg('architecture', 'Architecture & roads')}
              ${seg('lighting', 'Lighting')}
              ${seg('sky', 'Sky & fog')}
              ${seg('gravity', 'Gravity')}
              <div class="btn-row">
                <button class="btn primary small" data-world-act="apply-mix">Apply mix</button>
                <input class="text-input" id="mix-name" placeholder="Mix preset name" maxlength="32">
                <button class="btn small" data-world-act="save-mix">Save mix</button>
              </div>
              <div class="chip-row">
                ${defaultMixPresets().map((p) => `<button class="chip-btn" data-mixpreset="${p.id}">${escapeHtml(p.name)}</button>`).join('')}
              </div>
              ${this.game.settings.reality.customPresets.length ? `<div class="chip-row">${this.game.settings.reality.customPresets.map((p) => `<span class="chip-btn saved"><button data-load-mix="${p.id}">${escapeHtml(p.name)}</button><button class="x" data-del-mix="${p.id}" aria-label="Delete mix">✕</button></span>`).join('')}</div>` : ''}
            </section>
          </div>
        </div>
      </div>`;
  }

  private loadCustomWorldPresets(): CustomWorldPreset[] {
    try {
      const raw = localStorage.getItem('shiftdrive.' + CUSTOM_WORLD_PRESETS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  private saveCustomWorldPresets(list: CustomWorldPreset[]): void {
    try {
      localStorage.setItem('shiftdrive.' + CUSTOM_WORLD_PRESETS_KEY, JSON.stringify(list.slice(-20)));
    } catch { /* ignore */ }
  }

  private bindWorldController(el: HTMLElement): void {
    const g = this.game;
    $$('[data-world]', el).forEach((inp) => {
      const input = inp as HTMLInputElement;
      input.addEventListener('input', () => {
        const key = input.dataset.world as keyof typeof g.settings.world;
        const v = Number(input.value);
        if (key === 'weather') return;
        g.setWorld({ [key]: v } as never);
        const out = el.querySelector(`[data-wout="${key}"]`) as HTMLElement | null;
        if (out) out.textContent = `${formatNum(v)}${key === 'gravity' ? ' m/s²' : key === 'timeOfDay' ? 'h' : ['cycleSpeed', 'lighting', 'roadFriction', 'simSpeed'].includes(key) ? '×' : ''}`;
        g.saveSettings();
      });
    });
    $$('[data-weather]', el).forEach((btn) => btn.addEventListener('click', () => {
      g.setWorld({ weather: btn.getAttribute('data-weather') as WeatherType });
      g.saveSettings();
      this.refresh();
    }));
    $$('[data-preset]', el).forEach((btn) => btn.addEventListener('click', () => {
      const preset = WORLD_PRESETS.find((p) => p.id === btn.getAttribute('data-preset'));
      if (preset) {
        if (preset.id === 'custom-reality') this.applyRandomMix();
        g.applyWorldPreset(preset);
        this.toast(`Preset applied: ${preset.name}`, 'good');
      }
    }));
    $$('[data-world-act]', el).forEach((btn) => btn.addEventListener('click', async () => {
      const act = btn.getAttribute('data-world-act');
      if (act === 'save-preset') {
        const nameEl = $('#world-preset-name', el) as HTMLInputElement | null;
        const name = (nameEl?.value || '').trim() || `Preset ${this.loadCustomWorldPresets().length + 1}`;
        const list = this.loadCustomWorldPresets();
        list.push({ id: `wp_${Date.now().toString(36)}`, name, settings: { ...g.settings.world } });
        this.saveCustomWorldPresets(list);
        this.toast(`World preset "${name}" saved.`, 'good');
        this.refresh();
      } else if (act === 'defaults') {
        const ok = await confirmDialog('Restore default environment?', 'World settings return to defaults. Your custom world and progress are not touched.', 'Restore');
        if (ok) {
          const { DEFAULT_WORLD_SETTINGS } = await import('../world/worldSettings');
          g.settings.world = { ...DEFAULT_WORLD_SETTINGS };
          g.applyWorld();
          g.saveSettings();
          this.refresh();
        }
      } else if (act === 'apply-mix') {
        g.setMix({ ...g.settings.reality.mix });
      } else if (act === 'save-mix') {
        const nameEl = $('#mix-name', el) as HTMLInputElement | null;
        g.saveMixPreset((nameEl?.value || '').trim());
      }
    }));
    $$('[data-load-wpreset]', el).forEach((btn) => btn.addEventListener('click', async () => {
      const p = this.loadCustomWorldPresets().find((x) => x.id === btn.getAttribute('data-load-wpreset'));
      if (!p) return;
      g.applyWorldPreset({ id: p.id, name: p.name, desc: '', settings: p.settings as never });
      this.toast(`Preset applied: ${p.name}`, 'good');
    }));
    $$('[data-del-wpreset]', el).forEach((btn) => btn.addEventListener('click', () => {
      this.saveCustomWorldPresets(this.loadCustomWorldPresets().filter((x) => x.id !== btn.getAttribute('data-del-wpreset')));
      this.refresh();
    }));
    $$('[data-mix]', el).forEach((btn) => btn.addEventListener('click', () => {
      const [key, value] = btn.getAttribute('data-mix')!.split(':') as [keyof RealityMix, RealityId];
      g.settings.reality.mix = { ...g.settings.reality.mix, [key]: value };
      g.saveSettings();
      this.refresh();
    }));
    $$('[data-mixpreset]', el).forEach((btn) => btn.addEventListener('click', () => {
      const p = defaultMixPresets().find((x) => x.id === btn.getAttribute('data-mixpreset'));
      if (p) {
        const mix = { ...p.mix };
        if (p.id === 'neon-desert') mix.architecture = 'origin';
        g.setMix(mix);
      }
    }));
    $$('[data-load-mix]', el).forEach((btn) => btn.addEventListener('click', () => {
      const p = g.settings.reality.customPresets.find((x) => x.id === btn.getAttribute('data-load-mix'));
      if (p) g.setMix({ ...p.mix });
    }));
    $$('[data-del-mix]', el).forEach((btn) => btn.addEventListener('click', () => g.deleteMixPreset(btn.getAttribute('data-del-mix')!)));
  }

  private applyRandomMix(): void {
    const pick = () => REALITY_ORDER[Math.floor(Math.random() * REALITY_ORDER.length)];
    const g = this.game;
    const mix: RealityMix = { architecture: pick(), lighting: pick(), sky: pick(), gravity: pick() };
    g.settings.reality.mix = mix;
    g.setWorld({ gravity: mix.gravity === 'void' ? 4.5 : 9.81 });
    g.setMix(mix, true);
  }

  // ---------------------------------------------------------------------------
  // World map + discovery journal
  // ---------------------------------------------------------------------------

  private renderMapPanel(): string {
    const g = this.game;
    const found = g.player.discovered;
    const discoveredCount = found.length;
    return `
      <div class="modal-backdrop">
        <div class="modal map-modal">
          <header><div><h2>WORLD MAP</h2><p class="sub">${discoveredCount} / ${LANDMARKS.length} places discovered · drag to pan, scroll or use + / − to zoom</p></div><button class="icon-btn" data-close-panel>✕</button></header>
          <div class="map-body">
            <div class="map-canvas-wrap">
              <canvas id="world-map" width="900" height="900"></canvas>
              <div class="map-zoom"><button data-mapzoom="in">+</button><button data-mapzoom="out">−</button><button data-mapzoom="center">◎</button></div>
              <div class="map-legend"><span><i class="lg-road"></i>Roads</span><span><i class="lg-found"></i>Discovered</span><span><i class="lg-unknown"></i>Undiscovered</span><span><i class="lg-player"></i>You</span></div>
            </div>
            <aside class="journal">
              <h3>DISCOVERY JOURNAL</h3>
              <p class="hint-line">Discoveries are optional. Normal driving, reality switching and building never need them.</p>
              <div class="journal-list">
                ${LANDMARKS.map((l) => {
                  const isFound = found.includes(l.id);
                  return `<div class="journal-item ${isFound ? 'found' : ''}">
                    <div class="ji-head"><b>${escapeHtml(l.name)}</b><span class="tag">${escapeHtml(REGIONS[l.region].name)}</span></div>
                    <p>${isFound ? escapeHtml(l.desc) : 'Undiscovered — explore this region to reveal it.'}</p>
                    ${isFound ? `<small>+${l.reward} GlitchCoins collected</small>` : ''}
                  </div>`;
                }).join('')}
              </div>
              <h3>REGIONS</h3>
              <div class="region-chips">
                ${(['city', 'desert', 'mountain', 'sky'] as RegionId[]).map((r) => `<span class="region-chip ${g.player.visited.includes(r) ? 'visited' : ''}" style="--c:${REGIONS[r].color}">${REGIONS[r].name}</span>`).join('')}
              </div>
            </aside>
          </div>
        </div>
      </div>`;
  }

  private bindMapPanel(el: HTMLElement): void {
    const g = this.game;
    const canvas = $('#world-map', el) as HTMLCanvasElement | null;
    if (!canvas) return;
    this.mapCanvas = canvas;
    const p = g.playerCar.groundPosition;
    this.mapView.x = p.x;
    this.mapView.z = p.z;
    this.mapView.zoom = 0.34;
    const draw = () => this.drawWorldMap();
    draw();
    const pointerDown = (e: PointerEvent) => {
      this.mapView.dragging = true;
      this.mapDragPointer = e.pointerId;
      this.mapView.lastX = e.clientX;
      this.mapView.lastY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    };
    const pointerMove = (e: PointerEvent) => {
      if (!this.mapView.dragging || this.mapDragPointer !== e.pointerId) return;
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const dx = (e.clientX - this.mapView.lastX) * scaleX;
      const dy = (e.clientY - this.mapView.lastY) * scaleX;
      this.mapView.lastX = e.clientX;
      this.mapView.lastY = e.clientY;
      this.mapView.x -= dx / this.mapView.zoom;
      this.mapView.z -= dy / this.mapView.zoom;
      draw();
    };
    const pointerUp = (e: PointerEvent) => {
      if (this.mapDragPointer === e.pointerId) {
        this.mapView.dragging = false;
        this.mapDragPointer = null;
      }
    };
    canvas.addEventListener('pointerdown', pointerDown);
    canvas.addEventListener('pointermove', pointerMove);
    canvas.addEventListener('pointerup', pointerUp);
    canvas.addEventListener('pointercancel', pointerUp);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.mapView.zoom = Math.min(2.2, Math.max(0.16, this.mapView.zoom * (e.deltaY < 0 ? 1.15 : 0.87)));
      draw();
    }, { passive: false });
    $$('[data-mapzoom]', el).forEach((btn) => btn.addEventListener('click', () => {
      const act = btn.getAttribute('data-mapzoom');
      if (act === 'in') this.mapView.zoom = Math.min(2.2, this.mapView.zoom * 1.3);
      else if (act === 'out') this.mapView.zoom = Math.max(0.16, this.mapView.zoom / 1.3);
      else {
        const p2 = g.playerCar.groundPosition;
        this.mapView.x = p2.x;
        this.mapView.z = p2.z;
        this.mapView.zoom = 0.34;
      }
      draw();
    }));
  }

  private drawWorldMap(): void {
    const canvas = this.mapCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const g = this.game;
    const w = canvas.width;
    const h = canvas.height;
    const { x: vx, z: vz, zoom } = this.mapView;
    const toX = (x: number) => w / 2 + (x - vx) * zoom;
    const toY = (z: number) => h / 2 + (z - vz) * zoom;
    ctx.fillStyle = '#070b13';
    ctx.fillRect(0, 0, w, h);
    // Region quadrants.
    const quad: [RegionId, number, number, number, number][] = [
      ['city', -1500, -1500, 1500, 0], ['desert', 0, -1500, 1500, 0],
      ['mountain', -1500, 0, 1500, 1500], ['sky', 0, 0, 1500, 1500],
    ];
    for (const [r, x0, z0, x1, z1] of quad) {
      ctx.fillStyle = `${REGIONS[r].color}14`;
      ctx.fillRect(toX(x0), toY(z0), (x1 - x0) * zoom, (z1 - z0) * zoom);
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.lineWidth = 1;
      ctx.strokeRect(toX(x0), toY(z0), (x1 - x0) * zoom, (z1 - z0) * zoom);
    }
    // World border.
    ctx.strokeStyle = 'rgba(0,229,255,0.4)';
    ctx.lineWidth = 2;
    ctx.strokeRect(toX(-WORLD_HALF), toY(-WORLD_HALF), WORLD_HALF * 2 * zoom, WORLD_HALF * 2 * zoom);
    // Region names.
    ctx.font = '600 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const centers: [RegionId, number, number][] = [['city', -750, -750], ['desert', 750, -750], ['mountain', -750, 750], ['sky', 750, 750]];
    for (const [r, cx, cz] of centers) {
      ctx.fillStyle = `${REGIONS[r].color}aa`;
      ctx.fillText(REGIONS[r].name.toUpperCase(), toX(cx), toY(cz));
    }
    // Roads.
    for (const edge of g.roads.edges) {
      if (edge.id.startsWith('custom')) continue;
      ctx.strokeStyle = edge.style === 'neon' || edge.style === 'void' || edge.style === 'sky' ? 'rgba(139,92,246,0.75)' : edge.style === 'desert' ? 'rgba(240,162,75,0.65)' : 'rgba(214,224,240,0.6)';
      ctx.lineWidth = Math.max(1, Math.min(4, edge.width * zoom * 0.45));
      ctx.beginPath();
      for (let i = 0; i < edge.samples.length; i += 3) {
        const s = edge.samples[i];
        if (i === 0) ctx.moveTo(toX(s.x), toY(s.z));
        else ctx.lineTo(toX(s.x), toY(s.z));
      }
      if (edge.closed) ctx.closePath();
      ctx.stroke();
    }
    // Player-built roads.
    for (const road of g.forge.roads) {
      ctx.strokeStyle = road.lighting ? 'rgba(0,229,255,0.9)' : 'rgba(0,229,255,0.55)';
      ctx.lineWidth = Math.max(1.5, road.width * zoom * 0.4);
      ctx.beginPath();
      road.points.forEach((pt, i) => {
        if (i === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
        else ctx.lineTo(toX(pt.x), toY(pt.z));
      });
      if (road.closed) ctx.closePath();
      ctx.stroke();
    }
    // Landmarks.
    for (const lm of LANDMARKS) {
      const found = g.player.discovered.includes(lm.id);
      const px = toX(lm.x);
      const py = toY(lm.z);
      if (px < -20 || py < -20 || px > w + 20 || py > h + 20) continue;
      ctx.beginPath();
      ctx.arc(px, py, found ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = found ? '#00e5ff' : 'rgba(148,163,184,0.45)';
      ctx.fill();
      if (found) {
        ctx.strokeStyle = 'rgba(0,229,255,0.35)';
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.fillStyle = '#f5f7fa';
        ctx.font = '500 16px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(lm.name, px + 12, py + 5);
      }
    }
    // Garages.
    for (const gar of GARAGE_LOCATIONS) {
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(toX(gar.x) - 5, toY(gar.z) - 5, 10, 10);
    }
    // Player marker.
    const car = g.playerCar;
    const p = car.groundPosition;
    ctx.save();
    ctx.translate(toX(p.x), toY(p.z));
    ctx.rotate(-car.yaw + Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(9, 10);
    ctx.lineTo(0, 5);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.fillStyle = '#ff4fd8';
    ctx.shadowColor = '#ff4fd8';
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Snapshots
  // ---------------------------------------------------------------------------

  private renderSnapshots(): string {
    const list = this.game.snapshots;
    const g = this.game;
    return `
      <div class="modal-backdrop">
        <div class="modal list-modal">
          <header><div><h2>WORLD SNAPSHOTS</h2><p class="sub">Save and restore complete worlds: car, position, reality, weather, custom roads and objects</p></div><button class="icon-btn" data-close-panel>✕</button></header>
          <div class="modal-body">
            <div class="btn-row">
              <input class="text-input" id="snap-name" placeholder="Snapshot name" maxlength="40">
              <button class="btn primary small" data-snap-act="create">Create snapshot</button>
              <button class="btn small" data-snap-act="import">Import snapshot</button>
              <button class="btn small" data-snap-act="export-current">Export current state</button>
            </div>
            <p class="hint-line">Loading a snapshot replaces your vehicle setup, location, reality, environment and ROADFORGE pieces. Current world: ${g.forge.roads.length} custom roads, ${g.forge.objects.length} objects.</p>
            <div class="list">
              ${list.length === 0 ? '<p class="empty">No snapshots yet. Create one to keep a complete world state.</p>' : list.slice().reverse().map((s) => `
                <div class="list-item" data-snapshot="${s.id}">
                  <div class="li-main">
                    <b>${escapeHtml(s.name)}</b>
                    <small>${new Date(s.createdAt).toLocaleString()} · ${escapeHtml(s.reality.toUpperCase())} · ${escapeHtml(REGIONS[regionOf(s.player.pos.x, s.player.pos.z)].name)} · ${s.customWorld.roads.length} roads / ${s.customWorld.objects.length} objects · ◈ ${formatNumber(s.player.coins)} · ${s.player.discovered.length} discoveries</small>
                  </div>
                  <div class="li-actions">
                    <button class="btn tiny primary" data-snap="load">Load</button>
                    <button class="btn tiny" data-snap="rename">Rename</button>
                    <button class="btn tiny" data-snap="duplicate">Duplicate</button>
                    <button class="btn tiny" data-snap="export">Export</button>
                    <button class="btn tiny danger" data-snap="delete">Delete</button>
                  </div>
                </div>`).join('')}
            </div>
          </div>
        </div>
      </div>`;
  }

  private bindSnapshots(el: HTMLElement): void {
    const g = this.game;
    const actBtn = el.querySelector('[data-snap-act="create"]');
    actBtn?.addEventListener('click', async () => {
      const nameEl = $('#snap-name', el) as HTMLInputElement | null;
      await g.createSnapshot((nameEl?.value || '').trim());
    });
    el.querySelector('[data-snap-act="import"]')?.addEventListener('click', async () => {
      const raw = await pickJsonFile();
      if (raw === null) { this.toast('Import cancelled or file is not valid JSON.', 'warn'); return; }
      const ok = await g.importSnapshot(raw);
      this.toast(ok ? 'Snapshot imported.' : 'That file is not a valid snapshot.', ok ? 'good' : 'error');
    });
    el.querySelector('[data-snap-act="export-current"]')?.addEventListener('click', () => {
      const snap = {
        id: 'current', name: 'Current World', createdAt: Date.now(), player: g.buildPlayerState(),
        world: { ...g.settings.world }, reality: g.settings.reality.current, mix: { ...g.settings.reality.mix },
        customWorld: g.forge.exportData(),
      };
      downloadJson(`shift-drive-snapshot-${Date.now()}.json`, wrapExport('snapshot', snap));
      this.toast('Current state exported as a snapshot file.', 'good');
    });
    $$('.list-item', el).forEach((row) => {
      const id = row.getAttribute('data-snapshot')!;
      const snap = g.snapshots.find((s) => s.id === id);
      if (!snap) return;
      row.querySelector('[data-snap="load"]')?.addEventListener('click', async () => {
        const ok = await confirmDialog('Load snapshot?', `"${snap.name}" will replace your current position, vehicle setup, environment and custom world pieces. Personal coins and discoveries come from the snapshot.`, 'Load snapshot');
        if (ok) await g.loadSnapshot(id);
      });
      row.querySelector('[data-snap="rename"]')?.addEventListener('click', async () => {
        const name = window.prompt('Snapshot name', snap.name);
        if (name && name.trim()) await g.renameSnapshot(id, name.trim());
      });
      row.querySelector('[data-snap="duplicate"]')?.addEventListener('click', () => void g.duplicateSnapshot(id));
      row.querySelector('[data-snap="export"]')?.addEventListener('click', () => {
        downloadJson(`shift-drive-snapshot-${snap.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`, wrapExport('snapshot', snap));
        this.toast('Snapshot exported.', 'good');
      });
      row.querySelector('[data-snap="delete"]')?.addEventListener('click', async () => {
        const ok = await confirmDialog('Delete snapshot?', `"${snap.name}" will be permanently deleted from this device.`, 'Delete', true);
        if (ok) await g.deleteSnapshot(id);
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Dynamic updates for open panels
  // ---------------------------------------------------------------------------

  updateOpenPanel(dt: number): void {
    this.lastDt = dt;
    const name = this.openPanelName;
    if (!name) return;
    if (name === 'theatre') {
      updateTheatrePanel(this);
    } else if (name === 'forge') {
      // Joystick cursor movement.
      if (this.joyState.active) {
        const yaw = this.game.rig.freeYaw + Math.PI;
        const speed = 26 * dt;
        const jx = this.joyState.x;
        const jy = this.joyState.y;
        const dx = (Math.cos(yaw) * jx + Math.sin(yaw) * jy) * speed;
        const dz = (-Math.sin(yaw) * jx + Math.cos(yaw) * jy) * speed;
        this.game.moveForgeCursor(dx, dz);
      }
      updateForgePanel(this);
    } else if (name === 'ghosts' || name === 'replay' || name === 'world') {
      // Live counters only when needed (ghost panel shows active count).
    }
  }

  // ---------------------------------------------------------------------------
  // Fade / flash / errors
  // ---------------------------------------------------------------------------

  setFade(opacity: number, color = '#000000'): void {
    this.fadeLayer.style.background = color;
    this.fadeLayer.style.opacity = String(Math.max(0, Math.min(1, opacity)));
  }

  flashReality(reality: RealityId): void {
    const colors: Record<RealityId, string> = { origin: '#f5f7fa', cyber: '#00e5ff', void: '#8b5cf6' };
    this.fadeLayer.style.background = `radial-gradient(circle at 50% 55%, ${colors[reality]}aa, ${colors[reality]}00 65%)`;
    this.fadeLayer.style.transition = 'none';
    this.fadeLayer.style.opacity = '0';
    // Force a reflow so the transition restarts reliably.
    void this.fadeLayer.offsetWidth;
    this.fadeLayer.style.transition = 'opacity 0.9s ease-out';
    this.fadeLayer.style.opacity = '1';
    window.setTimeout(() => {
      this.fadeLayer.style.transition = 'opacity 0.7s ease-in';
      this.fadeLayer.style.opacity = '0';
    }, 170);
  }

  showError(title: string, message: string, actions: { label: string; fn: () => void }[] = []): void {
    this.panelLayer.innerHTML = `
      <div class="modal-backdrop static">
        <div class="modal error-modal">
          <header><h2>${escapeHtml(title)}</h2></header>
          <div class="modal-body">
            <p>${escapeHtml(message)}</p>
            <div class="btn-row">
              ${actions.map((a, i) => `<button class="btn ${i === 0 ? 'primary' : ''}" data-err-act="${i}">${escapeHtml(a.label)}</button>`).join('')}
            </div>
          </div>
        </div>
      </div>`;
    $$('[data-err-act]', this.panelLayer).forEach((btn) => btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-err-act'));
      actions[idx]?.fn();
    }));
  }

  onResize(): void {
    this.game.resizeGarage();
  }

  toast(message: string, kind: 'info' | 'good' | 'warn' | 'error' = 'info', ms = 2600): void {
    domToast(message, { kind, ms });
  }

  updateTheatre(): void {
    if (this.openPanelName === 'theatre') updateTheatrePanel(this);
  }

  setTheatreBarVisible(visible: boolean): void {
    this.theatreBarHidden = !visible;
    const bar = this.panelLayer.querySelector('.theatre-bar') as HTMLElement | null;
    if (bar) bar.classList.toggle('hidden', !visible);
  }

  get joy(): typeof this.joyState {
    return this.joyState;
  }

  get currentDt(): number {
    return this.lastDt;
  }
}

function keyLabel(code: string): string {
  if (!code) return '—';
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '').replace('Space', 'Space');
}

function formatNum(v: number): string {
  if (Number.isInteger(v)) return String(v);
  const s = v.toFixed(2);
  return s.replace(/\.?0+$/, '');
}

function regionOf(x: number, z: number): RegionId {
  if (x < 0 && z < 0) return 'city';
  if (x >= 0 && z < 0) return 'desert';
  if (x < 0 && z >= 0) return 'mountain';
  return 'sky';
}

export { formatDuration, REALITY_INFO, WORLD_HALF, htmlToElement };
