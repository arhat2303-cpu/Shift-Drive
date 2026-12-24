// Save system: versioned schemas, validation, LocalStorage for lightweight state and IndexedDB for larger data.
import { lsGet, lsSet, lsRemove, idbGet, idbSet, idbDel } from '../utilities/storage';
import { clamp } from '../utilities/math';
import { DEFAULT_WORLD_SETTINGS, validateWorldSettings, type WorldSettings, type RealityId } from '../world/worldSettings';
import { DEFAULT_GHOST_SETTINGS, validateRecording, type GhostSettings, type Recording } from '../replay/recorder';
import { defaultConfigFor, VEHICLES, type VehicleConfig, type VehicleId } from '../vehicles/vehicleData';
import { DEFAULT_CAMERA_SETTINGS, type CameraSettings, type CameraMode } from '../rendering/cameraRig';
import { DEFAULT_AUDIO_SETTINGS, type AudioSettings } from '../audio/audio';
import { DEFAULT_KEYMAP, type Action } from '../controls/input';
import { validateMix, type RealityMix } from '../reality/reality';
import { validateCustomWorld, type CustomWorldData } from '../construction/roadforge';
import { regionAt, type RegionId } from '../world/worldConfig';

export const SAVE_VERSION = 2;
const STATE_KEY = 'save.v2';

export interface GraphicsPrefs {
  quality: 'auto' | 'low' | 'medium' | 'high' | 'ultra';
  showFps: boolean;
  dynamicResolution: boolean;
}

export interface CustomMixPreset {
  id: string;
  name: string;
  mix: RealityMix;
}

export interface SettingsState {
  graphics: GraphicsPrefs;
  camera: CameraSettings;
  audio: AudioSettings;
  controls: {
    keyMap: Record<Action, string>;
    steerSensitivity: number;
    controlSize: number;
    controlOpacity: number;
    steeringStyle: 'wheel' | 'buttons';
    touchControls: boolean;
  };
  world: WorldSettings;
  reality: {
    current: RealityId;
    mix: RealityMix;
    customPresets: CustomMixPreset[];
  };
  ghosts: GhostSettings;
}

export interface SavedConfig {
  id: string;
  name: string;
  config: VehicleConfig;
}

export interface PlayerState {
  coins: number;
  totalEarned: number;
  distance: number;
  visited: RegionId[];
  discovered: string[];
  unlocked: string[];
  vehicle: VehicleId;
  configs: Record<string, VehicleConfig>;
  savedConfigs: SavedConfig[];
  garageTheme: string;
  pos: { x: number; y: number; z: number; yaw: number };
  hasSave: boolean;
}

export interface GameState {
  version: number;
  settings: SettingsState;
  player: PlayerState;
  savedAt: number;
}

export interface WorldSnapshot {
  id: string;
  name: string;
  createdAt: number;
  player: PlayerState;
  world: WorldSettings;
  reality: RealityId;
  mix: RealityMix;
  customWorld: CustomWorldData;
}

const VALID_VEHICLES: VehicleId[] = VEHICLES.map((v) => v.id);
const VALID_REGIONS: RegionId[] = ['city', 'desert', 'mountain', 'sky', 'crossroads'];

export function defaultPlayerState(): PlayerState {
  return {
    coins: 0, totalEarned: 0, distance: 0, visited: [], discovered: [], unlocked: [],
    vehicle: 'stryde', configs: {}, savedConfigs: [], garageTheme: 'glitch', pos: { x: -500, y: 0, z: -700, yaw: 0 }, hasSave: false,
  };
}

export function defaultSettings(): SettingsState {
  return {
    graphics: { quality: 'auto', showFps: false, dynamicResolution: true },
    camera: { ...DEFAULT_CAMERA_SETTINGS },
    audio: { ...DEFAULT_AUDIO_SETTINGS },
    controls: {
      keyMap: { ...DEFAULT_KEYMAP }, steerSensitivity: 1, controlSize: 1, controlOpacity: 0.85,
      steeringStyle: 'wheel', touchControls: true,
    },
    world: { ...DEFAULT_WORLD_SETTINGS },
    reality: { current: 'origin', mix: { architecture: 'origin', lighting: 'origin', sky: 'origin', gravity: 'origin' }, customPresets: [] },
    ghosts: { ...DEFAULT_GHOST_SETTINGS },
  };
}

export function defaultGameState(): GameState {
  return { version: SAVE_VERSION, settings: defaultSettings(), player: defaultPlayerState(), savedAt: Date.now() };
}

function oneOf<T extends string>(v: unknown, list: T[], fallback: T): T {
  return list.includes(v as T) ? (v as T) : fallback;
}

function finite(v: unknown, fallback: number, lo = -Infinity, hi = Infinity): number {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
}

export function validateConfig(raw: unknown, vehicleId: VehicleId): VehicleConfig {
  const base = defaultConfigFor(vehicleId);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const hex = (v: unknown, fb: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fb);
  return {
    vehicleId,
    name: typeof r.name === 'string' ? r.name.slice(0, 30) : base.name,
    primary: hex(r.primary, base.primary),
    secondary: hex(r.secondary, base.secondary),
    accent: hex(r.accent, base.accent),
    finish: oneOf(r.finish, ['gloss', 'metallic', 'matte', 'pearl'], base.finish),
    wheelDesign: oneOf(r.wheelDesign, ['aero', 'mesh', 'star', 'offroad', 'blade'], base.wheelDesign),
    wheelSize: finite(r.wheelSize, base.wheelSize, 0.85, 1.2),
    suspension: oneOf(r.suspension, ['stock', 'low', 'lift', 'race'], base.suspension),
    spoiler: oneOf(r.spoiler, ['none', 'lip', 'wing', 'bigwing'], base.spoiler),
    bodyKit: oneOf(r.bodyKit, ['stock', 'wide', 'aero'], base.bodyKit),
    tint: finite(r.tint, base.tint, 0, 1),
    headlight: hex(r.headlight, base.headlight),
    underglow: r.underglow === 'off' ? 'off' : hex(r.underglow, base.underglow),
    decal: oneOf(r.decal, ['none', 'stripes', 'racing', 'visor'], base.decal),
    exhaust: oneOf(r.exhaust, ['stock', 'dual', 'neon'], base.exhaust),
    realityFx: typeof r.realityFx === 'boolean' ? r.realityFx : base.realityFx,
    handling: oneOf(r.handling, ['balanced', 'arcade', 'exploration', 'float', 'drift'], base.handling),
  };
}

export function validatePlayer(raw: unknown): PlayerState {
  const base = defaultPlayerState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const configs: Record<string, VehicleConfig> = {};
  const rawConfigs = (r.configs && typeof r.configs === 'object' ? r.configs : {}) as Record<string, unknown>;
  for (const id of VALID_VEHICLES) configs[id] = validateConfig(rawConfigs[id], id);
  const savedConfigs: SavedConfig[] = [];
  if (Array.isArray(r.savedConfigs)) {
    for (const item of r.savedConfigs.slice(0, 40)) {
      if (!item || typeof item !== 'object') continue;
      const s = item as Record<string, unknown>;
      const cfgRaw = s.config as Record<string, unknown> | undefined;
      const vid = oneOf(cfgRaw?.vehicleId, VALID_VEHICLES, 'stryde');
      if (typeof s.id !== 'string') continue;
      savedConfigs.push({ id: s.id, name: typeof s.name === 'string' ? s.name.slice(0, 40) : 'Config', config: validateConfig(cfgRaw, vid) });
    }
  }
  const posRaw = (r.pos && typeof r.pos === 'object' ? r.pos : {}) as Record<string, unknown>;
  return {
    coins: Math.floor(finite(r.coins, 0, 0, 1e9)),
    totalEarned: Math.floor(finite(r.totalEarned, 0, 0, 1e9)),
    distance: finite(r.distance, 0, 0, 1e9),
    visited: Array.isArray(r.visited) ? (r.visited as unknown[]).filter((v): v is RegionId => VALID_REGIONS.includes(v as RegionId)) : [],
    discovered: Array.isArray(r.discovered) ? (r.discovered as unknown[]).filter((v): v is string => typeof v === 'string').slice(0, 200) : [],
    unlocked: Array.isArray(r.unlocked) ? (r.unlocked as unknown[]).filter((v): v is string => typeof v === 'string').slice(0, 200) : [],
    vehicle: oneOf(r.vehicle, VALID_VEHICLES, 'stryde'),
    configs,
    savedConfigs,
    garageTheme: typeof r.garageTheme === 'string' ? r.garageTheme.slice(0, 30) : 'glitch',
    pos: {
      x: finite(posRaw.x, base.pos.x, -1480, 1480),
      y: finite(posRaw.y, 0, -80, 350),
      z: finite(posRaw.z, base.pos.z, -1480, 1480),
      yaw: finite(posRaw.yaw, 0, -100, 100),
    },
    hasSave: !!r.hasSave,
  };
}

export function validateSettings(raw: unknown): SettingsState {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const g = (r.graphics && typeof r.graphics === 'object' ? r.graphics : {}) as Record<string, unknown>;
  const c = (r.camera && typeof r.camera === 'object' ? r.camera : {}) as Record<string, unknown>;
  const a = (r.audio && typeof r.audio === 'object' ? r.audio : {}) as Record<string, unknown>;
  const ct = (r.controls && typeof r.controls === 'object' ? r.controls : {}) as Record<string, unknown>;
  const rl = (r.reality && typeof r.reality === 'object' ? r.reality : {}) as Record<string, unknown>;
  const gh = (r.ghosts && typeof r.ghosts === 'object' ? r.ghosts : {}) as Record<string, unknown>;
  const keyMap = { ...DEFAULT_KEYMAP };
  if (ct.keyMap && typeof ct.keyMap === 'object') {
    for (const action of Object.keys(DEFAULT_KEYMAP) as Action[]) {
      const v = (ct.keyMap as Record<string, unknown>)[action];
      if (typeof v === 'string' && v.length > 0) keyMap[action] = v;
    }
  }
  const presets: CustomMixPreset[] = [];
  if (Array.isArray(rl.customPresets)) {
    for (const p of rl.customPresets.slice(0, 30)) {
      if (!p || typeof p !== 'object') continue;
      const q = p as Record<string, unknown>;
      if (typeof q.id !== 'string') continue;
      presets.push({ id: q.id, name: typeof q.name === 'string' ? q.name.slice(0, 40) : 'Mix', mix: validateMix(q.mix) });
    }
  }
  return {
    graphics: {
      quality: oneOf(g.quality, ['auto', 'low', 'medium', 'high', 'ultra'], 'auto'),
      showFps: !!g.showFps,
      dynamicResolution: g.dynamicResolution !== false,
    },
    camera: {
      mode: oneOf(c.mode, ['chase', 'close', 'cockpit', 'hood', 'cinematic', 'topdown', 'free'], 'chase') as CameraMode,
      fov: finite(c.fov, base.camera.fov, 35, 100),
      sensitivity: finite(c.sensitivity, base.camera.sensitivity, 0.2, 3),
      distance: finite(c.distance, base.camera.distance, 4, 16),
      shake: c.shake !== false,
    },
    audio: {
      master: finite(a.master, base.audio.master, 0, 1),
      engine: finite(a.engine, base.audio.engine, 0, 1),
      environment: finite(a.environment, base.audio.environment, 0, 1),
      effects: finite(a.effects, base.audio.effects, 0, 1),
      interface: finite(a.interface, base.audio.interface, 0, 1),
      muted: !!a.muted,
    },
    controls: {
      keyMap,
      steerSensitivity: finite(ct.steerSensitivity, 1, 0.4, 1.8),
      controlSize: finite(ct.controlSize, 1, 0.8, 1.4),
      controlOpacity: finite(ct.controlOpacity, 0.85, 0.35, 1),
      steeringStyle: oneOf(ct.steeringStyle, ['wheel', 'buttons'], 'wheel'),
      touchControls: ct.touchControls !== false,
    },
    world: validateWorldSettings(r.world),
    reality: {
      current: oneOf(rl.current, ['origin', 'cyber', 'void'], 'origin'),
      mix: validateMix(rl.mix),
      customPresets: presets,
    },
    ghosts: {
      show: gh.show !== false,
      opacity: finite(gh.opacity, 0.45, 0.1, 0.9),
      color: typeof gh.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(gh.color) ? gh.color : '#00e5ff',
      density: finite(gh.density, 1, 0, 1),
    },
  };
}

/** Load the local save. Returns null on first run. Corrupted data falls back to null. */
export function loadGameState(): GameState | null {
  const raw = lsGet<unknown>(STATE_KEY, null);
  if (!raw || typeof raw !== 'object') return null;
  try {
    const r = raw as Record<string, unknown>;
    return {
      version: SAVE_VERSION,
      settings: validateSettings(r.settings),
      player: validatePlayer(r.player),
      savedAt: typeof r.savedAt === 'number' ? r.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveGameState(state: GameState): boolean {
  state.version = SAVE_VERSION;
  state.savedAt = Date.now();
  return lsSet(STATE_KEY, state);
}

export function clearLocalSave(): void {
  lsRemove(STATE_KEY);
}

// --- IndexedDB data ----------------------------------------------------------

export async function loadCustomWorld(): Promise<CustomWorldData | null> {
  const raw = await idbGet<unknown>('world.custom');
  if (!raw) return null;
  return validateCustomWorld(raw);
}

export async function saveCustomWorld(data: CustomWorldData): Promise<boolean> {
  return idbSet('world.custom', data);
}

export function validateSnapshot(raw: unknown): WorldSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string') return null;
  return {
    id: r.id,
    name: r.name.slice(0, 50),
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    player: validatePlayer(r.player),
    world: validateWorldSettings(r.world),
    reality: oneOf(r.reality, ['origin', 'cyber', 'void'], 'origin'),
    mix: validateMix(r.mix),
    customWorld: validateCustomWorld(r.customWorld),
  };
}

export async function loadSnapshots(): Promise<WorldSnapshot[]> {
  const raw = await idbGet<unknown[]>('world.snapshots');
  if (!Array.isArray(raw)) return [];
  return raw.map(validateSnapshot).filter((s): s is WorldSnapshot => s !== null);
}

export async function saveSnapshots(list: WorldSnapshot[]): Promise<boolean> {
  return idbSet('world.snapshots', list.slice(0, 30));
}

export async function deleteSnapshot(id: string): Promise<WorldSnapshot[]> {
  const list = await loadSnapshots();
  const next = list.filter((s) => s.id !== id);
  await saveSnapshots(next);
  return next;
}

/** Export wrapper for saves and snapshots. */
export function wrapExport(kind: 'save' | 'snapshot' | 'recordings' | 'world', data: unknown): unknown {
  return { app: 'shift-drive', kind, version: SAVE_VERSION, exportedAt: Date.now(), data };
}

/** Import validation helpers. */
export function readExport(raw: unknown, kind: 'save' | 'snapshot' | 'recordings' | 'world'): unknown | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.app === 'shift-drive' && r.kind === kind) return r.data;
  // Allow bare data for convenience.
  return raw;
}

export function validateImportedSave(raw: unknown): GameState | null {
  const data = readExport(raw, 'save');
  if (!data || typeof data !== 'object') return null;
  const r = data as Record<string, unknown>;
  return {
    version: SAVE_VERSION,
    settings: validateSettings(r.settings),
    player: validatePlayer(r.player),
    savedAt: Date.now(),
  };
}

export function validateImportedRecordings(raw: unknown): Recording[] {
  const data = readExport(raw, 'recordings');
  const arr = Array.isArray(data) ? data : (data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).recordings) ? (data as Record<string, unknown>).recordings as unknown[] : []);
  return arr.map(validateRecording).filter((r): r is Recording => r !== null);
}

export async function resetAllLocalData(): Promise<void> {
  clearLocalSave();
  await idbDel('world.custom');
  await idbDel('world.snapshots');
  await idbDel('recordings.ghosts');
  await idbDel('recordings.replays');
}

export { regionAt };
