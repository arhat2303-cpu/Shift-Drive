// SHIFT DRIVE main game orchestrator: owns all systems and the frame loop.
import * as THREE from 'three';
import { PhysicsWorld } from '../physics/physics';
import { buildTerrain, type TerrainBuild } from '../world/terrain';
import { RoadSystem } from '../world/roads';
import { ChunkManager } from '../world/chunks';
import {
  GARAGE_LOCATIONS, LANDMARKS, REGIONS, SPAWN, WORLD_HALF, groundHeight, regionAt, type RegionId,
} from '../world/worldConfig';
import {
  DEFAULT_WORLD_SETTINGS, WORLD_PRESETS, validateWorldSettings, type RealityId, type WorldPreset, type WorldSettings,
} from '../world/worldSettings';
import { Environment } from '../rendering/environment';
import { QUALITY_PRESETS, recommendQuality, type QualityId, type QualitySettings } from '../rendering/quality';
import { CameraRig, type CameraMode } from '../rendering/cameraRig';
import { VehicleController } from '../vehicles/vehiclePhysics';
import { buildVehicleVisual } from '../vehicles/vehicleModel';
import { VEHICLES, getSpec, type VehicleConfig, type VehicleId } from '../vehicles/vehicleData';
import { InputManager, type Action } from '../controls/input';
import { AudioSystem } from '../audio/audio';
import { RealityManager, mixFor, validateMix, type RealityMix } from '../reality/reality';
import { TrafficSystem } from '../traffic/traffic';
import {
  GhostManager, Recorder, ReplayPlayer, loadRecordings, saveRecordings, validateRecording,
  type Recording, type TheatreCamera,
} from '../replay/recorder';
import { RoadForge, validateCustomWorld, OBJECT_LIBRARY } from '../construction/roadforge';
import { GaragePreview } from '../garage/garage';
import { CurrencyService, decorCost, decorShopId, SHOP_ITEMS } from '../currency/currency';
import {
  SAVE_VERSION, defaultGameState, defaultPlayerState, defaultSettings, loadCustomWorld, loadGameState, loadSnapshots,
  saveCustomWorld, saveGameState, saveSnapshots, validateConfig, validateImportedSave, validateSnapshot,
  type GameState, type PlayerState, type SettingsState, type WorldSnapshot,
} from '../storage/save';
import { idbSet, lsSet } from '../utilities/storage';
import { clamp, createRng, damp, hashString, lerp } from '../utilities/math';
import { makeUuidLike } from '../utilities/helpers';
import { UI, type PanelName } from '../ui/ui';
import type { HudAction } from '../ui/hud';

export type GameMode = 'landing' | 'play' | 'paused' | 'garage' | 'roadforge' | 'photo' | 'theatre';

export interface PhotoState {
  preset: string;
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
  fov: number;
  roll: number;
  dof: boolean;
  hideHud: boolean;
  hideGhosts: boolean;
}

export const PHOTO_PRESETS: Record<string, { name: string; values: Partial<PhotoState> }> = {
  natural: { name: 'Natural', values: { exposure: 1, contrast: 1, saturation: 1, temperature: 0, dof: false } },
  neon: { name: 'Neon Cinema', values: { exposure: 1.05, contrast: 1.28, saturation: 1.4, temperature: -0.4, dof: true } },
  vintage: { name: 'Vintage Roadtrip', values: { exposure: 1.02, contrast: 0.94, saturation: 0.78, temperature: 0.6, dof: false } },
  desert: { name: 'Desert Film', values: { exposure: 1.08, contrast: 1.12, saturation: 0.96, temperature: 0.62, dof: true } },
  cosmic: { name: 'Cosmic', values: { exposure: 1.12, contrast: 1.22, saturation: 1.3, temperature: -0.62, dof: true } },
  mono: { name: 'Monochrome', values: { exposure: 1.0, contrast: 1.22, saturation: 0, temperature: 0, dof: false } },
};

export function photoFilterCss(p: PhotoState): string {
  const parts: string[] = [];
  const bright = 1 + (p.exposure - 1) * 1.6;
  parts.push(`brightness(${bright.toFixed(3)})`);
  parts.push(`contrast(${p.contrast.toFixed(3)})`);
  parts.push(`saturate(${p.saturation.toFixed(3)})`);
  const temp = p.temperature;
  if (p.saturation > 0.02 && Math.abs(temp) > 0.02) {
    if (temp > 0) parts.push(`sepia(${(temp * 38).toFixed(1)}%)`);
    parts.push(`hue-rotate(${(temp * -16).toFixed(1)}deg)`);
  }
  if (p.dof) parts.push('blur(0.5px)');
  return parts.join(' ');
}

const FIXED_DT = 1 / 60;

export class Game {
  // Core
  renderer!: THREE.WebGLRenderer;
  scene!: THREE.Scene;
  rig!: CameraRig;
  physics!: PhysicsWorld;
  env!: Environment;
  roads!: RoadSystem;
  chunks!: ChunkManager;
  reality!: RealityManager;
  traffic!: TrafficSystem;
  ghosts!: GhostManager;
  recorder = new Recorder();
  replayPlayer!: ReplayPlayer;
  forge!: RoadForge;
  garage: GaragePreview | null = null;
  audio = new AudioSystem();
  input!: InputManager;
  currency = new CurrencyService();
  ui!: UI;
  terrain!: TerrainBuild;

  // State
  state: GameState = defaultGameState();
  settings: SettingsState;
  player: PlayerState;
  snapshots: WorldSnapshot[] = [];
  replays: Recording[] = [];
  playerCar!: VehicleController;
  draftConfig: VehicleConfig | null = null;
  quality: QualitySettings = QUALITY_PRESETS.medium;
  qualityId: QualityId = 'medium';
  recommendReason = '';

  // Runtime
  mode: GameMode = 'landing';
  ready = false;
  isTouch = false;
  fps = 60;
  fpsSmooth = 60;
  private stage: HTMLElement;
  private lastTime = 0;
  private acc = 0;
  private prevSpeed = 0;
  private lastDrive = { throttle: 0, steer: 0, handbrake: false };
  private playingBeforePanel = false;
  private landingOrbit = true;
  private landingYaw = 2.5;
  private pointerState: { id: number; x: number; y: number; moved: number } | null = null;
  private landingSpin = 0;
  private recordingTarget: 'ghost' | 'replay' | null = null;
  private replayCounter = 1;
  private minimapCache: import('../ui/hud').MinimapData = { roads: [], marks: [], buildings: [] };
  private minimapTimer = 0;
  private discoveryTimer = 0;
  private distanceAcc = 0;
  private autosaveTimer = 0;
  private frameCounter = 0;
  private frameTimes: number[] = [];
  private dynScale = 1;
  private dynTimer = 0;
  private lastRegion: RegionId = 'city';
  private wasNearGarage = false;
  private savedConfigCounter = 1;
  private theatreId: string | null = null;
  private theatreLoop = true;
  private theatreHideHud = false;
  private lastTheatreReality: RealityId = 'origin';
  private hudHidden = false;
  private photo: PhotoState = { preset: 'natural', exposure: 1, contrast: 1, saturation: 1, temperature: 0, fov: 55, roll: 0, dof: false, hideHud: true, hideGhosts: false };
  private fadeTimers: number[] = [];
  private errorShown = false;

  constructor(stage: HTMLElement, uiRoot: HTMLElement) {
    this.stage = stage;
    const saved = loadGameState();
    this.state = saved ?? defaultGameState();
    this.settings = this.state.settings;
    this.player = this.state.player;
    if (saved) {
      for (const id of VEHICLES.map((v) => v.id)) {
        if (!this.player.configs[id]) this.player.configs[id] = validateConfig(null, id);
      }
    } else {
      for (const id of VEHICLES.map((v) => v.id)) this.player.configs[id] = validateConfig(null, id);
    }
    this.currency.load(this.player.coins, this.player.totalEarned, this.player.unlocked);
    this.currency.hooks.onChange = (coins) => {
      this.player.coins = coins;
      this.player.totalEarned = this.currency.totalEarned;
    };
    this.ui = new UI(uiRoot, this);
    this.isTouch = typeof window !== 'undefined' && (('ontouchstart' in window) || navigator.maxTouchPoints > 0) && window.matchMedia('(pointer: coarse)').matches;
    this.installErrorHandlers();
  }

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------

  async init(onProgress: (pct: number, label: string) => void): Promise<void> {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#1a2744', 0.0006);

    onProgress(4, 'Starting 3D renderer');
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false });
    if (!renderer.getContext()) throw new Error('WebGL is not available on this device.');
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;
    this.stage.appendChild(renderer.domElement);
    renderer.domElement.id = 'game-canvas';
    renderer.domElement.setAttribute('tabindex', '0');
    renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.ui.showError('Graphics context lost', 'The browser reset the 3D context. Your progress is saved. Reload the page to continue.', [{ label: 'Reload', fn: () => location.reload() }]);
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.ui.toast('Graphics context restored.', 'good');
    });

    this.rig = new CameraRig(window.innerWidth / Math.max(1, window.innerHeight));
    this.rig.settings = this.settings.camera;

    onProgress(8, 'Starting physics engine');
    this.physics = await PhysicsWorld.create(-this.settings.world.gravity);

    onProgress(20, 'Building terrain');
    this.terrain = buildTerrain(this.physics);
    this.scene.add(this.terrain.mesh, this.terrain.water);

    onProgress(36, 'Laying the road network');
    this.roads = new RoadSystem(this.physics);
    this.roads.build();
    this.scene.add(this.roads.group);

    onProgress(50, 'Generating world chunks');
    this.chunks = new ChunkManager(this.physics, this.roads);
    this.scene.add(this.chunks.group, this.chunks.featureGroup);

    onProgress(58, 'Preparing realities');
    this.reality = new RealityManager();
    this.scene.add(this.reality.group);

    this.env = new Environment(this.scene, this.settings.world);
    this.env.applyQuality(QUALITY_PRESETS.medium);

    onProgress(66, 'Assembling vehicles');
    this.playerCar = this.spawnPlayerCar();
    this.traffic = new TrafficSystem(this.roads);
    this.scene.add(this.traffic.group);
    this.ghosts = new GhostManager();
    this.scene.add(this.ghosts.group);
    this.replayPlayer = new ReplayPlayer();
    this.scene.add(this.replayPlayer.group);

    onProgress(76, 'Loading ROADFORGE data');
    this.forge = new RoadForge(this.physics, this.roads, {
      onChange: () => this.onForgeChanged(),
      onMessage: (m) => this.ui.toast(m, 'info'),
    });
    this.scene.add(this.forge.group, this.forge.preview);
    const customWorld = await loadCustomWorld();
    if (customWorld && (customWorld.roads.length || customWorld.objects.length)) {
      this.forge.loadData(customWorld);
    }
    this.snapshots = await loadSnapshots();

    onProgress(86, 'Loading ghost traffic and replays');
    await this.ghosts.load();
    this.replays = await loadRecordings('replay');

    onProgress(92, 'Starting input and audio');
    this.input = new InputManager(this.stage);
    this.ui.hud.input = this.input;
    this.input.remap = this.settings.controls;
    this.input.onAction((a) => this.handleAction(a));
    this.audio.setSettings(this.settings.audio);
    this.bindPointerEvents();
    window.addEventListener('resize', () => this.handleResize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.handleResize(), 250));

    onProgress(96, 'Applying settings');
    this.applyQuality(false);
    this.applyRealityVisuals();
    this.applyCameraAndControls();
    this.handleResize();
    this.rig.snap();

    // Apply saved position.
    this.placePlayerAtSaved();
    this.setupLandingShowcase();
    this.mode = 'landing';
    this.ui.setHudVisible(false);
    this.ui.showLanding(true);
    this.ui.renderLanding();
    this.ready = true;

    onProgress(100, 'Ready');
    this.lastTime = performance.now();
    requestAnimationFrame(this.loop);
  }

  private installErrorHandlers(): void {
    window.addEventListener('error', (e) => {
      // Runtime errors are reported once so the player is never left with a silent blank screen.
      if (!this.errorShown && this.ready) {
        this.errorShown = true;
        this.ui.toast(`Runtime error: ${e.message}`, 'error');
        setTimeout(() => (this.errorShown = false), 4000);
      }
    });
    window.addEventListener('unhandledrejection', (e) => {
      const msg = e.reason && e.reason.message ? String(e.reason.message) : String(e.reason);
      if (!this.errorShown) {
        this.errorShown = true;
        this.ui.toast(`Unexpected error: ${msg}`, 'error');
        setTimeout(() => (this.errorShown = false), 4000);
      }
    });
  }

  /** Public hook used by main.ts when initialization fails. */
  fatalError(title: string, message: string): void {
    this.ui.showError(title, message, [
      { label: 'Safe reset & reload', fn: () => { try { localStorage.clear(); } catch { /* ignore */ } location.reload(); } },
      { label: 'Reload', fn: () => location.reload() },
    ]);
  }

  // ---------------------------------------------------------------------------
  // Player vehicle
  // ---------------------------------------------------------------------------

  private spawnPlayerCar(): VehicleController {
    const id = this.player.vehicle;
    const cfg = this.player.configs[id] ??= validateConfig(null, id);
    const spec = getSpec(id);
    const pos = this.player.hasSave ? this.player.pos : { x: SPAWN.x, y: groundHeight(SPAWN.x, SPAWN.z) + 0.4, z: SPAWN.z, yaw: SPAWN.yaw };
    if (!this.player.hasSave) {
      // Make sure the spawn point sits on the arterial road surface.
      const ground = this.physics.groundBelow(pos.x, pos.y + 8, pos.z, 40);
      if (ground) pos.y = ground.point.y + 0.05;
    }
    const visual = buildVehicleVisual(spec, cfg);
    this.scene.add(visual.root);
    const car = new VehicleController(this.physics, spec, cfg, visual, pos);
    car.setReality(this.settings.reality.current);
    return car;
  }

  private placePlayerAtSaved(): void {
    const p = this.player.hasSave ? this.player.pos : { x: SPAWN.x, y: groundHeight(SPAWN.x, SPAWN.z) + 0.4, z: SPAWN.z, yaw: SPAWN.yaw };
    let y = p.y;
    if (!this.player.hasSave) {
      const g = this.physics.groundBelow(p.x, p.y + 8, p.z, 60);
      y = g ? g.point.y : y;
    }
    this.playerCar.setPosition(p.x, y, p.z, p.yaw);
    // Record the initial reality state.
    this.reality.setReality(this.settings.reality.current);
    this.applyRealityVisuals();
  }

  /** Rebuild the visible car after customization or a vehicle switch. */
  rebuildPlayerCar(preserveState = true): void {
    const car = this.playerCar;
    const id = this.player.vehicle;
    const cfg = this.player.configs[id] ??= validateConfig(null, id);
    const spec = getSpec(id);
    const pos = car.groundPosition;
    const yaw = car.yaw;
    const vel = car.body.linvel();
    const ang = car.body.angvel();
    const visual = buildVehicleVisual(spec, cfg);
    this.scene.add(visual.root);
    car.dispose();
    const fresh = new VehicleController(this.physics, spec, cfg, visual, { x: pos.x, y: pos.y, z: pos.z, yaw });
    fresh.body.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
    fresh.body.setAngvel({ x: 0, y: ang.y, z: 0 }, true);
    fresh.yaw = yaw;
    fresh.setReality(this.settings.reality.current);
    this.playerCar = fresh;
    if (!preserveState) this.rig.snap();
  }

  /** Rebuild the visual only (customization live update, no physics reset). */
  applyCarVisual(cfg: VehicleConfig): void {
    const car = this.playerCar;
    const spec = getSpec(this.player.vehicle);
    const visual = buildVehicleVisual(spec, cfg);
    this.scene.add(visual.root);
    car.setVisual(visual, cfg);
    car.setReality(this.settings.reality.current);
    // Re-apply size-dependent body collider mass is unchanged; wheel size affects visuals only.
  }

  resetVehicle(): void {
    const car = this.playerCar;
    const p = car.groundPosition;
    // Prefer a nearby road point at a similar height.
    const spot = this.roads.findSafeSpot(p.x, p.z, car.position.y);
    if (spot && Math.hypot(spot.x - p.x, spot.z - p.z) < 220) {
      car.setPosition(spot.x, spot.y - 0.3, spot.z, spot.yaw);
    } else {
      const g = this.physics.groundBelow(p.x, car.position.y + 30, p.z, 400);
      car.setPosition(p.x, g ? g.point.y + 0.1 : p.y + 1, p.z, car.yaw);
    }
    this.rig.snap();
    this.ui.toast('Vehicle reset to the nearest road.', 'info');
  }

  // ---------------------------------------------------------------------------
  // Settings application
  // ---------------------------------------------------------------------------

  applyQuality(showToast = true): void {
    const prefs = this.settings.graphics;
    let qid: QualityId;
    if (prefs.quality === 'auto') {
      const nav = navigator as Navigator & { deviceMemory?: number };
      const rec = recommendQuality({
        ua: navigator.userAgent, cores: navigator.hardwareConcurrency || 4, memoryGb: nav.deviceMemory,
        touch: this.isTouch, screenPixels: window.screen.width * window.screen.height,
      });
      qid = rec.quality;
      this.recommendReason = rec.reason;
    } else {
      qid = prefs.quality;
      this.recommendReason = 'Manually selected.';
    }
    this.qualityId = qid;
    this.quality = QUALITY_PRESETS[qid];
    this.dynScale = 1;
    this.applyRendererSize();
    this.env.applyQuality(this.quality);
    this.traffic.configure(this.quality.trafficMax);
    this.ghosts.setMaxVisible(this.quality.ghostMax);
    this.traffic.setReality(this.reality.architecture);
    this.traffic.setNightGlow(this.env.night);
    if (showToast) this.ui.toast(`Graphics preset: ${this.quality.label}`, 'info');
  }

  private applyRendererSize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio) * this.dynScale;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.rig?.resize(w / Math.max(1, h));
  }

  applyAudio(): void {
    this.audio.setSettings(this.settings.audio);
  }

  applyCameraAndControls(): void {
    this.rig.settings = this.settings.camera;
    this.rig.camera.fov = this.settings.camera.fov;
    this.rig.camera.updateProjectionMatrix();
    this.input.remap = this.settings.controls;
    this.ui.hud.setTouch(this.isTouch, this.settings.controls.steeringStyle);
    this.ui.hud.setControlStyle(this.settings.controls.controlSize, this.settings.controls.controlOpacity);
  }

  /** Push WorldSettings changes to all systems. */
  applyWorld(): void {
    const w = this.settings.world;
    this.env.settings = w;
    this.physics.setGravity(-w.gravity);
    this.ghosts.setSettings({ ...this.settings.ghosts, density: clamp(this.settings.ghosts.density * w.ghostDensity, 0, 1) });
  }

  applyGhostSettings(): void {
    const w = this.settings.world;
    this.ghosts.setSettings({ ...this.settings.ghosts, density: clamp(this.settings.ghosts.density * w.ghostDensity, 0, 1) });
  }

  setWorld(patch: Partial<WorldSettings>): void {
    this.settings.world = validateWorldSettings({ ...this.settings.world, ...patch });
    this.applyWorld();
  }

  applyWorldPreset(preset: WorldPreset): void {
    this.settings.world = validateWorldSettings({ ...this.settings.world, ...preset.settings });
    this.applyWorld();
    if (preset.reality) this.setReality(preset.reality, true);
    this.saveSettings();
    this.ui.refresh();
  }

  saveSettings(): void {
    this.state.settings = this.settings;
    this.autosaveNow(false);
  }

  // ---------------------------------------------------------------------------
  // Reality
  // ---------------------------------------------------------------------------

  /** Switch reality with geometry validation. Returns true when the switch happened. */
  setReality(reality: RealityId, silent = false): boolean {
    if (this.mode === 'landing' || this.mode === 'garage') {
      this.settings.reality.current = reality;
      this.settings.reality.mix = mixFor(reality);
      this.reality.setReality(reality);
      this.applyRealityVisuals();
      this.playerCar.setReality(reality);
      if (!silent) this.ui.toast(`Reality preview: ${reality.toUpperCase()}`, 'info');
      this.saveSettings();
      return true;
    }
    const car = this.playerCar;
    const p = car.groundPosition;
    // Validate that the destination has ground below (the car must not end up in empty space).
    const ground = this.physics.groundBelow(p.x, p.y + 6, p.z, 60, null);
    if (!ground) {
      const spot = this.roads.findSafeSpot(p.x, p.z, car.position.y);
      if (spot && Math.hypot(spot.x - p.x, spot.z - p.z) < 400) {
        car.setPosition(spot.x, spot.y, spot.z, spot.yaw);
        this.rig.snap();
        this.ui.toast('Switch point was obstructed. Moved to the nearest safe road.', 'warn');
      } else {
        this.ui.toast('Reality switch blocked: no valid ground near your position.', 'error');
        return false;
      }
    }
    // Check the player is not inside a building collider at the destination (rare, but possible after edits).
    const inside = this.physics.raycast(new THREE.Vector3(p.x, car.position.y + 4, p.z), new THREE.Vector3(0, -1, 0), 12, car.collider);
    if (inside && inside.meta?.kind === 'building' && inside.dist < 3) {
      const spot = this.roads.findSafeSpot(p.x, p.z, car.position.y);
      if (spot) {
        car.setPosition(spot.x, spot.y, spot.z, spot.yaw);
        this.rig.snap();
      }
    }
    this.settings.reality.current = reality;
    this.settings.reality.mix = mixFor(reality);
    this.reality.setReality(reality);
    this.applyRealityVisuals();
    const info = this.reality.current;
    this.audio.playRealityTransition(reality);
    this.ui.flashReality(reality);
    if (!silent) {
      const names: Record<RealityId, string> = { origin: 'ORIGIN', cyber: 'CYBER', void: 'VOID' };
      const extra = reality === 'cyber' ? ' Holo-skyways are now open.' : reality === 'void' ? ' Gravity is reduced. Void paths are open.' : '';
      this.ui.toast(`Reality shifted: ${names[info]}.${extra}`, 'good');
    }
    this.saveSettings();
    this.ui.refresh();
    return true;
  }

  cycleReality(dir: number): void {
    const order: RealityId[] = ['origin', 'cyber', 'void'];
    const i = order.indexOf(this.settings.reality.current);
    this.setReality(order[(i + dir + order.length) % order.length]);
  }

  setMix(mix: RealityMix, silent = false): void {
    this.settings.reality.mix = validateMix(mix);
    this.settings.reality.current = this.settings.reality.mix.sky;
    this.reality.setMix(this.settings.reality.mix);
    this.applyRealityVisuals();
    this.playerCar.setReality(this.reality.architecture);
    this.saveSettings();
    if (!silent) {
      this.audio.playRealityTransition(this.settings.reality.mix.sky);
      this.ui.flashReality(this.settings.reality.mix.sky);
      this.ui.toast('Reality mix applied.', 'good');
    }
    this.ui.refresh();
  }

  /** Apply architecture/roads/traffic visuals from the current reality (or mix). */
  applyRealityVisuals(): void {
    const arch = this.reality.architecture;
    this.chunks.setReality(arch);
    this.chunks.setNightFactor(this.env?.night ?? 0);
    this.roads.setReality(arch);
    this.traffic.setReality(arch);
    if (this.playerCar) this.playerCar.setReality(arch);
    if (this.env) this.env.settings = this.settings.world;
  }

  saveMixPreset(name: string): void {
    const mix = this.settings.reality.mix;
    const preset = { id: makeUuidLike('mix'), name: name.slice(0, 40) || 'My Mix', mix: { ...mix } };
    this.settings.reality.customPresets.push(preset);
    this.saveSettings();
    this.ui.toast(`Saved mixer preset "${preset.name}".`, 'good');
    this.ui.refresh();
  }

  deleteMixPreset(id: string): void {
    this.settings.reality.customPresets = this.settings.reality.customPresets.filter((p) => p.id !== id);
    this.saveSettings();
    this.ui.refresh();
  }

  // ---------------------------------------------------------------------------
  // Modes and panels
  // ---------------------------------------------------------------------------

  private enterPlay(): void {
    this.mode = 'play';
    this.ui.showLanding(false);
    this.hudHidden = false;
    this.ui.setHudVisible(true);
    this.input.drivingEnabled = true;
    this.input.resetKeys();
    this.player.hasSave = true;
    this.playerCar.setPosition(...this.playerCarWorldPostitionArray());
    this.rig.settings.mode = this.settings.camera.mode === 'free' ? 'chase' : this.settings.camera.mode;
    this.rig.snap();
    this.audio.init();
    this.ui.toast(this.player.hasSave ? 'Drive free. No races, no pressure.' : 'Welcome to SHIFT DRIVE.', 'good', 2200);
  }

  private playerCarWorldPostitionArray(): [number, number, number, number] {
    const p = this.playerCar.groundPosition;
    return [p.x, p.y, p.z, this.playerCar.yaw];
  }

  startDriving(): void {
    this.audio.init();
    this.ui.showLanding(false);
    if (!this.player.hasSave) {
      // Fresh start at the city spawn.
      const g = this.physics.groundBelow(SPAWN.x, groundHeight(SPAWN.x, SPAWN.z) + 6, SPAWN.z, 30);
      this.playerCar.setPosition(SPAWN.x, g ? g.point.y + 0.05 : 0.3, SPAWN.z, SPAWN.yaw);
      this.player.hasSave = true;
    }
    this.mode = 'play';
    this.hudHidden = false;
    this.ui.setHudVisible(true);
    this.input.drivingEnabled = true;
    this.input.resetKeys();
    this.rig.settings.mode = this.settings.camera.mode === 'free' ? 'chase' : this.settings.camera.mode;
    this.rig.snap();
    this.autosaveNow(false);
    this.ui.toast('Drive free. No races, no pressure.', 'good', 2200);
  }

  continueGame(): void {
    this.startDriving();
  }

  backToLanding(): void {
    this.saveAll();
    this.closePanelInternal();
    this.exitPhoto(true);
    this.exitRoadforge(true);
    this.exitTheatre(true);
    this.mode = 'landing';
    this.ui.setHudVisible(false);
    this.ui.showLanding(true);
    this.setupLandingShowcase();
    this.ui.renderLanding();
  }

  openPanel(name: PanelName): void {
    if (!this.ready) return;
    this.audio.init();
    this.audio.playUi('click');
    if (name === 'forge') {
      this.enterRoadforge();
      return;
    }
    if (name === 'photo') {
      this.enterPhoto();
      return;
    }
    if (name === 'theatre') {
      const id = this.theatreId ?? this.replays[this.replays.length - 1]?.id;
      if (id) this.openTheatre(id);
      else this.openPanel('replay');
      return;
    }
    if (this.ui.openPanelName === name) return;
    this.closePanelInternal();
    this.playingBeforePanel = this.mode === 'play';
    if (this.mode === 'play') this.mode = 'paused';
    this.input.drivingEnabled = false;
    this.input.resetKeys();
    this.ui.showPanel(name);
    this.ui.setHudVisible(false);
    if (name === 'garage') {
      this.mode = 'garage';
      const id = this.player.vehicle;
      this.player.configs[id] ??= validateConfig(null, id);
      this.draftConfig = { ...this.player.configs[id], vehicleId: id };
      this.openGaragePreview();
    }
    this.autosaveNow(false);
  }

  /** Close the current panel / mode overlay and return to the previous state. */
  closePanel(): void {
    this.audio.playUi('back');
    if (this.ui.openPanelName === 'theatre' || this.mode === 'theatre') {
      this.exitTheatre();
      return;
    }
    if (this.mode === 'roadforge') {
      this.exitRoadforge();
      return;
    }
    if (this.mode === 'photo') {
      this.exitPhoto();
      return;
    }
    const wasGarage = this.ui.openPanelName === 'garage' || this.mode === 'garage';
    if (wasGarage) this.closeGaragePreview(true);
    this.closePanelInternal();
    if (this.playingBeforePanel) {
      this.mode = 'play';
      this.ui.setHudVisible(!this.hudHidden);
      this.input.drivingEnabled = true;
      this.rig.snap();
    } else {
      this.mode = 'landing';
      this.ui.setHudVisible(false);
      this.ui.showLanding(true);
      this.ui.renderLanding();
      this.setupLandingShowcase();
    }
    this.input.resetKeys();
    this.autosaveNow(false);
  }

  private closePanelInternal(): void {
    this.ui.hidePanel();
    this.forge?.deactivate();
  }

  togglePause(): void {
    if (this.mode === 'play') {
      this.openPanel('pause');
    } else if (this.ui.openPanelName) {
      // In pause chain we only close if a "returnable" panel is open.
      if (this.mode === 'paused' || this.mode === 'garage') this.closePanel();
    }
  }

  // ---------------------------------------------------------------------------
  // Landing showcase
  // ---------------------------------------------------------------------------

  private setupLandingShowcase(): void {
    // Park the car at a clean showcase spot in Neon City and orbit it with the free camera.
    const spot = this.roads.findSafeSpot(-500, -560, 0.5) ?? { x: SPAWN.x, y: 0.4, z: SPAWN.z, yaw: 0 };
    this.playerCar.setPosition(spot.x, spot.y, spot.z, 0.6);
    this.landingYaw = 2.45;
    const target = this.playerCar.groundPosition.clone().add(new THREE.Vector3(0, 1.0, 0));
    this.rig.enterFree(target, this.landingYaw, 0.16, 9.2);
    this.rig.freeFov = 46;
    this.playerCar.setReality(this.reality.architecture);
  }

  // ---------------------------------------------------------------------------
  // Garage (Vehicle Lab)
  // ---------------------------------------------------------------------------

  private openGaragePreview(): void {
    const canvas = document.getElementById('garage-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    try {
      this.closeGaragePreview(false);
      this.garage = new GaragePreview(canvas);
      this.garage.setTheme(this.player.garageTheme);
      if (this.draftConfig) this.garage.setVehicle(getSpec(this.draftConfig.vehicleId), this.draftConfig);
      this.resizeGarage();
    } catch {
      this.ui.toast('Could not start the 3D garage preview on this device.', 'warn');
      this.garage = null;
    }
  }

  resizeGarage(): void {
    if (!this.garage) return;
    const canvas = this.garage.renderer.domElement;
    const parent = canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    if (w > 0 && h > 0) this.garage.resize(w, h);
  }

  private closeGaragePreview(commit: boolean): void {
    if (this.draftConfig) {
      const id = this.draftConfig.vehicleId;
      if (commit) {
        this.player.configs[id] = { ...this.draftConfig };
        if (this.player.vehicle === id) {
          this.applyCarVisual(this.player.configs[id]);
        }
      }
    }
    if (this.garage) {
      this.garage.dispose();
      this.garage = null;
    }
  }

  garageSelectVehicle(id: VehicleId): void {
    this.player.configs[id] ??= validateConfig(null, id);
    this.draftConfig = { ...this.player.configs[id], vehicleId: id };
    if (this.garage) this.garage.setVehicle(getSpec(id), this.draftConfig);
    this.ui.refresh();
  }

  /** Live edit of the draft configuration. Applies to preview and to the car if it is equipped. */
  garageUpdate(patch: Partial<VehicleConfig>): void {
    if (!this.draftConfig) return;
    this.draftConfig = { ...this.draftConfig, ...patch };
    const id = this.draftConfig.vehicleId;
    this.player.configs[id] = { ...this.draftConfig };
    if (this.garage) this.garage.setVehicle(getSpec(id), this.draftConfig);
    if (this.player.vehicle === id && this.replayPlayer && this.ready) {
      this.applyCarVisual(this.player.configs[id]);
    }
  }

  garageEquip(id?: VehicleId): void {
    const target = id ?? this.draftConfig?.vehicleId ?? this.player.vehicle;
    if (this.draftConfig) this.player.configs[this.draftConfig.vehicleId] = { ...this.draftConfig };
    const changed = this.player.vehicle !== target;
    this.player.vehicle = target;
    if (changed) {
      this.rebuildPlayerCar();
    } else {
      this.applyCarVisual(this.player.configs[target]);
    }
    this.saveAll();
    this.ui.toast(`${getSpec(target).name} is ready to drive.`, 'good');
    this.closePanel();
  }

  garageSaveDraftConfig(name: string): void {
    if (!this.draftConfig) return;
    const saved = { id: makeUuidLike('cfg'), name: name.slice(0, 40) || `Config ${this.savedConfigCounter++}`, config: { ...this.draftConfig } };
    this.player.savedConfigs.push(saved);
    if (this.player.savedConfigs.length > 30) this.player.savedConfigs.shift();
    this.saveSettings();
    this.ui.toast(`Saved configuration "${saved.name}".`, 'good');
    this.ui.refresh();
  }

  garageLoadSavedConfig(id: string): void {
    const saved = this.player.savedConfigs.find((s) => s.id === id);
    if (!saved) return;
    this.garageSelectVehicle(saved.config.vehicleId);
    this.garageUpdate({ ...saved.config });
    this.ui.toast(`Loaded configuration "${saved.name}".`, 'good');
  }

  garageDeleteSavedConfig(id: string): void {
    this.player.savedConfigs = this.player.savedConfigs.filter((s) => s.id !== id);
    this.saveSettings();
    this.ui.refresh();
  }

  garageRenameSavedConfig(id: string, name: string): void {
    const saved = this.player.savedConfigs.find((s) => s.id === id);
    if (saved) saved.name = name.slice(0, 40) || saved.name;
    this.saveSettings();
    this.ui.refresh();
  }

  garageDuplicateDraft(): void {
    if (!this.draftConfig) return;
    this.garageSaveDraftConfig(`${this.draftConfig.name} Copy`);
  }

  garageResetDraft(): void {
    if (!this.draftConfig) return;
    const id = this.draftConfig.vehicleId;
    this.draftConfig = { ...validateConfig(null, id) };
    this.player.configs[id] = { ...this.draftConfig };
    if (this.garage) this.garage.setVehicle(getSpec(id), this.draftConfig);
    if (this.player.vehicle === id) this.applyCarVisual(this.player.configs[id]);
    this.ui.toast('Appearance restored to default.', 'info');
    this.ui.refresh();
  }

  garageSetTheme(themeId: string): void {
    this.player.garageTheme = themeId;
    this.garage?.setTheme(themeId);
    this.saveSettings();
    this.ui.refresh();
  }

  buyItem(itemId: string): boolean {
    const ok = this.currency.buy(itemId);
    if (ok) {
      this.player.unlocked = this.currency.listUnlocked();
      this.player.coins = this.currency.coins;
      this.audio.playUi('coin');
      this.ui.toast('Unlocked!', 'good');
      this.saveSettings();
      this.ui.refresh();
    } else {
      this.audio.playUi('error');
      this.ui.refresh();
    }
    return ok;
  }

  /** Whether the player can use a shop-gated cosmetic. */
  hasShopAccess(type: 'paint' | 'finish' | 'wheel' | 'underglow' | 'decor', ref: string, cost: number): boolean {
    return this.currency.hasAccess(`${type}:${ref}`, cost);
  }

  // ---------------------------------------------------------------------------
  // ROADFORGE
  // ---------------------------------------------------------------------------

  private enterRoadforge(): void {
    if (this.mode === 'roadforge') return;
    this.playingBeforePanel = this.mode === 'play' || this.mode === 'paused';
    this.input.drivingEnabled = false;
    this.mode = 'roadforge';
    this.ui.setHudVisible(false);
    const p = this.playerCar.groundPosition;
    const yaw = this.playerCar.yaw;
    const aheadX = p.x + Math.sin(yaw) * 14;
    const aheadZ = p.z + Math.cos(yaw) * 14;
    const hit = this.physics.groundBelow(aheadX, this.physics.groundBelow(p.x, p.y + 20, p.z, 60)?.point.y ?? p.y + 5, aheadZ, 200);
    const y = hit ? hit.point.y : p.y;
    this.forge.activate(aheadX, y, aheadZ, yaw);
    this.forge.updatePreview();
    this.rig.enterFree(new THREE.Vector3(aheadX, y + 1, aheadZ), yaw + Math.PI, 0.62, 46);
    this.rig.freeFov = 58;
    this.ui.showPanel('forge');
    this.ui.toast('ROADFORGE active. Drag to move the cursor, then PLACE.', 'info', 3200);
  }

  exitRoadforge(silent = false): void {
    if (this.mode !== 'roadforge') return;
    this.forge.deactivate();
    this.saveCustomWorldNow(false);
    this.ui.hidePanel();
    this.rig.resetOrbit();
    this.rig.settings.mode = this.settings.camera.mode === 'free' ? 'chase' : this.settings.camera.mode;
    this.rig.snap();
    this.mode = this.playingBeforePanel ? 'play' : 'landing';
    if (this.mode === 'play') {
      this.input.drivingEnabled = true;
      this.ui.setHudVisible(!this.hudHidden);
      if (!silent) this.ui.toast('Back in the driver seat. Your roads are live.', 'good');
    } else {
      this.ui.showLanding(true);
      this.setupLandingShowcase();
    }
  }

  private onForgeChanged(): void {
    // AI traffic uses the updated network; the world is saved on exit and autosave.
    this.traffic.configure(this.quality.trafficMax);
    this.scheduleForgeSave();
  }

  private forgeSaveTimer: number | null = null;

  private scheduleForgeSave(): void {
    if (this.forgeSaveTimer !== null) window.clearTimeout(this.forgeSaveTimer);
    this.forgeSaveTimer = window.setTimeout(() => {
      this.forgeSaveTimer = null;
      void saveCustomWorld(this.forge.exportData());
    }, 800);
  }

  saveCustomWorldNow(showToast = true): void {
    void saveCustomWorld(this.forge.exportData());
    if (showToast) this.ui.toast('ROADFORGE world saved on this device.', 'good');
  }

  loadCustomWorldAgain(): void {
    void loadCustomWorld().then((data) => {
      if (data) this.forge.loadData(data);
    });
  }

  importWorld(raw: unknown): boolean {
    if (!raw || typeof raw !== 'object') return false;
    const data = validateCustomWorld((raw as Record<string, unknown>).data ?? raw);
    if (!data.roads.length && !data.objects.length) return false;
    this.forge.loadData(data);
    this.saveCustomWorldNow(false);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Recording, ghosts and theatre
  // ---------------------------------------------------------------------------

  toggleRecording(target: 'ghost' | 'replay' = 'replay'): void {
    if (this.recorder.recording) {
      this.stopRecording();
    } else {
      this.startRecording(target);
    }
  }

  startRecording(target: 'ghost' | 'replay'): void {
    if (this.mode !== 'play') return;
    this.recordingTarget = target;
    this.recorder.start(this.playerCar, performance.now() / 1000, this.settings.reality.current);
    this.audio.playUi('confirm');
    this.ui.toast(target === 'ghost' ? 'Recording ghost journey…' : 'Recording journey for Replay Theatre…', 'info');
  }

  stopRecording(): void {
    const target = this.recordingTarget ?? 'replay';
    const elapsed = this.recorder.elapsed;
    const name = target === 'ghost' ? `Ghost run ${this.ghosts.ghosts.length + 1}` : `Journey ${this.replayCounter++}`;
    const rec = this.recorder.stop(target, name);
    this.recordingTarget = null;
    if (!rec) {
      this.ui.toast('Recording too short. Drive a little longer, then stop.', 'warn');
      return;
    }
    if (target === 'ghost') {
      void this.ghosts.addRecording(rec).then(() => {
        this.syncGhostSettings();
        this.ui.toast(`Ghost saved: ${rec.name} (${elapsed.toFixed(1)}s).`, 'good');
        this.ui.refresh();
      });
    } else {
      this.replays.push({ ...rec, kind: 'replay' });
      if (this.replays.length > 12) this.replays.shift();
      void saveRecordings('replay', this.replays).then(() => {
        this.ui.toast(`Saved to Replay Theatre: ${rec.name}.`, 'good');
        this.ui.refresh();
      });
    }
  }

  private syncGhostSettings(): void {
    this.ghosts.setMaxVisible(this.quality.ghostMax);
    this.applyGhostSettings();
  }

  async deleteReplay(id: string): Promise<void> {
    this.replays = this.replays.filter((r) => r.id !== id);
    await saveRecordings('replay', this.replays);
    if (this.theatreId === id) this.exitTheatre();
    this.ui.refresh();
  }

  async renameReplay(id: string, name: string): Promise<void> {
    const r = this.replays.find((x) => x.id === id);
    if (r) r.name = name.slice(0, 60) || r.name;
    await saveRecordings('replay', this.replays);
    this.ui.refresh();
  }

  async saveReplayAsGhost(id: string): Promise<void> {
    const r = this.replays.find((x) => x.id === id);
    if (!r) return;
    await this.ghosts.addRecording({ ...r });
    this.syncGhostSettings();
    this.ui.toast('Journey added to Ghost Traffic.', 'good');
    this.ui.refresh();
  }

  async deleteGhost(id: string): Promise<void> {
    await this.ghosts.remove(id);
    this.ui.refresh();
  }

  async renameGhost(id: string, name: string): Promise<void> {
    await this.ghosts.rename(id, name);
    this.ui.refresh();
  }

  async clearGhosts(): Promise<void> {
    await this.ghosts.clear();
    this.ui.toast('All ghost recordings cleared.', 'info');
    this.ui.refresh();
  }

  async addGhostsFromImport(recs: Recording[]): Promise<number> {
    const n = await this.ghosts.importRecordings(recs);
    this.syncGhostSettings();
    this.ui.refresh();
    return n;
  }

  updateGhostSettings(patch: Partial<SettingsState['ghosts']>): void {
    this.settings.ghosts = { ...this.settings.ghosts, ...patch };
    this.applyGhostSettings();
    this.saveSettings();
  }

  openTheatre(id: string): void {
    const rec = this.replays.find((r) => r.id === id);
    if (!rec) {
      this.openPanel('replay');
      return;
    }
    this.closePanelInternal();
    this.playingBeforePanel = this.mode === 'play' || this.mode === 'paused' || this.mode === 'theatre';
    this.input.drivingEnabled = false;
    this.input.resetKeys();
    this.mode = 'theatre';
    this.theatreId = id;
    this.ui.setHudVisible(false);
    this.playerCar.visual.root.visible = false;
    this.replayPlayer.load(rec);
    this.replayPlayer.cameraPreset = 'chase';
    this.lastTheatreReality = realityAtSafe(rec, 0);
    this.applyTheatreReality(this.lastTheatreReality);
    const pose = this.replayPlayer.pose;
    const target = new THREE.Vector3(pose?.x ?? 0, (pose?.y ?? 1) + 0.4, pose?.z ?? 0);
    this.rig.enterFree(target, (pose?.yaw ?? 0) + Math.PI, 0.26, 9);
    this.rig.freeFov = 56;
    this.ui.showPanel('theatre');
  }

  exitTheatre(silent = false): void {
    if (this.mode !== 'theatre') return;
    this.replayPlayer.unload();
    this.playerCar.visual.root.visible = true;
    this.ui.hidePanel();
    // Restore the player's current reality visuals.
    this.reality.setMix(this.settings.reality.mix);
    this.applyRealityVisuals();
    this.rig.resetOrbit();
    this.rig.settings.mode = this.settings.camera.mode === 'free' ? 'chase' : this.settings.camera.mode;
    this.rig.snap();
    this.mode = this.playingBeforePanel ? 'play' : 'landing';
    if (this.mode === 'play') {
      this.input.drivingEnabled = true;
      this.ui.setHudVisible(!this.hudHidden);
      if (!silent) this.ui.toast('Replay closed.', 'info');
    } else {
      this.ui.showLanding(true);
      this.setupLandingShowcase();
    }
  }

  private applyTheatreReality(r: RealityId): void {
    this.chunks.setReality(r);
    this.roads.setReality(r);
    this.chunks.setNightFactor(this.env?.night ?? 0);
  }

  theatrePlayToggle(): void {
    if (this.mode !== 'theatre') return;
    this.replayPlayer.playing = !this.replayPlayer.playing;
    this.ui.updateTheatre();
  }

  theatreRestart(): void {
    this.replayPlayer.seek(0);
    this.ui.updateTheatre();
  }

  theatreSeek(t: number): void {
    this.replayPlayer.seek(t);
  }

  theatreSetSpeed(v: number): void {
    this.replayPlayer.speed = clamp(v, 0.1, 4);
  }

  theatreStep(dir: number): void {
    this.replayPlayer.stepFrame(dir);
    this.ui.updateTheatre();
  }

  theatreSetCamera(preset: TheatreCamera): void {
    this.replayPlayer.cameraPreset = preset;
    if (preset === 'free') {
      // Keep the current orbit, just stop overriding it.
    }
  }

  theatreCycleCamera(): void {
    const list: TheatreCamera[] = ['chase', 'side', 'top', 'cinematic', 'free'];
    const i = list.indexOf(this.replayPlayer.cameraPreset);
    this.theatreSetCamera(list[(i + 1) % list.length]);
    this.ui.toast(`Replay camera: ${this.replayPlayer.cameraPreset}`, 'info', 1400);
  }

  theatreSetLoop(loop: boolean): void {
    this.theatreLoop = loop;
  }

  theatreSetHideHud(hide: boolean): void {
    this.theatreHideHud = hide;
    this.ui.setTheatreBarVisible(!hide);
  }

  get recordingIsGhost(): boolean {
    return this.recorder.recording && this.recordingTarget === 'ghost';
  }

  get theatreLooping(): boolean {
    return this.theatreLoop;
  }

  get theatreHudHidden(): boolean {
    return this.theatreHideHud;
  }

  get currentTheatreId(): string | null {
    return this.theatreId;
  }

  // ---------------------------------------------------------------------------
  // Photo mode
  // ---------------------------------------------------------------------------

  enterPhoto(): void {
    if (this.mode === 'photo') return;
    this.playingBeforePanel = this.mode === 'play' || this.mode === 'paused';
    this.input.drivingEnabled = false;
    this.input.resetKeys();
    this.closePanelInternal();
    this.mode = 'photo';
    this.playerCar.visual.root.visible = true;
    const p = this.playerCar.groundPosition;
    const yaw = this.playerCar.yaw + Math.PI + 0.5;
    this.rig.enterFree(new THREE.Vector3(p.x, p.y + 1.0, p.z), yaw, 0.2, 9.5);
    this.photo.fov = this.settings.camera.fov;
    this.rig.freeFov = this.photo.fov;
    this.rig.freeRoll = this.photo.roll;
    this.rig.freeTarget.y = p.y + 1.0;
    this.ui.setHudVisible(false);
    this.applyPhotoVisuals();
    this.ui.showPanel('photo');
    this.ui.toast('Photo Mode. Drag to orbit, use the panel to adjust the shot.', 'info', 2600);
  }

  exitPhoto(silent = false): void {
    if (this.mode !== 'photo') return;
    this.finishPhotoVisuals();
    this.ui.hidePanel();
    this.rig.freeRoll = 0;
    this.rig.resetOrbit();
    this.rig.settings.mode = this.settings.camera.mode === 'free' ? 'chase' : this.settings.camera.mode;
    this.rig.snap();
    this.mode = this.playingBeforePanel ? 'play' : 'landing';
    if (this.mode === 'play') {
      this.input.drivingEnabled = true;
      this.ui.setHudVisible(!this.hudHidden);
      if (!silent) this.ui.toast('Photo Mode closed.', 'info');
    } else {
      this.ui.showLanding(true);
      this.setupLandingShowcase();
    }
  }

  applyPhotoVisuals(): void {
    const canvas = this.renderer?.domElement;
    if (canvas) canvas.style.filter = photoFilterCss(this.photo);
    this.rig.freeFov = this.photo.fov;
    this.rig.freeRoll = this.photo.roll;
    this.rig.freePitch = clamp(this.rig.freePitch, -1.3, 1.4);
    this.ghosts.group.visible = !this.photo.hideGhosts;
    this.traffic.group.visible = true;
  }

  private finishPhotoVisuals(): void {
    const canvas = this.renderer?.domElement;
    if (canvas) canvas.style.filter = '';
    this.ghosts.group.visible = true;
  }

  setPhoto(patch: Partial<PhotoState>): void {
    this.photo = { ...this.photo, ...patch };
    this.applyPhotoVisuals();
  }

  applyPhotoPreset(id: string): void {
    const preset = PHOTO_PRESETS[id];
    if (!preset) return;
    this.photo = { ...this.photo, ...preset.values, preset: id };
    this.applyPhotoVisuals();
    this.ui.refresh();
  }

  /** Capture the rendered frame (with the current colour grade) as a PNG download. */
  takePhotoScreenshot(): void {
    try {
      this.renderer.render(this.scene, this.rig.camera);
      const src = this.renderer.domElement;
      const out = document.createElement('canvas');
      out.width = src.width;
      out.height = src.height;
      const ctx = out.getContext('2d');
      if (!ctx) return;
      ctx.filter = photoFilterCss(this.photo);
      ctx.drawImage(src, 0, 0, out.width, out.height);
      ctx.filter = 'none';
      // Soft vignette to suggest depth of field when enabled.
      if (this.photo.dof) {
        const g = ctx.createRadialGradient(out.width / 2, out.height / 2, Math.min(out.width, out.height) * 0.3, out.width / 2, out.height / 2, Math.max(out.width, out.height) * 0.72);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,0.42)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, out.width, out.height);
      }
      const url = out.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `shift-drive-photo-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      this.ui.toast('Screenshot saved to your downloads.', 'good');
    } catch {
      this.ui.toast('Screenshot failed on this device.', 'error');
    }
  }

  get photoState(): PhotoState {
    return this.photo;
  }

  // ---------------------------------------------------------------------------
  // Snapshots
  // ---------------------------------------------------------------------------

  buildPlayerState(): PlayerState {
    const car = this.playerCar;
    const p = car.groundPosition;
    this.player.pos = { x: p.x, y: p.y, z: p.z, yaw: car.yaw };
    this.player.coins = this.currency.coins;
    this.player.unlocked = this.currency.listUnlocked();
    return JSON.parse(JSON.stringify(this.player)) as PlayerState;
  }

  async createSnapshot(name: string): Promise<void> {
    const snap: WorldSnapshot = {
      id: makeUuidLike('snap'),
      name: name.slice(0, 50) || `Snapshot ${this.snapshots.length + 1}`,
      createdAt: Date.now(),
      player: this.buildPlayerState(),
      world: { ...this.settings.world },
      reality: this.settings.reality.current,
      mix: { ...this.settings.reality.mix },
      customWorld: JSON.parse(JSON.stringify(this.forge.exportData())),
    };
    this.snapshots.push(snap);
    if (this.snapshots.length > 30) this.snapshots.shift();
    await saveSnapshots(this.snapshots);
    this.audio.playUi('confirm');
    this.ui.toast(`Snapshot "${snap.name}" created.`, 'good');
    this.ui.refresh();
  }

  async loadSnapshot(id: string): Promise<void> {
    const snap = this.snapshots.find((s) => s.id === id);
    if (!snap) return;
    // Apply player state.
    this.player = JSON.parse(JSON.stringify(snap.player)) as PlayerState;
    for (const vid of VEHICLES.map((v) => v.id)) {
      if (!this.player.configs[vid]) this.player.configs[vid] = validateConfig(null, vid);
    }
    this.player.hasSave = true;
    this.currency.load(this.player.coins, this.player.totalEarned, this.player.unlocked);
    this.state.player = this.player;
    // Apply world and reality.
    this.settings.world = validateWorldSettings(snap.world);
    this.applyWorld();
    this.settings.reality.current = snap.reality;
    this.settings.reality.mix = validateMix(snap.mix);
    // Apply custom world.
    this.forge.loadData(snap.customWorld);
    this.saveCustomWorldNow(false);
    // Rebuild the player's vehicle at the saved location.
    this.rebuildPlayerCar(false);
    this.setReality(snap.reality, true);
    this.playerCar.setPosition(snap.player.pos.x, snap.player.pos.y, snap.player.pos.z, snap.player.pos.yaw);
    this.rig.snap();
    this.saveAll();
    this.audio.playUi('confirm');
    this.ui.toast(`Loaded snapshot "${snap.name}".`, 'good');
    this.closePanel();
  }

  async duplicateSnapshot(id: string): Promise<void> {
    const snap = this.snapshots.find((s) => s.id === id);
    if (!snap) return;
    const copy: WorldSnapshot = { ...JSON.parse(JSON.stringify(snap)), id: makeUuidLike('snap'), name: `${snap.name} Copy`, createdAt: Date.now() };
    this.snapshots.push(copy);
    await saveSnapshots(this.snapshots);
    this.ui.refresh();
  }

  async deleteSnapshot(id: string): Promise<void> {
    this.snapshots = this.snapshots.filter((s) => s.id !== id);
    await saveSnapshots(this.snapshots);
    this.ui.refresh();
  }

  async renameSnapshot(id: string, name: string): Promise<void> {
    const snap = this.snapshots.find((s) => s.id === id);
    if (snap) snap.name = name.slice(0, 50) || snap.name;
    await saveSnapshots(this.snapshots);
    this.ui.refresh();
  }

  async importSnapshot(raw: unknown): Promise<boolean> {
    let data = raw;
    if (data && typeof data === 'object' && (data as Record<string, unknown>).app === 'shift-drive') data = (data as Record<string, unknown>).data;
    const snap = validateSnapshot({ ...(data as Record<string, unknown>), id: makeUuidLike('snap'), createdAt: Date.now() });
    if (!snap) return false;
    this.snapshots.push(snap);
    await saveSnapshots(this.snapshots);
    this.ui.refresh();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Save / reset
  // ---------------------------------------------------------------------------

  autosaveNow(showToast = false): void {
    if (!this.ready) return;
    const car = this.playerCar;
    const p = car.groundPosition;
    this.player.pos = { x: p.x, y: p.y, z: p.z, yaw: car.yaw };
    this.player.coins = this.currency.coins;
    this.player.totalEarned = this.currency.totalEarned;
    this.player.unlocked = this.currency.listUnlocked();
    this.state.settings = this.settings;
    this.state.player = this.player;
    const ok = saveGameState(this.state);
    if (!ok && showToast) this.ui.toast('Local storage is full. Export a save and clear old recordings.', 'warn');
    if (showToast) this.ui.toast('Progress saved on this device.', 'good');
  }

  saveAll(): void {
    this.autosaveNow(false);
    void saveCustomWorld(this.forge.exportData());
  }

  async resetProgress(): Promise<void> {
    await this.ghosts.clear();
    this.replays = [];
    await saveRecordings('replay', []);
    this.snapshots = [];
    await saveSnapshots(this.snapshots);
    this.forge.loadData({ version: 1, roads: [], objects: [] });
    await saveCustomWorld(this.forge.exportData());
    this.player = defaultPlayerState();
    for (const vid of VEHICLES.map((v) => v.id)) this.player.configs[vid] = validateConfig(null, vid);
    this.state.player = this.player;
    this.currency.load(0, 0, []);
    this.settings = defaultSettings();
    this.state.settings = this.settings;
    this.applyWorld();
    this.applyQuality(false);
    this.applyAudio();
    this.applyCameraAndControls();
    this.setReality('origin', true);
    this.rebuildPlayerCar(false);
    this.startDriving();
    this.ui.toast('All progress reset. Fresh start.', 'info');
    this.ui.refresh();
  }

  /** Apply an imported save file after validation. */
  applyImportedSave(state: GameState): void {
    this.state = state;
    this.settings = state.settings;
    this.player = state.player;
    for (const vid of VEHICLES.map((v) => v.id)) {
      if (!this.player.configs[vid]) this.player.configs[vid] = validateConfig(null, vid);
    }
    this.currency.load(this.player.coins, this.player.totalEarned, this.player.unlocked);
    this.applyWorld();
    this.applyQuality(false);
    this.applyAudio();
    this.applyCameraAndControls();
    this.setReality(this.settings.reality.current, true);
    this.rebuildPlayerCar(false);
    this.playerCar.setPosition(this.player.pos.x, this.player.pos.y, this.player.pos.z, this.player.pos.yaw);
    this.rig.snap();
    this.saveAll();
    this.ui.renderLanding();
    this.ui.refresh();
  }

  exportSave(): GameState {
    this.buildPlayerState();
    this.state.settings = this.settings;
    this.state.player = this.player;
    this.state.version = SAVE_VERSION;
    return JSON.parse(JSON.stringify(this.state)) as GameState;
  }

  importSave(raw: unknown): boolean {
    const state = validateImportedSave(raw);
    if (!state) return false;
    this.applyImportedSave(state);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Input actions
  // ---------------------------------------------------------------------------

  handleAction(a: Action): void {
    if (!this.ready) return;
    if (a !== 'pause') this.audio.init();
    // Panel-specific shortcuts.
    const panel = this.ui.openPanelName;
    if (a === 'pause') {
      if (this.mode === 'play') this.openPanel('pause');
      else if (this.mode === 'paused' || this.mode === 'garage') this.closePanel();
      else if (this.mode === 'photo') this.exitPhoto();
      else if (this.mode === 'roadforge') this.exitRoadforge();
      else if (this.mode === 'theatre') this.exitTheatre();
      else if (this.mode === 'landing' && panel) this.closePanel();
      return;
    }
    if (this.mode !== 'play') return;
    switch (a) {
      case 'camera': this.cycleCamera(); break;
      case 'reset': this.resetVehicle(); break;
      case 'map': this.openPanel('map'); break;
      case 'roadforge': this.openPanel('forge'); break;
      case 'photo': this.openPanel('photo'); break;
      case 'replay': this.openPanel('replay'); break;
      case 'world': this.openPanel('world'); break;
      case 'garage': this.openPanel('garage'); break;
      case 'realityNext': this.cycleReality(1); break;
      case 'realityPrev': this.cycleReality(-1); break;
      case 'realityVoid': this.setReality('void'); break;
      default: break;
    }
  }

  cycleCamera(): void {
    const m = this.rig.cycleMode();
    const labels: Record<string, string> = { chase: 'Chase', close: 'Close chase', cockpit: 'Cockpit', hood: 'Hood', cinematic: 'Cinematic', topdown: 'Top-down', free: 'Free' };
    this.ui.toast(`Camera: ${labels[m] ?? m}`, 'info', 1200);
  }

  toggleHud(): void {
    this.hudHidden = !this.hudHidden;
    if (this.mode === 'play') this.ui.setHudVisible(!this.hudHidden);
    this.ui.toast(this.hudHidden ? 'HUD hidden. Press H to show it.' : 'HUD visible.', 'info', 1300);
  }

  handleHudAction(a: HudAction): void {
    if (a.startsWith('reality:')) {
      this.setReality(a.split(':')[1] as RealityId);
      return;
    }
    switch (a) {
      case 'camera': this.cycleCamera(); break;
      case 'reset': this.resetVehicle(); break;
      case 'world': this.openPanel('world'); break;
      case 'photo': this.openPanel('photo'); break;
      case 'pause': this.openPanel('pause'); break;
      case 'rec': this.toggleRecording('replay'); break;
      case 'garage': this.openPanel('garage'); break;
      case 'map': this.openPanel('map'); break;
      default: break;
    }
  }

  // ---------------------------------------------------------------------------
  // Pointer / resize handling
  // ---------------------------------------------------------------------------

  private bindPointerEvents(): void {
    const el = this.stage;
    el.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.hud-ui, .modal-backdrop, .panel, button')) return;
      this.audio.init();
      if (this.mode === 'roadforge') {
        this.roadforgePointer(e);
        this.pointerState = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
        el.setPointerCapture?.(e.pointerId);
        return;
      }
      if (this.mode === 'play' || this.mode === 'landing' || this.mode === 'photo' || this.mode === 'theatre') {
        this.pointerState = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
        el.setPointerCapture?.(e.pointerId);
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.pointerState || this.pointerState.id !== e.pointerId) return;
      const dx = e.clientX - this.pointerState.x;
      const dy = e.clientY - this.pointerState.y;
      this.pointerState.x = e.clientX;
      this.pointerState.y = e.clientY;
      this.pointerState.moved += Math.abs(dx) + Math.abs(dy);
      if (this.mode === 'roadforge') {
        this.roadforgePointer(e);
      } else if (this.mode === 'play') {
        this.rig.addLook(dx, dy);
      } else if (this.mode === 'landing') {
        this.rig.orbitFree(dx, dy);
      } else if (this.mode === 'photo' || this.mode === 'theatre') {
        this.rig.orbitFree(dx, dy);
        if (this.mode === 'theatre' && this.replayPlayer.cameraPreset !== 'free') {
          this.replayPlayer.cameraPreset = 'free';
          this.ui.updateTheatre();
        }
      }
    });
    const end = (e: PointerEvent) => {
      if (this.pointerState && this.pointerState.id === e.pointerId) this.pointerState = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      if (this.mode === 'photo' || this.mode === 'theatre' || this.mode === 'roadforge') {
        e.preventDefault();
        this.rig.zoomFree(e.deltaY);
      }
    }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // Double-tap on touch devices for photo mode is not needed; the HUD has buttons.
  }

  private roadforgePointer(e: PointerEvent): void {
    const ray = this.pointerRay(e.clientX, e.clientY);
    if (ray) this.forge.setCursorFromRay(ray.origin, ray.dir);
  }

  private pointerRay(clientX: number, clientY: number): { origin: THREE.Vector3; dir: THREE.Vector3 } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
    const origin = this.rig.camera.position.clone();
    const dir = new THREE.Vector3(ndc.x, ndc.y, 0.5).unproject(this.rig.camera).sub(origin).normalize();
    return { origin, dir };
  }

  handleResize(): void {
    if (!this.renderer) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.applyRendererSize();
    this.rig.resize(w / Math.max(1, h));
    this.resizeGarage();
    this.ui.onResize?.();
  }

  // ---------------------------------------------------------------------------
  // Frame loop
  // ---------------------------------------------------------------------------

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    const raw = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = clamp(Number.isFinite(raw) ? raw : 0.016, 0.001, 0.05);
    try {
      this.frame(dt);
    } catch (err) {
      // Never let one bad frame kill the loop silently.
      console.error('SHIFT DRIVE frame error', err);
      if (!this.errorShown) {
        this.errorShown = true;
        this.ui.toast(`Frame error: ${err instanceof Error ? err.message : String(err)}`, 'error');
        setTimeout(() => (this.errorShown = false), 5000);
      }
    }
  };

  private frame(dt: number): void {
    if (!this.ready) return;
    this.frameCounter++;
    // FPS smoothing.
    const inst = 1 / dt;
    this.fpsSmooth = lerp(this.fpsSmooth, inst, 0.08);
    this.fps = inst;
    this.frameTimes.push(dt);
    if (this.frameTimes.length > 90) this.frameTimes.shift();

    const mode = this.mode;
    const world = this.settings.world;

    if (mode === 'play') {
      this.updatePlay(dt);
    } else if (mode === 'landing') {
      this.updateLanding(dt);
    } else if (mode === 'paused') {
      this.updatePausedScene(dt);
    } else if (mode === 'garage') {
      this.updateGarageScene(dt);
    } else if (mode === 'roadforge') {
      this.updateRoadforge(dt);
    } else if (mode === 'photo') {
      this.updatePhoto(dt);
    } else if (mode === 'theatre') {
      this.updateTheatre(dt);
    }

    // Dynamic resolution scaling and periodic FPS check.
    this.updateDynamicResolution(dt);

    // UI dynamic panels.
    this.ui.updateOpenPanel(dt);

    // Render main scene.
    this.renderer.toneMappingExposure = this.env.exposureValue;
    this.renderer.render(this.scene, this.rig.camera);
    void world;
  }

  private updateLanding(dt: number): void {
    // Slow orbit showcase.
    this.rig.freeYaw += dt * 0.08;
    this.settleWorldAroundPlayer(dt, false);
    this.rig.update(dt, this.playerCar, this.physics);
    this.env.update(dt, this.rig.camera, this.envCtx());
    this.chunks.setNightFactor(this.env.night);
    this.traffic.setNightGlow(this.env.night);
    this.ghosts.update(dt, false);
    this.traffic.update(dt, this.trafficPlayerInfo(), world(this));
    this.reality.update(dt);
    this.updateMinimapCache(dt);
  }

  private envCtx(): { region: RegionId; skyReality: RealityId; lightingReality: RealityId } {
    const region = regionAt(this.playerCar.position.x, this.playerCar.position.z);
    const mix = this.reality.mix;
    return { region, skyReality: mix.sky, lightingReality: mix.lighting };
  }

  private trafficPlayerInfo(): { x: number; z: number; speed: number; yaw: number; vx: number; vz: number } {
    const car = this.playerCar;
    const p = car.position;
    const v = car.body.linvel();
    return { x: p.x, z: p.z, speed: Math.abs(car.speed), yaw: car.yaw, vx: v.x, vz: v.z };
  }

  private settleWorldAroundPlayer(dt: number, includeCar: boolean): void {
    const p = this.playerCar.groundPosition;
    this.chunks.update(p.x, p.z, this.quality.chunkRadius);
    void includeCar;
    void dt;
  }

  private updatePausedScene(dt: number): void {
    // World is frozen; keep rendering the scene with a static camera and no simulation.
    this.chunks.update(this.playerCar.groundPosition.x, this.playerCar.groundPosition.z, this.quality.chunkRadius);
    this.env.update(0, this.rig.camera, this.envCtx());
    this.rig.update(0, this.playerCar, this.physics);
  }

  private updateGarageScene(dt: number): void {
    this.updatePausedScene(dt);
    if (this.garage) this.garage.render(dt);
  }

  private updatePlay(dt: number): void {
    const world = this.settings.world;
    // Read driver input each frame.
    const drive = this.input.readDrive(performance.now());
    this.lastDrive = { throttle: drive.throttle, steer: drive.steer, handbrake: drive.handbrake };
    if (Math.abs(drive.lookX) > 0.01 || Math.abs(drive.lookY) > 0.01) this.rig.addLook(-drive.lookX, -drive.lookY);

    // Fixed-step physics for stability.
    const simDt = dt * world.simSpeed;
    this.acc += simDt;
    let steps = 0;
    this.physics.setGravity(-world.gravity);
    const region = regionAt(this.playerCar.position.x, this.playerCar.position.z);
    const env = {
      gravityScale: this.reality.gravityMul * (region === 'sky' ? 0.72 : 1),
      roadFriction: world.roadFriction,
      timeScale: world.simSpeed,
    };
    while (this.acc >= FIXED_DT && steps < 5) {
      this.playerCar.update(FIXED_DT, this.lastDrive, env);
      this.physics.step();
      this.acc -= FIXED_DT;
      steps++;
    }
    if (steps >= 5) this.acc = 0;

    // Collision/impact detection from abrupt speed loss.
    const speedNow = this.playerCar.body.linvel();
    const sp = Math.hypot(speedNow.x, speedNow.y, speedNow.z);
    const prev = this.prevSpeed;
    if (prev - sp > 9 && this.frameCounter % 2 === 0) {
      this.rig.bumpShake(clamp((prev - sp) / 30, 0.15, 0.9));
      this.audio.playCrash(clamp((prev - sp) / 25, 0.2, 1));
    }
    this.prevSpeed = sp;

    // Fall-out protection: recover if the car drops into the void.
    const cp = this.playerCar.position;
    if (cp.y < -110 || !Number.isFinite(cp.y)) {
      this.resetVehicle();
    }

    this.settleWorldAroundPlayer(dt, true);
    this.reality.update(dt);
    this.rig.update(dt, this.playerCar, this.physics);
    this.env.update(dt, this.rig.camera, this.envCtx());
    this.chunks.setNightFactor(this.env.night);
    this.traffic.setNightGlow(this.env.night);
    this.traffic.update(dt, this.trafficPlayerInfo(), world.trafficDensity);
    this.ghosts.update(dt, false);

    // Recording.
    if (this.recorder.recording) {
      const limit = this.recorder.tick(performance.now() / 1000, this.playerCar, this.reality.current);
      if (limit) this.stopRecording();
    }

    // Discovery, region tracking and coin rewards.
    this.updateExploration(dt);

    // Garage proximity prompt.
    const gp = this.playerCar.groundPosition;
    let nearGarage = false;
    for (const g of GARAGE_LOCATIONS) {
      if (Math.hypot(g.x - gp.x, g.z - gp.z) < 11 && Math.abs(gp.y - groundHeight(g.x, g.z)) < 6) nearGarage = true;
    }
    if (nearGarage !== this.wasNearGarage) {
      this.wasNearGarage = nearGarage;
      this.ui.hud.setPrompt(nearGarage ? 'Garage nearby — open the Vehicle Lab (G)' : null);
    }

    // HUD.
    this.updateMinimapCache(dt);
    this.ui.updateHud({
      speedKmh: Math.abs(this.playerCar.speed) * 3.6,
      gear: this.playerCar.gear,
      rpm: this.playerCar.rpm,
      vehicleName: this.playerCar.config.name || this.playerCar.spec.name,
      regionName: REGIONS[region].name,
      regionColor: REGIONS[region].color,
      reality: this.reality.current,
      coins: this.currency.coins,
      cameraLabel: this.rig.mode,
      fps: this.fpsSmooth,
      showFps: this.settings.graphics.showFps,
      surface: this.playerCar.surfaceLabel,
      x: cp.x,
      z: cp.z,
      yaw: this.playerCar.yaw,
      recActive: this.recorder.recording,
      recElapsed: this.recorder.elapsed,
      prompt: nearGarage ? 'Garage nearby — open the Vehicle Lab (G)' : null,
      minimap: this.minimapCache,
      worldHalf: WORLD_HALF,
    });

    // Audio.
    this.audio.update(dt, {
      rpm: this.playerCar.rpm, throttle: this.lastDrive.throttle, speed: this.playerCar.speed,
      maxSpeed: this.playerCar.spec.maxSpeed, slip: this.playerCar.slipAmount, grounded: this.playerCar.groundedWheels > 0,
      surface: this.playerCar.surfaceLabel, region, weather: world.weather, rainIntensity: world.rainIntensity, wind: world.wind,
      reality: this.reality.current, electric: this.player.vehicle === 'pulse', inGarage: false, paused: false,
    });

    // Autosave.
    this.autosaveTimer += dt;
    if (this.autosaveTimer > 15) {
      this.autosaveTimer = 0;
      this.autosaveNow(false);
    }
  }

  private updateExploration(dt: number): void {
    const car = this.playerCar;
    const p = car.groundPosition;
    // Distance tracking.
    this.distanceAcc += Math.abs(car.speed) * dt;
    if (this.distanceAcc >= 1) {
      const meters = this.distanceAcc;
      this.distanceAcc = 0;
      this.player.distance += meters;
      this.distanceCoins = (this.distanceCoins ?? 0) + meters;
      while (this.distanceCoins >= 220) {
        this.distanceCoins -= 220;
        this.currency.add(1, 'distance');
      }
    }
    // Region visits.
    const region = regionAt(p.x, p.z);
    if (region !== this.lastRegion) {
      this.lastRegion = region;
      if (!this.player.visited.includes(region)) {
        this.player.visited.push(region);
        if (region !== 'crossroads') this.currency.add(15, 'region');
        this.ui.toast(`Entered ${REGIONS[region].name}.`, 'good', 2200);
        this.autosaveNow(false);
      }
    }
    this.discoveryTimer += dt;
    if (this.discoveryTimer < 0.4) return;
    this.discoveryTimer = 0;
    for (const lm of LANDMARKS) {
      if (this.player.discovered.includes(lm.id)) continue;
      const d = Math.hypot(lm.x - p.x, lm.z - p.z);
      if (d > lm.radius) continue;
      if (lm.y !== undefined && Math.abs(p.y + 1 - lm.y) > 34) continue;
      this.player.discovered.push(lm.id);
      this.currency.add(lm.reward, 'discovery');
      this.audio.playUi('coin');
      this.ui.toast(`Discovered: ${lm.name} (+${lm.reward} GlitchCoins)`, 'good', 3600);
      this.autosaveNow(false);
    }
  }

  private distanceCoins = 0;

  private updateMinimapCache(dt: number): void {
    this.minimapTimer -= dt;
    if (this.minimapTimer > 0) return;
    this.minimapTimer = 0.25;
    const p = this.playerCar.groundPosition;
    const roads = this.roads.nearbySamples(p.x, p.z, 300, 4).map((s) => ({ x: s.x, z: s.z }));
    const marks = LANDMARKS.filter((l) => Math.hypot(l.x - p.x, l.z - p.z) < 280).map((l) => ({ x: l.x, z: l.z, found: this.player.discovered.includes(l.id) }));
    this.minimapCache = { roads, marks, buildings: [] };
  }

  private updateRoadforge(dt: number): void {
    const forge = this.forge;
    // Keyboard / joystick cursor movement in camera space.
    forge.updateIfDirty();
    // Camera follows the cursor.
    this.rig.freeTarget.set(forge.cursor.x, forge.cursor.y + 1, forge.cursor.z);
    this.rig.update(dt, this.playerCar, this.physics);
    this.env.update(dt, this.rig.camera, { region: regionAt(forge.cursor.x, forge.cursor.z), skyReality: this.reality.mix.sky, lightingReality: this.reality.mix.lighting });
    this.chunks.update(forge.cursor.x, forge.cursor.z, this.quality.chunkRadius);
    this.reality.update(dt);
    this.ghosts.update(dt, true);
    this.updateMinimapCache(dt);
    // Ensure chunks reflect the current reality while building.
    if (this.frameCounter % 60 === 0) this.chunks.setNightFactor(this.env.night);
  }

  /** Move the ROADFORGE cursor from keyboard or joystick (called by the forge panel / inputs). */
  moveForgeCursor(dx: number, dz: number): void {
    if (this.mode !== 'roadforge') return;
    this.forge.moveCursor(dx, dz);
  }

  private updatePhoto(dt: number): void {
    this.rig.freeFov = this.photo.fov;
    this.rig.freeRoll = this.photo.roll;
    this.rig.update(dt, this.playerCar, this.physics);
    this.env.update(dt * 0.25, this.rig.camera, this.envCtx());
    this.chunks.update(this.rig.freeTarget.x, this.rig.freeTarget.z, this.quality.chunkRadius);
  }

  private updateTheatre(dt: number): void {
    const ghostPos = this.replayPlayer.update(dt, this.theatreLoop);
    if (ghostPos) {
      const vals = this.replayPlayer.cameraPresetValues();
      this.rig.freeTarget.set(ghostPos.x, ghostPos.y + 0.35, ghostPos.z);
      if (this.replayPlayer.cameraPreset !== 'free') {
        this.rig.freeYaw = vals.yaw;
        this.rig.freePitch = vals.pitch;
        this.rig.freeDist = vals.dist;
      }
      const r = realityAtSafe(this.replayPlayer.recording!, this.replayPlayer.time);
      if (r !== this.lastTheatreReality) {
        this.lastTheatreReality = r;
        this.applyTheatreReality(r);
      }
      this.chunks.update(ghostPos.x, ghostPos.z, this.quality.chunkRadius);
    }
    this.rig.update(dt, this.playerCar, this.physics);
    this.env.update(dt * 0.35, this.rig.camera, this.envCtx());
  }

  private updateDynamicResolution(dt: number): void {
    if (!this.quality.dynamicResolution || !this.settings.graphics.dynamicResolution) return;
    this.dynTimer += dt;
    if (this.dynTimer < 2.5) return;
    this.dynTimer = 0;
    if (this.frameTimes.length < 30) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    const fps = 1 / Math.max(0.0001, avg);
    let next = this.dynScale;
    const targetFps = this.isTouch ? 30 : 55;
    if (fps < targetFps * 0.82 && this.dynScale > 0.62) next = Math.max(0.62, this.dynScale - 0.1);
    else if (fps > targetFps * 1.15 && this.dynScale < 1) next = Math.min(1, this.dynScale + 0.06);
    if (Math.abs(next - this.dynScale) > 0.01) {
      this.dynScale = next;
      this.applyRendererSize();
    }
  }

  get rendererCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Exposed for the UI: current forge cursor and state helpers. */
  forgePlace(): void {
    if (this.mode !== 'roadforge') return;
    if (this.forge.place()) this.audio.playUi('click');
  }

  /** Screen-space category helper used by tests and diagnostics. */
  debugState(): Record<string, unknown> {
    return {
      mode: this.mode, ready: this.ready, fps: Math.round(this.fpsSmooth), quality: this.qualityId,
      position: this.playerCar?.position.toArray(), speed: this.playerCar?.speed, reality: this.reality.current,
      panel: this.ui.openPanelName, pieces: this.forge?.pieceCount, ghosts: this.ghosts?.ghosts.length,
      traffic: this.traffic?.activeCount, replays: this.replays.length, snapshots: this.snapshots.length,
    };
  }
}

function realityAtSafe(rec: Recording, t: number): RealityId {
  if (!rec.reality || rec.reality.length === 0) return 'origin';
  let r: RealityId = rec.reality[0].reality;
  for (const k of rec.reality) {
    if (k.t <= t) r = k.reality;
    else break;
  }
  return r;
}

function world(g: Game): number {
  return g.settings.world.trafficDensity;
}

export { WORLD_PRESETS, OBJECT_LIBRARY, SHOP_ITEMS, decorCost, decorShopId, SAVE_VERSION };
