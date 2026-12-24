// Journey recording, ghost traffic and replay playback.
// One recording format is shared by Ghost Traffic and the Replay Theatre.
import * as THREE from 'three';
import { buildVehicleVisual, type VehicleVisual } from '../vehicles/vehicleModel';
import { defaultConfigFor, getSpec, type VehicleConfig, type VehicleId } from '../vehicles/vehicleData';
import type { VehicleController } from '../vehicles/vehiclePhysics';
import type { RealityId } from '../world/worldSettings';
import { idbGet, idbSet } from '../utilities/storage';
import { clamp, lerp } from '../utilities/math';

export const GHOST_REC_HZ = 10;
export const MAX_GHOST_DURATION = 120;
export const MAX_GHOSTS = 24;
export const MAX_REPLAYS = 12;

export interface RawFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
}

export interface RealityKey {
  t: number;
  reality: RealityId;
}

export interface Recording {
  id: string;
  name: string;
  createdAt: number;
  duration: number;
  rate: number;
  vehicleId: VehicleId;
  config: VehicleConfig;
  /** Quantised integer frames: [t*100, x*100, y*100, z*100, yaw*1000, speed*100] */
  frames: number[];
  reality: RealityKey[];
  kind: 'ghost' | 'replay';
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** Quantise frames into a compact integer array. */
export function quantizeFrames(frames: RawFrame[]): number[] {
  const out: number[] = [];
  for (const f of frames) {
    out.push(Math.round(f.t * 100), Math.round(f.x * 100), Math.round(f.y * 100), Math.round(f.z * 100), Math.round(f.yaw * 1000), Math.round(f.speed * 100));
  }
  return out;
}

export function frameCount(rec: Recording): number {
  return Math.floor(rec.frames.length / 6);
}

export function getFrame(rec: Recording, i: number): RawFrame {
  const o = i * 6;
  return {
    t: rec.frames[o] / 100,
    x: rec.frames[o + 1] / 100,
    y: rec.frames[o + 2] / 100,
    z: rec.frames[o + 3] / 100,
    yaw: rec.frames[o + 4] / 1000,
    speed: rec.frames[o + 5] / 100,
  };
}

/** Interpolated pose at time `t` seconds. Returns null when the recording is empty. */
export function sampleRecording(rec: Recording, t: number): RawFrame | null {
  const n = frameCount(rec);
  if (n === 0) return null;
  const first = getFrame(rec, 0);
  if (t <= first.t) return first;
  const last = getFrame(rec, n - 1);
  if (t >= last.t) return last;
  // Binary search.
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (getFrame(rec, mid).t <= t) lo = mid;
    else hi = mid;
  }
  const a = getFrame(rec, lo);
  const b = getFrame(rec, hi);
  const span = b.t - a.t || 1;
  const k = clamp((t - a.t) / span, 0, 1);
  const yaw = a.yaw + ((((b.yaw - a.yaw) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) * k;
  return {
    t,
    x: lerp(a.x, b.x, k),
    y: lerp(a.y, b.y, k),
    z: lerp(a.z, b.z, k),
    yaw,
    speed: lerp(a.speed, b.speed, k),
  };
}

export function realityAt(rec: Recording, t: number): RealityId {
  if (!rec.reality || rec.reality.length === 0) return 'origin';
  let r: RealityId = rec.reality[0].reality;
  for (const k of rec.reality) {
    if (k.t <= t) r = k.reality;
    else break;
  }
  return r;
}

/** Validate unknown data as a Recording (used by import). */
export function validateRecording(raw: unknown): Recording | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string') return null;
  if (!Array.isArray(r.frames) || r.frames.length < 6 || r.frames.length % 6 !== 0) return null;
  if (r.frames.length / 6 > MAX_GHOST_DURATION * GHOST_REC_HZ + 5) return null;
  if (!r.frames.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const ids: VehicleId[] = ['stryde', 'vortex', 'phantom', 'titan', 'retrox', 'aether', 'pulse', 'nomad'];
  const vehicleId = ids.includes(r.vehicleId as VehicleId) ? (r.vehicleId as VehicleId) : 'stryde';
  const config = { ...defaultConfigFor(vehicleId), ...(typeof r.config === 'object' && r.config ? (r.config as Partial<VehicleConfig>) : {}) };
  config.vehicleId = vehicleId;
  const reality: RealityKey[] = Array.isArray(r.reality)
    ? (r.reality as unknown[]).filter((k): k is RealityKey => !!k && typeof k === 'object' && typeof (k as RealityKey).t === 'number' && ['origin', 'cyber', 'void'].includes((k as RealityKey).reality))
    : [];
  const n = r.frames.length / 6;
  const duration = typeof r.duration === 'number' && Number.isFinite(r.duration) ? clamp(r.duration, 0, 3600) : (r.frames[(n - 1) * 6] / 100 || 0);
  return {
    id: r.id,
    name: String(r.name).slice(0, 60),
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    duration,
    rate: typeof r.rate === 'number' && r.rate > 0 ? r.rate : GHOST_REC_HZ,
    vehicleId,
    config,
    frames: r.frames as number[],
    reality,
    kind: r.kind === 'replay' ? 'replay' : 'ghost',
  };
}

/** Records the player's journey at a bounded rate and length. */
export class Recorder {
  recording = false;
  private frames: RawFrame[] = [];
  private realityKeys: RealityKey[] = [];
  private startTime = 0;
  private lastAppend = -1;
  private duration = 0;
  private config: VehicleConfig | null = null;
  private vehicleId: VehicleId = 'stryde';
  private reality: RealityId = 'origin';
  rate = GHOST_REC_HZ;

  start(car: VehicleController, wallTime: number, reality: RealityId): void {
    this.recording = true;
    this.frames = [];
    this.realityKeys = [{ t: 0, reality }];
    this.startTime = wallTime;
    this.lastAppend = -1;
    this.duration = 0;
    this.config = { ...car.config };
    this.vehicleId = car.spec.id;
    this.reality = reality;
  }

  /** Call every rendered frame while recording. Returns true when the length limit was reached. */
  tick(wallTime: number, car: VehicleController, reality: RealityId): boolean {
    if (!this.recording) return false;
    const t = wallTime - this.startTime;
    this.duration = t;
    if (reality !== this.reality) {
      this.reality = reality;
      this.realityKeys.push({ t, reality });
    }
    if (t - this.lastAppend >= 1 / this.rate - 0.002) {
      const p = car.position;
      this.frames.push({ t: Math.max(0, t), x: p.x, y: p.y, z: p.z, yaw: car.yaw, speed: car.speed });
      this.lastAppend = t;
    }
    return t >= MAX_GHOST_DURATION;
  }

  /** Stop recording and return the recording (null if too short). */
  stop(kind: 'ghost' | 'replay', name: string): Recording | null {
    if (!this.recording) return null;
    this.recording = false;
    if (this.frames.length < 4 || !this.config) return null;
    const duration = this.frames[this.frames.length - 1].t;
    return {
      id: makeId(kind),
      name: name.slice(0, 60) || 'Journey',
      createdAt: Date.now(),
      duration,
      rate: this.rate,
      vehicleId: this.vehicleId,
      config: this.config,
      frames: quantizeFrames(this.frames),
      reality: this.realityKeys,
      kind,
    };
  }

  get elapsed(): number {
    return this.duration;
  }
}

// --- Storage ---------------------------------------------------------------

export async function loadRecordings(kind: 'ghost' | 'replay'): Promise<Recording[]> {
  const key = kind === 'ghost' ? 'recordings.ghosts' : 'recordings.replays';
  const raw = await idbGet<unknown[]>(key);
  if (!Array.isArray(raw)) return [];
  return raw.map(validateRecording).filter((r): r is Recording => r !== null);
}

export async function saveRecordings(kind: 'ghost' | 'replay', list: Recording[]): Promise<boolean> {
  const key = kind === 'ghost' ? 'recordings.ghosts' : 'recordings.replays';
  const limit = kind === 'ghost' ? MAX_GHOSTS : MAX_REPLAYS;
  return idbSet(key, list.slice(-limit));
}

// --- Ghost traffic ----------------------------------------------------------

export interface GhostSettings {
  show: boolean;
  opacity: number;
  color: string;
  /** 0..1 fraction of saved ghosts that are active, further limited by the graphics preset. */
  density: number;
}

export const DEFAULT_GHOST_SETTINGS: GhostSettings = { show: true, opacity: 0.45, color: '#00e5ff', density: 1 };

interface ActiveGhost {
  rec: Recording;
  visual: VehicleVisual;
  time: number;
  offset: number;
  spin: number;
}

export class GhostManager {
  readonly group = new THREE.Group();
  ghosts: Recording[] = [];
  settings: GhostSettings = { ...DEFAULT_GHOST_SETTINGS };
  private active: ActiveGhost[] = [];
  private maxVisible = 5;
  private dirty = true;

  constructor() {
    this.group.name = 'ghosts';
  }

  async load(): Promise<void> {
    this.ghosts = await loadRecordings('ghost');
    this.dirty = true;
  }

  setMaxVisible(n: number): void {
    this.maxVisible = Math.max(0, n);
    this.dirty = true;
  }

  setSettings(s: Partial<GhostSettings>): void {
    this.settings = { ...this.settings, ...s };
    this.dirty = true;
  }

  async addRecording(rec: Recording): Promise<void> {
    const copy: Recording = { ...rec, kind: 'ghost', id: rec.id.startsWith('ghost_') || rec.kind === 'ghost' ? rec.id : makeId('ghost') };
    this.ghosts.push(copy);
    if (this.ghosts.length > MAX_GHOSTS) this.ghosts = this.ghosts.slice(-MAX_GHOSTS);
    await saveRecordings('ghost', this.ghosts);
    this.dirty = true;
  }

  async remove(id: string): Promise<void> {
    this.ghosts = this.ghosts.filter((g) => g.id !== id);
    await saveRecordings('ghost', this.ghosts);
    this.dirty = true;
  }

  async clear(): Promise<void> {
    this.ghosts = [];
    await saveRecordings('ghost', this.ghosts);
    this.dirty = true;
  }

  async rename(id: string, name: string): Promise<void> {
    const g = this.ghosts.find((r) => r.id === id);
    if (g) g.name = name.slice(0, 60) || g.name;
    await saveRecordings('ghost', this.ghosts);
  }

  async importRecordings(list: Recording[]): Promise<number> {
    let added = 0;
    for (const rec of list) {
      if (this.ghosts.length >= MAX_GHOSTS) break;
      const copy = { ...rec, id: makeId('ghost'), kind: 'ghost' as const };
      this.ghosts.push(copy);
      added++;
    }
    await saveRecordings('ghost', this.ghosts);
    this.dirty = true;
    return added;
  }

  private applyGhostLook(visual: VehicleVisual, color: string, opacity: number): void {
    visual.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (m.material as THREE.Material).clone();
      if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const sm = mat as THREE.MeshStandardMaterial;
        sm.transparent = true;
        sm.opacity = opacity;
        sm.depthWrite = false;
        sm.emissive = new THREE.Color(color);
        sm.emissiveIntensity = 0.55;
        if (sm.color) sm.color.lerp(new THREE.Color(color), 0.55);
      } else if ((mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
        (mat as THREE.MeshBasicMaterial).transparent = true;
        (mat as THREE.MeshBasicMaterial).opacity = opacity;
      }
      m.material = mat;
      m.castShadow = false;
      m.receiveShadow = false;
    });
    // Ghosts never show an underglow plane.
    if (visual.underglowMesh) visual.underglowMesh.visible = false;
  }

  /** Rebuild the visible ghost instances from the saved recordings and settings. */
  private rebuild(): void {
    for (const a of this.active) a.visual.dispose();
    this.active = [];
    this.dirty = false;
    const count = Math.min(this.ghosts.length, this.maxVisible, Math.ceil(this.ghosts.length * clamp(this.settings.density, 0, 1)));
    for (let i = 0; i < count; i++) {
      const rec = this.ghosts[this.ghosts.length - 1 - i];
      const visual = buildVehicleVisual(getSpec(rec.vehicleId), { ...rec.config, underglow: 'off' });
      this.applyGhostLook(visual, this.settings.color, this.settings.opacity);
      visual.root.visible = this.settings.show;
      this.group.add(visual.root);
      // Spread start times so multiple ghosts do not overlap in space.
      this.active.push({ rec, visual, time: 0, offset: (i * 7.3) % Math.max(1, rec.duration), spin: 0 });
    }
  }

  update(dt: number, paused: boolean): void {
    if (this.dirty) this.rebuild();
    if (paused) return;
    for (const a of this.active) {
      a.visual.root.visible = this.settings.show;
      if (!this.settings.show) continue;
      a.time = (a.time + dt) % Math.max(0.1, a.rec.duration);
      const frame = sampleRecording(a.rec, a.time + a.offset > a.rec.duration ? Math.max(0, (a.time + a.offset) % a.rec.duration) : a.time + a.offset);
      if (!frame) continue;
      const spec = getSpec(a.rec.vehicleId);
      a.visual.root.position.set(frame.x, frame.y - (spec.wheelR + 0.63), frame.z);
      a.visual.root.rotation.y = frame.yaw;
      a.spin += (frame.speed * dt) / a.visual.wheelRadius;
      for (const g of a.visual.spinGroups) g.rotation.x = a.spin;
    }
  }

  dispose(): void {
    for (const a of this.active) a.visual.dispose();
    this.active = [];
    this.group.removeFromParent();
  }
}

// --- Replay playback ---------------------------------------------------------

export type TheatreCamera = 'chase' | 'side' | 'top' | 'cinematic' | 'free';

interface TheatreGhost {
  rec: Recording;
  visual: VehicleVisual;
  spin: number;
}

export class ReplayPlayer {
  readonly group = new THREE.Group();
  recording: Recording | null = null;
  time = 0;
  playing = false;
  speed = 1;
  cameraPreset: TheatreCamera = 'chase';
  private ghost: TheatreGhost | null = null;
  private cinemaT = 0;

  constructor() {
    this.group.name = 'replay-player';
  }

  load(rec: Recording): void {
    this.unload();
    this.recording = rec;
    const visual = buildVehicleVisual(getSpec(rec.vehicleId), { ...rec.config });
    this.group.add(visual.root);
    this.ghost = { rec, visual, spin: 0 };
    this.time = 0;
    this.playing = false;
  }

  unload(): void {
    if (this.ghost) {
      this.ghost.visual.dispose();
      this.ghost = null;
    }
    this.recording = null;
    this.playing = false;
    this.time = 0;
  }

  get duration(): number {
    return this.recording?.duration ?? 0;
  }

  get frameStep(): number {
    return 1 / (this.recording?.rate ?? GHOST_REC_HZ);
  }

  seek(t: number): void {
    if (!this.recording) return;
    this.time = clamp(t, 0, Math.max(0, this.recording.duration));
    this.applyPose(0);
  }

  stepFrame(dir: number): void {
    if (!this.recording) return;
    this.playing = false;
    this.seek(this.time + dir * this.frameStep);
  }

  /** Advance playback and update the ghost visual. Returns the ghost world position. */
  update(dt: number, loop: boolean): THREE.Vector3 | null {
    if (!this.ghost || !this.recording) return null;
    if (this.playing) {
      this.time += dt * this.speed;
      if (this.time >= this.recording.duration) {
        if (loop) this.time = 0;
        else {
          this.time = this.recording.duration;
          this.playing = false;
        }
      }
    }
    return this.applyPose(dt);
  }

  private applyPose(dt: number): THREE.Vector3 | null {
    if (!this.ghost || !this.recording) return null;
    const rec = this.ghost.rec;
    const frame = sampleRecording(rec, this.time);
    if (!frame) return null;
    const spec = getSpec(rec.vehicleId);
    this.ghost.visual.root.position.set(frame.x, frame.y - (spec.wheelR + 0.63), frame.z);
    this.ghost.visual.root.rotation.y = frame.yaw;
    this.ghost.spin += (frame.speed * dt) / this.ghost.visual.wheelRadius;
    for (const g of this.ghost.visual.spinGroups) g.rotation.x = this.ghost.spin;
    return new THREE.Vector3(frame.x, frame.y, frame.z);
  }

  get pose(): { x: number; y: number; z: number; yaw: number } | null {
    if (!this.recording) return null;
    const f = sampleRecording(this.recording, this.time);
    return f ? { x: f.x, y: f.y, z: f.z, yaw: f.yaw } : null;
  }

  /** Compute a camera preset around the ghost (used with the free camera rig). */
  cameraPresetValues(): { yaw: number; pitch: number; dist: number } {
    const pose = this.pose;
    if (!pose) return { yaw: 0, pitch: 0.35, dist: 12 };
    switch (this.cameraPreset) {
      case 'chase': return { yaw: pose.yaw + Math.PI, pitch: 0.26, dist: 9 };
      case 'side': return { yaw: pose.yaw + Math.PI / 2, pitch: 0.14, dist: 10 };
      case 'top': return { yaw: pose.yaw + Math.PI, pitch: 1.32, dist: 20 };
      case 'cinematic': {
        this.cinemaT += 0.004;
        return { yaw: pose.yaw + Math.PI + Math.sin(this.cinemaT) * 0.9, pitch: 0.16, dist: 12 };
      }
      default: return { yaw: 0, pitch: 0.35, dist: 12 };
    }
  }

  dispose(): void {
    this.unload();
    this.group.removeFromParent();
  }
}
