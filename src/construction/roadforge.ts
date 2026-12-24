// ROADFORGE and the World Builder: in-game road construction and object placement.
// Every piece gets a visible mesh, a real physics collider and an entry in the traffic nav graph.
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { getCustomRoadMaterial, buildBarrierGeometry, ribbonGeometry, type RoadSystem, type NavEdge } from '../world/roads';
import type { RoadStyle } from '../world/worldConfig';
import type { PhysicsWorld } from '../physics/physics';
import { buildRibbon, buildSamples, sampleSpline, type RoadSample, type Vec3 } from '../utilities/spline';
import { clamp } from '../utilities/math';
import { makeUuidLike } from '../utilities/helpers';

export type ForgeTool = 'straight' | 'curve' | 'spline' | 'intersection' | 'roundabout' | 'bridge' | 'tunnel' | 'ramp' | 'floating' | 'loop';

export interface CustomRoad {
  id: string;
  tool: ForgeTool;
  points: Vec3[];
  closed: boolean;
  width: number;
  lanes: number;
  style: RoadStyle;
  color: string;
  lighting: boolean;
  barrier: boolean;
  thickness: number;
}

export interface CustomObject {
  id: string;
  type: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
}

export interface CustomWorldData {
  version: 1;
  roads: CustomRoad[];
  objects: CustomObject[];
}

export interface ForgeState {
  mode: 'road' | 'object';
  tool: ForgeTool;
  objectType: string;
  width: number;
  length: number;
  elevation: number;
  curvature: number;
  curveDir: 1 | -1;
  lanes: number;
  material: RoadStyle;
  color: string;
  lighting: boolean;
  barrier: boolean;
  snap: boolean;
}

export const FORGE_TOOLS: { id: ForgeTool; name: string; desc: string }[] = [
  { id: 'straight', name: 'Straight', desc: 'Flat road section that follows the ground.' },
  { id: 'curve', name: 'Curved', desc: 'Spline-based curved road with adjustable curvature.' },
  { id: 'spline', name: 'Spline', desc: 'Place control points one by one, then finish.' },
  { id: 'intersection', name: 'Intersection', desc: 'A four-way crossing piece.' },
  { id: 'roundabout', name: 'Roundabout', desc: 'A closed circular junction.' },
  { id: 'bridge', name: 'Bridge', desc: 'Elevated deck with barriers.' },
  { id: 'tunnel', name: 'Tunnel', desc: 'Road with a ring roof structure.' },
  { id: 'ramp', name: 'Ramp', desc: 'Sloped section to climb to a height.' },
  { id: 'floating', name: 'Floating Road', desc: 'Sky deck that hangs in the air.' },
  { id: 'loop', name: 'Loop Road', desc: 'A closed fictional loop.' },
];

export const FORGE_MATERIALS: RoadStyle[] = ['city', 'arterial', 'highway', 'desert', 'mountain', 'sky', 'neon', 'void'];
export const FORGE_COLORS = ['#ffffff', '#00e5ff', '#8b5cf6', '#ff4fd8', '#ffd166', '#9cff2e', '#ff6b3d', '#94a3b8'];

export interface ObjectDef {
  id: string;
  name: string;
  category: string;
  radius: number;
  floating?: boolean;
}

export const OBJECT_LIBRARY: ObjectDef[] = [
  { id: 'house_small', name: 'Small House', category: 'Buildings', radius: 8 },
  { id: 'tower_glass', name: 'Glass Tower', category: 'Buildings', radius: 9 },
  { id: 'garage_bay', name: 'Garage Bay', category: 'Buildings', radius: 9 },
  { id: 'tree_pine', name: 'Pine Tree', category: 'Nature', radius: 3 },
  { id: 'tree_round', name: 'Round Tree', category: 'Nature', radius: 3 },
  { id: 'rock_boulder', name: 'Boulder', category: 'Nature', radius: 4 },
  { id: 'streetlight', name: 'Streetlight', category: 'Street', radius: 2 },
  { id: 'neon_arch', name: 'Neon Arch', category: 'Street', radius: 8 },
  { id: 'neon_sign', name: 'Neon Sign', category: 'Decor', radius: 4 },
  { id: 'parking_lot', name: 'Parking Area', category: 'Street', radius: 15 },
  { id: 'scenic_platform', name: 'Scenic Platform', category: 'Decor', radius: 13 },
  { id: 'floating_island', name: 'Floating Island', category: 'Sky', radius: 20, floating: true },
  { id: 'crystal_spire', name: 'Crystal Spire', category: 'Decor', radius: 4 },
  { id: 'billboard', name: 'Light Billboard', category: 'Decor', radius: 6 },
];

const texCache = new Map<string, THREE.MeshStandardMaterial>();
function stdMat(key: string, opts: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  let m = texCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial(opts);
    texCache.set(key, m);
  }
  return m;
}

function boxMesh(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Build a decorative / structural object. Returns a group and optional collision shape. */
export function buildWorldObject(type: string, floating: boolean): { group: THREE.Group; collider?: { kind: 'cuboid' | 'cylinder'; hx: number; hy: number; hz?: number; y: number } } {
  const g = new THREE.Group();
  const concrete = stdMat('ob-concrete', { color: '#8b93a3', roughness: 0.8, metalness: 0.15 });
  const dark = stdMat('ob-dark', { color: '#1c2230', roughness: 0.55, metalness: 0.4 });
  const wood = stdMat('ob-wood', { color: '#8a6a4a', roughness: 0.9 });
  const leaf = stdMat('ob-leaf', { color: '#2f6b45', roughness: 0.9, flatShading: true });
  const rock = stdMat('ob-rock', { color: '#7d7368', roughness: 0.95, flatShading: true });
  const cyan = stdMat('ob-cyan', { color: '#00e5ff', emissive: '#00e5ff', emissiveIntensity: 1.2, roughness: 0.3 });
  const purple = stdMat('ob-purple', { color: '#8b5cf6', emissive: '#8b5cf6', emissiveIntensity: 1.2, roughness: 0.3 });
  const glass = stdMat('ob-glass', { color: '#3f7fbf', roughness: 0.15, metalness: 0.7 });

  switch (type) {
    case 'house_small': {
      g.add(boxMesh(9, 4.6, 9, 0, 2.3, 0, concrete));
      const roof = new THREE.Mesh(new THREE.ConeGeometry(7.4, 3, 4), wood);
      roof.position.y = 6;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      g.add(roof);
      return { group: g, collider: { kind: 'cuboid', hx: 4.5, hy: 2.3, y: 2.3 } };
    }
    case 'tower_glass': {
      g.add(boxMesh(12, 38, 12, 0, 19, 0, glass));
      g.add(boxMesh(13, 2, 13, 0, 38.5, 0, dark));
      g.add(boxMesh(0.8, 10, 0.8, 0, 44, 0, dark));
      const light = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 8), cyan);
      light.position.y = 49.5;
      g.add(light);
      return { group: g, collider: { kind: 'cuboid', hx: 6, hy: 19, y: 19 } };
    }
    case 'garage_bay': {
      g.add(boxMesh(16, 0.25, 16, 0, 0.12, 0, dark));
      for (const sx of [-1, 1]) {
        g.add(boxMesh(0.7, 5.2, 0.7, sx * 6.4, 2.6, 0, concrete));
        g.add(boxMesh(0.12, 4.4, 0.08, sx * 6.0, 2.6, 0.4, cyan));
      }
      g.add(boxMesh(13.6, 0.7, 0.9, 0, 5.3, 0, concrete));
      return { group: g };
    }
    case 'tree_pine': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 2, 6), wood);
      trunk.position.y = 1;
      g.add(trunk);
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.4 - i * 0.55, 3.4, 7), leaf);
        cone.position.y = 3 + i * 2;
        cone.castShadow = true;
        g.add(cone);
      }
      return { group: g, collider: { kind: 'cuboid', hx: 0.5, hy: 2, y: 2 } };
    }
    case 'tree_round': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 3.4, 6), wood);
      trunk.position.y = 1.7;
      g.add(trunk);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.8, 0), leaf);
      crown.position.y = 5;
      crown.castShadow = true;
      g.add(crown);
      return { group: g, collider: { kind: 'cuboid', hx: 0.5, hy: 1.7, y: 1.7 } };
    }
    case 'rock_boulder': {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(3.2, 0), rock);
      m.position.y = 1.9;
      m.scale.set(1.2, 0.85, 1);
      m.rotation.set(0.4, 0.8, 0.2);
      m.castShadow = true;
      g.add(m);
      return { group: g, collider: { kind: 'cuboid', hx: 3, hy: 1.8, y: 1.8 } };
    }
    case 'streetlight': {
      g.add(boxMesh(0.25, 8, 0.25, 0, 4, 0, dark));
      g.add(boxMesh(0.2, 0.2, 2.2, 0, 7.9, 1.0, dark));
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.9), stdMat('ob-lamp', { color: '#fff3d0', emissive: '#ffe9b8', emissiveIntensity: 1.4 }));
      lamp.position.set(0, 7.75, 1.9);
      g.add(lamp);
      return { group: g, collider: { kind: 'cuboid', hx: 0.25, hy: 4, y: 4 } };
    }
    case 'neon_arch': {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(9, 0.5, 6, 20, Math.PI), purple);
      arch.position.y = 0.2;
      g.add(arch);
      return { group: g };
    }
    case 'neon_sign': {
      g.add(boxMesh(0.4, 5, 0.4, 0, 2.5, 0, dark));
      g.add(boxMesh(6, 2.2, 0.3, 0, 5.6, 0, cyan));
      return { group: g, collider: { kind: 'cuboid', hx: 0.3, hy: 2.5, y: 2.5 } };
    }
    case 'parking_lot': {
      g.add(boxMesh(26, 0.22, 26, 0, 0.11, 0, dark));
      for (let i = -2; i <= 2; i++) {
        g.add(boxMesh(0.18, 0.04, 5, i * 4.4, 0.24, 8, stdMat('ob-line', { color: '#d7dbe3', roughness: 0.8 })));
      }
      return { group: g, collider: { kind: 'cuboid', hx: 13, hy: 0.13, y: 0.12 } };
    }
    case 'scenic_platform': {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(12, 11, 1, 18), concrete);
      pad.position.y = 0.5;
      pad.receiveShadow = true;
      g.add(pad);
      const rail = new THREE.Mesh(new THREE.TorusGeometry(11.4, 0.16, 5, 28), cyan);
      rail.rotation.x = Math.PI / 2;
      rail.position.y = 1.6;
      g.add(rail);
      return { group: g, collider: { kind: 'cylinder', hx: 11.5, hy: 0.6, y: 0.5 } };
    }
    case 'floating_island': {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(18, 17, 3, 12), stdMat('ob-isle-top', { color: '#4d3f86', roughness: 0.7, emissive: '#2a1a5c', emissiveIntensity: 0.4 }));
      top.position.y = -1.5;
      top.receiveShadow = true;
      g.add(top);
      const under = new THREE.Mesh(new THREE.ConeGeometry(17, 22, 10), rock);
      under.rotation.x = Math.PI;
      under.position.y = -14;
      g.add(under);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        const cr = new THREE.Mesh(new THREE.ConeGeometry(1.4, 6 + i, 5), i % 2 ? purple : cyan);
        cr.position.set(Math.cos(a) * 9, 3 + i, Math.sin(a) * 9);
        g.add(cr);
      }
      return { group: g, collider: { kind: 'cylinder', hx: 17, hy: 1.6, y: -1.6 } };
    }
    case 'crystal_spire': {
      const spire = new THREE.Mesh(new THREE.ConeGeometry(2.2, 14, 5), purple);
      spire.position.y = 7;
      spire.castShadow = true;
      g.add(spire);
      return { group: g, collider: { kind: 'cuboid', hx: 1.6, hy: 6, y: 6 } };
    }
    case 'billboard': {
      g.add(boxMesh(0.4, 6, 0.4, -3.5, 3, 0, dark));
      g.add(boxMesh(0.4, 6, 0.4, 3.5, 3, 0, dark));
      const panel = boxMesh(10, 4.4, 0.3, 0, 7.4, 0, cyan);
      g.add(panel);
      return { group: g, collider: { kind: 'cuboid', hx: 5, hy: 3, hz: 0.3, y: 3 } };
    }
    default: {
      g.add(boxMesh(3, 3, 3, 0, 1.5, 0, concrete));
      void floating;
      return { group: g, collider: { kind: 'cuboid', hx: 1.5, hy: 1.5, y: 1.5 } };
    }
  }
}

interface PieceRecord {
  obj: THREE.Object3D;
  colliders: RAPIER.Collider[];
  edgeId?: string;
}

export interface ForgeCallbacks {
  onChange?: () => void;
  onMessage?: (msg: string) => void;
}

export class RoadForge {
  readonly group = new THREE.Group();
  readonly previewGroup = new THREE.Group();
  active = false;
  cursor = { x: 0, y: 0, z: 0, yaw: 0 };
  state: ForgeState = {
    mode: 'road', tool: 'straight', objectType: 'house_small', width: 12, length: 44, elevation: 0, curvature: 0.45,
    curveDir: 1, lanes: 2, material: 'city', color: '#ffffff', lighting: false, barrier: false, snap: true,
  };
  roads: CustomRoad[] = [];
  objects: CustomObject[] = [];
  selectedId: string | null = null;
  pendingSpline: Vec3[] = [];
  snapped = false;
  private history: string[] = [];
  private future: string[] = [];
  private records = new Map<string, PieceRecord>();
  private physics: PhysicsWorld;
  private roadSystem: RoadSystem;
  private callbacks: ForgeCallbacks;
  private previewDirty = true;
  private previewMat: THREE.MeshBasicMaterial;
  private previewMatWarn: THREE.MeshBasicMaterial;

  constructor(physics: PhysicsWorld, roadSystem: RoadSystem, callbacks: ForgeCallbacks = {}) {
    this.physics = physics;
    this.roadSystem = roadSystem;
    this.callbacks = callbacks;
    this.group.name = 'roadforge';
    this.previewGroup.name = 'roadforge-preview';
    this.previewMat = new THREE.MeshBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    this.previewMatWarn = new THREE.MeshBasicMaterial({ color: '#ff4fd8', transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
  }

  get preview(): THREE.Group {
    return this.previewGroup;
  }

  activate(x: number, y: number, z: number, yaw: number): void {
    this.active = true;
    this.cursor = { x, y, z, yaw };
    this.selectedId = null;
    this.pendingSpline = [];
    this.previewDirty = true;
  }

  deactivate(): void {
    this.active = false;
    this.pendingSpline = [];
    this.selectedId = null;
    this.previewGroup.clear();
  }

  setTool(tool: ForgeTool): void {
    this.state.mode = 'road';
    this.state.tool = tool;
    this.pendingSpline = [];
    if (tool === 'bridge') this.state.elevation = Math.max(this.state.elevation, 9);
    else if (tool === 'ramp') { this.state.elevation = this.state.elevation > 0 ? this.state.elevation : 6; this.state.barrier = true; }
    else if (tool === 'floating') this.state.elevation = Math.max(this.state.elevation, 24);
    else if (tool === 'tunnel') { this.state.elevation = 0; this.state.barrier = true; }
    else this.state.elevation = 0;
    if (tool === 'bridge' || tool === 'floating') this.state.barrier = true;
    if (tool === 'floating' || tool === 'loop') this.state.material = 'sky';
    this.previewDirty = true;
  }

  setObjectType(type: string): void {
    this.state.mode = 'object';
    this.state.objectType = type;
    this.pendingSpline = [];
    this.previewDirty = true;
  }

  setState(patch: Partial<ForgeState>): void {
    this.state = { ...this.state, ...patch };
    this.state.width = clamp(this.state.width, 4, 36);
    this.state.length = clamp(this.state.length, 8, 160);
    this.state.elevation = clamp(this.state.elevation, 0, 90);
    this.state.curvature = clamp(this.state.curvature, -1, 1);
    this.state.lanes = clamp(Math.round(this.state.lanes), 1, 4);
    this.previewDirty = true;
  }

  rotateCursor(step: number): void {
    this.cursor.yaw += step;
    this.previewDirty = true;
  }

  /** Move the cursor to a new ground position (from a pointer ray). */
  setCursorFromRay(origin: THREE.Vector3, dir: THREE.Vector3): boolean {
    const hit = this.physics.raycast(origin, dir, 1200);
    if (!hit) return false;
    this.cursor.x = hit.point.x;
    this.cursor.y = hit.point.y;
    this.cursor.z = hit.point.z;
    this.snapCursor();
    return true;
  }

  /** Move the cursor horizontally and re-drop it onto the ground. */
  moveCursor(dx: number, dz: number): void {
    const nx = this.cursor.x + dx;
    const nz = this.cursor.z + dz;
    const hit = this.physics.groundBelow(nx, this.cursor.y + 80, nz, 220);
    if (!hit) return;
    this.cursor.x = hit.point.x;
    this.cursor.y = hit.point.y;
    this.cursor.z = hit.point.z;
    this.snapCursor();
  }

  private snapCursor(): void {
    const s = this.state;
    this.snapped = false;
    if (s.snap) {
      // Road connection snapping: align to the nearest custom road endpoint or base road sample.
      let best: { x: number; y: number; z: number; yaw: number; d: number } | null = null;
      for (const rec of this.records.values()) {
        if (!rec.edgeId) continue;
        const s2 = this.roadSystem.samplesByRoad.get(rec.edgeId) ?? this.roads.find((r) => r.id === rec.edgeId)?.points;
        void s2;
      }
      // Check both ends of every custom road.
      for (const road of this.roads) {
        const ends: [Vec3, Vec3][] = road.points.length >= 2
          ? [[road.points[0], road.points[1]], [road.points[road.points.length - 1], road.points[road.points.length - 2]]]
          : [];
        for (const [p, q] of ends) {
          const d = Math.hypot(p.x - this.cursor.x, p.z - this.cursor.z);
          if (d < 9 && (!best || d < best.d)) {
            // Direction pointing away from the connection so pieces chain naturally.
            const yaw = Math.atan2(p.x - q.x, p.z - q.z);
            best = { x: p.x, y: p.y - 0.2, z: p.z, yaw, d };
          }
        }
      }
      const near = this.roadSystem.nearestRoad(this.cursor.x, this.cursor.z);
      if (near && near.dist < 8) {
        const d = near.dist + 0.5;
        if (!best || d < best.d) {
          best = { x: near.sample.x, y: near.sample.y - 0.2, z: near.sample.z, yaw: Math.atan2(near.sample.tx, near.sample.tz), d };
        }
      }
      if (best) {
        this.cursor.x = best.x;
        this.cursor.z = best.z;
        this.cursor.y = best.y;
        this.cursor.yaw = best.yaw;
        this.snapped = true;
        return;
      }
      // Grid snapping.
      this.cursor.x = Math.round(this.cursor.x / 2) * 2;
      this.cursor.z = Math.round(this.cursor.z / 2) * 2;
    }
  }

  private baseY(): number {
    return this.cursor.y + 0.25;
  }

  /** Candidate pieces for the current tool at the cursor. */
  candidatePieces(): { points: Vec3[]; closed: boolean; thickness: number; tunnel?: boolean }[] {
    const s = this.state;
    const cx = this.cursor.x;
    const cz = this.cursor.z;
    const cy = this.cursor.y;
    const yaw = this.cursor.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = -fz;
    const rz = fx;
    const deck = (h: number) => cy + Math.max(0.25, h);
    switch (s.tool) {
      case 'straight':
        return [{ points: [{ x: cx, y: cy + 0.25, z: cz }, { x: cx + fx * s.length, y: cy + 0.25, z: cz + fz * s.length }], closed: false, thickness: 0 }];
      case 'bridge': {
        const y = deck(s.elevation);
        return [{ points: [{ x: cx, y, z: cz }, { x: cx + fx * s.length, y, z: cz + fz * s.length }], closed: false, thickness: 0.9 }];
      }
      case 'floating': {
        const y = deck(s.elevation);
        return [{ points: [{ x: cx, y, z: cz }, { x: cx + fx * s.length, y, z: cz + fz * s.length }], closed: false, thickness: 1.0 }];
      }
      case 'ramp': {
        const y0 = cy + 0.25;
        const y1 = cy + 0.25 + s.elevation;
        return [{ points: [{ x: cx, y: y0, z: cz }, { x: cx + fx * s.length, y: y1, z: cz + fz * s.length }], closed: false, thickness: 0.8 }];
      }
      case 'tunnel':
        return [{ points: [{ x: cx, y: cy + 0.25, z: cz }, { x: cx + fx * s.length, y: cy + 0.25, z: cz + fz * s.length }], closed: false, thickness: 0, tunnel: true }];
      case 'curve': {
        const pts: Vec3[] = [];
        const total = s.curvature * 1.5 * s.curveDir;
        const segs = 8;
        let hx = cx;
        let hz = cz;
        let hYaw = yaw;
        const step = s.length / segs;
        pts.push({ x: hx, y: cy + 0.25, z: hz });
        for (let i = 0; i < segs; i++) {
          hYaw += total / segs;
          hx += Math.sin(hYaw) * step;
          hz += Math.cos(hYaw) * step;
          pts.push({ x: hx, y: cy + 0.25, z: hz });
        }
        return [{ points: pts, closed: false, thickness: 0 }];
      }
      case 'loop':
      case 'roundabout': {
        const radius = Math.max(s.width * (s.tool === 'roundabout' ? 1.5 : 1.2), s.length / (Math.PI * 2));
        const y = s.tool === 'roundabout' ? cy + 0.25 : deck(Math.max(s.elevation, 0.25));
        const pts: Vec3[] = [];
        const n = 14;
        const centerX = s.tool === 'roundabout' ? cx : cx + fx * radius;
        const centerZ = s.tool === 'roundabout' ? cz : cz + fz * radius;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + yaw;
          pts.push({ x: centerX + Math.sin(a) * radius, y, z: centerZ + Math.cos(a) * radius });
        }
        return [{ points: pts, closed: true, thickness: s.tool === 'loop' ? 0.8 : 0 }];
      }
      case 'intersection': {
        const half = s.length / 2;
        const y = cy + 0.25;
        return [
          { points: [{ x: cx - rx * half, y, z: cz - rz * half }, { x: cx + rx * half, y, z: cz + rz * half }], closed: false, thickness: 0 },
          { points: [{ x: cx - fx * half, y: y + 0.02, z: cz - fz * half }, { x: cx + fx * half, y: y + 0.02, z: cz + fz * half }], closed: false, thickness: 0 },
        ];
      }
      case 'spline': {
        const pts = [...this.pendingSpline, { x: cx, y: this.baseY(), z: cz }];
        if (pts.length < 2) return [];
        return [{ points: pts, closed: false, thickness: 0 }];
      }
    }
    return [];
  }

  private previewMaterial(): THREE.MeshBasicMaterial {
    return this.state.snap || true ? this.previewMat : this.previewMatWarn;
  }

  /** Rebuild the translucent placement preview. Call when the cursor or settings change. */
  updatePreview(): void {
    this.previewDirty = false;
    this.previewGroup.clear();
    if (!this.active) return;
    if (this.state.mode === 'object') {
      const def = OBJECT_LIBRARY.find((o) => o.id === this.state.objectType);
      const built = buildWorldObject(this.state.objectType, !!def?.floating);
      built.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.material = this.previewMaterial();
          m.castShadow = false;
        }
      });
      const y = this.objectBaseY(!!def?.floating);
      built.group.position.set(this.cursor.x, y, this.cursor.z);
      built.group.rotation.y = this.cursor.yaw;
      this.previewGroup.add(built.group);
      return;
    }
    const pieces = this.candidatePieces();
    for (const p of pieces) {
      const poly = sampleSpline(p.points, p.closed, 10);
      const samples = buildSamples(poly, 6, p.closed);
      if (samples.length < 2) continue;
      const ribbon = buildRibbon(samples, this.state.width, 0.03, p.thickness);
      const mesh = new THREE.Mesh(ribbonGeometry(ribbon), this.previewMaterial());
      this.previewGroup.add(mesh);
    }
    // Pending spline points marker.
    for (const p of this.pendingSpline) {
      const marker = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), this.previewMatWarn);
      marker.position.set(p.x, p.y + 0.5, p.z);
      this.previewGroup.add(marker);
    }
  }

  updateIfDirty(): void {
    if (this.previewDirty) this.updatePreview();
  }

  private objectBaseY(floating: boolean): number {
    if (floating) return this.cursor.y + Math.max(18, this.state.elevation);
    return this.cursor.y;
  }

  /** Place the current road piece or object. */
  place(): boolean {
    if (!this.active) return false;
    if (this.state.mode === 'object') {
      this.pushHistory();
      const def = OBJECT_LIBRARY.find((o) => o.id === this.state.objectType);
      const obj: CustomObject = {
        id: makeUuidLike('obj'), type: this.state.objectType, x: this.cursor.x,
        y: this.objectBaseY(!!def?.floating), z: this.cursor.z, rotY: this.cursor.yaw, scale: 1,
      };
      this.objects.push(obj);
      this.spawnObject(obj);
      this.afterMutation();
      return true;
    }
    const tool = this.state.tool;
    if (tool === 'spline') {
      this.pendingSpline.push({ x: this.cursor.x, y: this.baseY(), z: this.cursor.z });
      this.previewDirty = true;
      this.callbacks.onMessage?.(`Spline points: ${this.pendingSpline.length}. Press FINISH to build.`);
      return true;
    }
    const pieces = this.candidatePieces();
    if (pieces.length === 0) return false;
    this.pushHistory();
    const s = this.state;
    for (const p of pieces) {
      const road: CustomRoad = {
        id: makeUuidLike('road'), tool, points: p.points.map((pt) => ({ ...pt })), closed: p.closed, width: s.width, lanes: s.lanes,
        style: s.material, color: s.color, lighting: s.lighting, barrier: s.barrier || p.thickness > 0, thickness: p.thickness,
      };
      this.roads.push(road);
      this.spawnRoad(road, p.tunnel);
    }
    this.afterMutation();
    return true;
  }

  finishSpline(): void {
    if (this.pendingSpline.length < 2) {
      this.callbacks.onMessage?.('Add at least two spline points first.');
      return;
    }
    this.pushHistory();
    const s = this.state;
    const road: CustomRoad = {
      id: makeUuidLike('road'), tool: 'spline', points: this.pendingSpline.map((p) => ({ ...p })), closed: false,
      width: s.width, lanes: s.lanes, style: s.material, color: s.color, lighting: s.lighting, barrier: s.barrier, thickness: 0,
    };
    this.roads.push(road);
    this.pendingSpline = [];
    this.spawnRoad(road, false);
    this.afterMutation();
  }

  cancelSpline(): void {
    this.pendingSpline = [];
    this.previewDirty = true;
  }

  private afterMutation(): void {
    this.selectedId = null;
    this.previewDirty = true;
    this.callbacks.onChange?.();
  }

  /** Build and register the mesh + collider + nav edge for a road. */
  private spawnRoad(road: CustomRoad, tunnel = false): void {
    const poly = sampleSpline(road.points, road.closed, 12);
    const samples = buildSamples(poly, 6, road.closed);
    if (samples.length < 2) return;
    const ribbon = buildRibbon(samples, road.width, 0.03, road.thickness);
    const geo = ribbonGeometry(ribbon);
    // Use the local frame of the road mesh.
    geo.translate(0, 0, 0);
    const mesh = new THREE.Mesh(geo, getCustomRoadMaterial(road.style, road.lanes, road.color, road.lighting));
    mesh.receiveShadow = true;
    const grp = new THREE.Group();
    grp.add(mesh);
    if (road.barrier || road.thickness > 0) {
      const barrier = new THREE.Mesh(buildBarrierGeometry(samples, road.width, road.thickness > 0 ? 1.0 : 0.8), getCustomRoadMaterial(road.style, road.lanes, road.color, road.lighting));
      grp.add(barrier);
    }
    if (tunnel) {
      const ribMat = stdMat('tunnel-rib', { color: '#3a4356', roughness: 0.6, metalness: 0.4 });
      const step = Math.max(1, Math.floor(samples.length / Math.max(1, Math.floor((samples[samples.length - 1].dist) / 9))));
      for (let i = 0; i < samples.length; i += step) {
        const s = samples[i];
        const rib = new THREE.Mesh(new THREE.TorusGeometry(road.width * 0.62, 0.35, 6, 14, Math.PI), ribMat);
        rib.position.set(s.x, s.y + 0.2, s.z);
        rib.rotation.y = Math.atan2(s.tx, s.tz);
        grp.add(rib);
      }
    }
    grp.matrixAutoUpdate = false;
    grp.updateMatrix();
    this.group.add(grp);

    const collider = this.physics.addTrimesh(new Float32Array(ribbon.positions), new Uint32Array(ribbon.indices), {
      kind: 'custom', style: road.style, grip: 1.0, ownerId: road.id,
    });
    const edge: NavEdge = this.roadSystem.addCustomEdge(road.id, road.style, road.width, road.lanes, samples, road.closed);
    void edge;
    this.records.set(road.id, { obj: grp, colliders: [collider], edgeId: road.id });
  }

  private spawnObject(obj: CustomObject): void {
    const def = OBJECT_LIBRARY.find((o) => o.id === obj.type);
    const built = buildWorldObject(obj.type, !!def?.floating);
    built.group.position.set(obj.x, obj.y, obj.z);
    built.group.rotation.y = obj.rotY;
    built.group.scale.setScalar(obj.scale);
    this.group.add(built.group);
    const colliders: RAPIER.Collider[] = [];
    if (built.collider) {
      const c = built.collider;
      const meta = { kind: 'object' as const, grip: 0.95, ownerId: obj.id };
      if (c.kind === 'cylinder') {
        colliders.push(this.physics.addCylinder((c.hy ?? 1) * obj.scale, c.hx * obj.scale, { x: obj.x, y: obj.y + c.y * obj.scale, z: obj.z }, meta));
      } else {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, obj.rotY, 0));
        colliders.push(this.physics.addCuboid(c.hx * obj.scale, c.hy * obj.scale, (c.hz ?? c.hx) * obj.scale, { x: obj.x, y: obj.y + c.y * obj.scale, z: obj.z }, { x: q.x, y: q.y, z: q.z, w: q.w }, meta));
      }
    }
    this.records.set(obj.id, { obj: built.group, colliders });
  }

  private removeRecord(id: string): void {
    const rec = this.records.get(id);
    if (!rec) return;
    for (const c of rec.colliders) this.physics.removeCollider(c);
    if (rec.edgeId) this.roadSystem.removeCustomEdge(rec.edgeId);
    rec.obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    rec.obj.removeFromParent();
    this.records.delete(id);
  }

  /** Rebuild every piece from the data arrays (after load, undo or redo). */
  rebuildAll(): void {
    for (const id of [...this.records.keys()]) this.removeRecord(id);
    for (const road of this.roads) this.spawnRoad(road, road.tool === 'tunnel');
    for (const obj of this.objects) this.spawnObject(obj);
    this.selectedId = null;
    this.previewDirty = true;
    this.callbacks.onChange?.();
  }

  /** Select the closest placed road or object to the cursor. */
  selectNearCursor(): string | null {
    let best: { id: string; d: number } | null = null;
    for (const obj of this.objects) {
      const def = OBJECT_LIBRARY.find((o) => o.id === obj.type);
      const d = Math.max(0, Math.hypot(obj.x - this.cursor.x, obj.z - this.cursor.z) - (def?.radius ?? 4));
      if (d < 8 && (!best || d < best.d)) best = { id: obj.id, d };
    }
    for (const road of this.roads) {
      for (const p of road.points) {
        const d = Math.hypot(p.x - this.cursor.x, p.z - this.cursor.z) - road.width * 0.5;
        if (d < 8 && (!best || d < best.d)) best = { id: road.id, d };
      }
    }
    this.selectedId = best?.id ?? null;
    if (this.selectedId) {
      this.callbacks.onMessage?.(`Selected ${this.describe(this.selectedId)}`);
    } else {
      this.callbacks.onMessage?.('Nothing near the cursor to select.');
    }
    return this.selectedId;
  }

  describe(id: string): string {
    const r = this.roads.find((x) => x.id === id);
    if (r) return `${r.tool} road`;
    const o = this.objects.find((x) => x.id === id);
    if (o) return OBJECT_LIBRARY.find((d) => d.id === o.type)?.name ?? o.type;
    return 'piece';
  }

  deleteSelected(): boolean {
    if (!this.selectedId) {
      this.callbacks.onMessage?.('Select a piece first.');
      return false;
    }
    this.pushHistory();
    const id = this.selectedId;
    this.roads = this.roads.filter((r) => r.id !== id);
    this.objects = this.objects.filter((o) => o.id !== id);
    this.selectedId = null;
    this.rebuildAll();
    return true;
  }

  duplicateSelected(): boolean {
    if (!this.selectedId) {
      this.callbacks.onMessage?.('Select a piece first.');
      return false;
    }
    this.pushHistory();
    const id = this.selectedId;
    const road = this.roads.find((r) => r.id === id);
    if (road) {
      const fwdX = Math.sin(this.cursor.yaw);
      const fwdZ = Math.cos(this.cursor.yaw);
      const offset = (road.width + 6);
      const copy: CustomRoad = {
        ...road, id: makeUuidLike('road'),
        points: road.points.map((p) => ({ x: p.x + fwdX * offset, y: p.y, z: p.z + fwdZ * offset })),
      };
      this.roads.push(copy);
      this.selectedId = copy.id;
      this.rebuildAll();
      return true;
    }
    const obj = this.objects.find((o) => o.id === id);
    if (obj) {
      const copy: CustomObject = { ...obj, id: makeUuidLike('obj'), x: obj.x + 10, z: obj.z + 10 };
      this.objects.push(copy);
      this.selectedId = copy.id;
      this.rebuildAll();
      return true;
    }
    return false;
  }

  /** Move the selected piece to the cursor. */
  moveSelectedToCursor(): boolean {
    if (!this.selectedId) {
      this.callbacks.onMessage?.('Select a piece first.');
      return false;
    }
    this.pushHistory();
    const id = this.selectedId;
    const obj = this.objects.find((o) => o.id === id);
    if (obj) {
      const dy = obj.y - Math.max(obj.y, this.cursor.y);
      obj.x = this.cursor.x;
      obj.z = this.cursor.z;
      // Keep floating objects at their height above the new ground.
      const def = OBJECT_LIBRARY.find((o) => o.id === obj.type);
      obj.y = def?.floating ? this.objectBaseY(true) : this.cursor.y;
      void dy;
      this.rebuildAll();
      return true;
    }
    const road = this.roads.find((r) => r.id === id);
    if (road && road.points.length > 0) {
      const dx = this.cursor.x - road.points[0].x;
      const dz = this.cursor.z - road.points[0].z;
      const dy = this.cursor.y + 0.25 - road.points[0].y;
      for (const p of road.points) {
        p.x += dx;
        p.z += dz;
        p.y += dy;
      }
      this.rebuildAll();
      return true;
    }
    return false;
  }

  rotateSelected(dir: number): boolean {
    if (!this.selectedId) return false;
    this.pushHistory();
    const angle = dir * (Math.PI / 8);
    const obj = this.objects.find((o) => o.id === this.selectedId);
    if (obj) {
      obj.rotY += angle;
      this.rebuildAll();
      return true;
    }
    const road = this.roads.find((r) => r.id === this.selectedId);
    if (road && road.points.length > 0) {
      const ox = road.points[0].x;
      const oz = road.points[0].z;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      for (const p of road.points) {
        const dx = p.x - ox;
        const dz = p.z - oz;
        p.x = ox + dx * cos + dz * sin;
        p.z = oz - dx * sin + dz * cos;
      }
      this.rebuildAll();
      return true;
    }
    return false;
  }

  scaleSelected(factor: number): boolean {
    if (!this.selectedId) return false;
    const obj = this.objects.find((o) => o.id === this.selectedId);
    if (!obj) {
      this.callbacks.onMessage?.('Scaling applies to placed objects.');
      return false;
    }
    this.pushHistory();
    obj.scale = clamp(obj.scale * factor, 0.4, 3);
    this.rebuildAll();
    return true;
  }

  // --- History ---------------------------------------------------------------

  private snapshot(): string {
    return JSON.stringify({ version: 1, roads: this.roads, objects: this.objects });
  }

  private pushHistory(): void {
    this.history.push(this.snapshot());
    if (this.history.length > 40) this.history.shift();
    this.future = [];
  }

  private restore(json: string): void {
    const data = validateCustomWorld(JSON.parse(json));
    this.roads = data.roads;
    this.objects = data.objects;
    this.pendingSpline = [];
    this.rebuildAll();
  }

  undo(): boolean {
    if (this.history.length === 0) {
      this.callbacks.onMessage?.('Nothing to undo.');
      return false;
    }
    this.future.push(this.snapshot());
    const prev = this.history.pop()!;
    this.restore(prev);
    return true;
  }

  redo(): boolean {
    if (this.future.length === 0) {
      this.callbacks.onMessage?.('Nothing to redo.');
      return false;
    }
    this.history.push(this.snapshot());
    const next = this.future.pop()!;
    this.restore(next);
    return true;
  }

  clearAll(): void {
    this.pushHistory();
    this.roads = [];
    this.objects = [];
    this.rebuildAll();
  }

  // --- Data -----------------------------------------------------------------

  exportData(): CustomWorldData {
    return { version: 1, roads: this.roads, objects: this.objects };
  }

  /** Replace the world with validated data (used by load, import and snapshots). */
  loadData(raw: unknown): boolean {
    const data = validateCustomWorld(raw);
    this.history = [];
    this.future = [];
    this.roads = data.roads;
    this.objects = data.objects;
    this.pendingSpline = [];
    this.rebuildAll();
    return true;
  }

  get pieceCount(): number {
    return this.roads.length + this.objects.length;
  }
}

/** Validate arbitrary data as a custom world. Drops malformed entries. */
export function validateCustomWorld(raw: unknown): CustomWorldData {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const styles: RoadStyle[] = ['city', 'arterial', 'highway', 'desert', 'mountain', 'sky', 'neon', 'void'];
  const tools: ForgeTool[] = ['straight', 'curve', 'spline', 'intersection', 'roundabout', 'bridge', 'tunnel', 'ramp', 'floating', 'loop'];
  const roads: CustomRoad[] = [];
  if (Array.isArray(r.roads)) {
    for (const item of r.roads.slice(0, 400)) {
      if (!item || typeof item !== 'object') continue;
      const x = item as Record<string, unknown>;
      if (typeof x.id !== 'string' || !Array.isArray(x.points) || x.points.length < 2) continue;
      const pts: Vec3[] = [];
      let ok = true;
      for (const p of (x.points as unknown[]).slice(0, 60)) {
        if (!p || typeof p !== 'object') { ok = false; break; }
        const q = p as Record<string, unknown>;
        if (typeof q.x !== 'number' || typeof q.y !== 'number' || typeof q.z !== 'number' || !Number.isFinite(q.x) || !Number.isFinite(q.y) || !Number.isFinite(q.z)) { ok = false; break; }
        pts.push({ x: clamp(q.x, -1400, 1400), y: clamp(q.y, -60, 400), z: clamp(q.z, -1400, 1400) });
      }
      if (!ok || pts.length < 2) continue;
      roads.push({
        id: x.id,
        tool: tools.includes(x.tool as ForgeTool) ? (x.tool as ForgeTool) : 'straight',
        points: pts,
        closed: !!x.closed,
        width: typeof x.width === 'number' ? clamp(x.width, 4, 36) : 12,
        lanes: typeof x.lanes === 'number' ? clamp(Math.round(x.lanes), 1, 4) : 2,
        style: styles.includes(x.style as RoadStyle) ? (x.style as RoadStyle) : 'city',
        color: typeof x.color === 'string' ? x.color : '#ffffff',
        lighting: !!x.lighting,
        barrier: !!x.barrier,
        thickness: typeof x.thickness === 'number' ? clamp(x.thickness, 0, 2) : 0,
      });
    }
  }
  const objects: CustomObject[] = [];
  if (Array.isArray(r.objects)) {
    for (const item of r.objects.slice(0, 600)) {
      if (!item || typeof item !== 'object') continue;
      const x = item as Record<string, unknown>;
      if (typeof x.id !== 'string' || typeof x.type !== 'string' || !OBJECT_LIBRARY.some((o) => o.id === x.type)) continue;
      if (typeof x.x !== 'number' || typeof x.y !== 'number' || typeof x.z !== 'number') continue;
      objects.push({
        id: x.id, type: x.type, x: clamp(x.x, -1400, 1400), y: clamp(x.y, -60, 400), z: clamp(x.z, -1400, 1400),
        rotY: typeof x.rotY === 'number' ? x.rotY : 0,
        scale: typeof x.scale === 'number' ? clamp(x.scale, 0.4, 3) : 1,
      });
    }
  }
  return { version: 1, roads, objects };
}
