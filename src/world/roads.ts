// Builds the drivable road network: meshes, textures, barriers, physics colliders and nav data.
import * as THREE from 'three';
import { ROADS, ROAD_STYLES, type RoadDef, type RoadStyle, regionAt, groundHeight } from './worldConfig';
import { buildRibbon, buildSamples, sampleSpline, type RoadSample, type Vec3 } from '../utilities/spline';
import type { PhysicsWorld } from '../physics/physics';
import { createRng } from '../utilities/math';

export interface NavEdge {
  id: string;
  roadId: string;
  style: RoadStyle;
  width: number;
  lanes: number;
  samples: RoadSample[];
  length: number;
  closed: boolean;
  /** Extra low-priority roads (ramps, town streets) are skipped by most AI traffic. */
  minor: boolean;
  realityOnly?: 'cyber' | 'void';
}

export interface RealityRoadHandle {
  id: string;
  group: THREE.Group;
  collider: ReturnType<PhysicsWorld['addCuboid']> | ReturnType<PhysicsWorld['addTrimesh']>;
}

const TEX_CACHE = new Map<string, THREE.CanvasTexture>();
const MAT_CACHE = new Map<string, THREE.MeshStandardMaterial>();
const BARRIER_MAT_CACHE = new Map<string, THREE.MeshStandardMaterial>();

function makeRoadTexture(style: RoadStyle, lanes: number): THREE.CanvasTexture {
  const key = `${style}:${lanes}`;
  const cached = TEX_CACHE.get(key);
  if (cached) return cached;
  const s = ROAD_STYLES[style];
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = s.color;
  g.fillRect(0, 0, 128, 256);
  // Subtle surface streaks.
  const rng = createRng(style.length * 97 + lanes * 13);
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(255,255,255,${0.015 + rng() * 0.03})`;
    g.fillRect(rng() * 128, rng() * 256, 1 + rng() * 2, 8 + rng() * 26);
  }
  // Edge lines.
  g.fillStyle = s.line;
  g.globalAlpha = 0.85;
  g.fillRect(7, 0, 4, 256);
  g.fillRect(117, 0, 4, 256);
  // Centre dashes for two-lane roads, or double centre line for wide ones.
  if (lanes >= 2) {
    g.fillStyle = s.line;
    for (let y = 16; y < 256; y += 64) g.fillRect(61, y, 6, 34);
  }
  g.globalAlpha = 1;
  if (style === 'neon' || style === 'void' || style === 'sky') {
    g.fillStyle = s.emissive;
    g.globalAlpha = 0.5;
    g.fillRect(0, 0, 128, 6);
    g.fillRect(0, 250, 128, 6);
    g.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  TEX_CACHE.set(key, tex);
  return tex;
}

function roadMaterial(style: RoadStyle, lanes: number): THREE.MeshStandardMaterial {
  const key = `${style}:${lanes}`;
  let mat = MAT_CACHE.get(key);
  if (mat) return mat;
  const s = ROAD_STYLES[style];
  const tex = makeRoadTexture(style, lanes);
  const glowing = s.emissiveIntensity > 0;
  mat = new THREE.MeshStandardMaterial({
    map: tex,
    color: 0xffffff,
    roughness: glowing ? 0.35 : 0.88,
    metalness: glowing ? 0.3 : 0.05,
    emissive: new THREE.Color(s.emissive),
    emissiveMap: glowing ? tex : null,
    emissiveIntensity: s.emissiveIntensity,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  MAT_CACHE.set(key, mat);
  return mat;
}

function barrierMaterial(style: RoadStyle): THREE.MeshStandardMaterial {
  let mat = BARRIER_MAT_CACHE.get(style);
  if (mat) return mat;
  const s = ROAD_STYLES[style];
  const glowing = style === 'neon' || style === 'void' || style === 'sky';
  mat = new THREE.MeshStandardMaterial({
    color: glowing ? s.emissive : style === 'city' || style === 'arterial' ? '#6b7383' : '#8a8f99',
    emissive: new THREE.Color(glowing ? s.emissive : '#000000'),
    emissiveIntensity: glowing ? 1.2 : 0,
    roughness: 0.6,
    metalness: glowing ? 0.2 : 0.5,
    side: THREE.DoubleSide,
  });
  BARRIER_MAT_CACHE.set(style, mat);
  return mat;
}

function ribbonGeometry(data: ReturnType<typeof buildRibbon>): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Vertical barrier walls along both sides of a road. */
export function buildBarrierGeometry(samples: RoadSample[], width: number, height: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const off = width / 2 + 0.3;
  let v = 0;
  for (const side of [1, -1]) {
    const start = v;
    for (const s of samples) {
      const x = s.x + s.nx * off * side;
      const z = s.z + s.nz * off * side;
      pos.push(x, s.y, z, x, s.y + height, z);
      if (v > start) {
        const a = (v - 1) * 2;
        const b = v * 2;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
      v++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

const CUSTOM_MAT_CACHE = new Map<string, THREE.MeshStandardMaterial>();

/** Material for player-built roads: same texture family, custom tint and optional glow. */
export function getCustomRoadMaterial(style: RoadStyle, lanes: number, color: string, lighting: boolean): THREE.MeshStandardMaterial {
  const key = `${style}:${lanes}:${color}:${lighting}`;
  const cached = CUSTOM_MAT_CACHE.get(key);
  if (cached) return cached;
  const mat = roadMaterial(style, lanes).clone();
  mat.color.set(color || '#ffffff');
  if (lighting) {
    mat.emissive = new THREE.Color(color || '#00e5ff');
    mat.emissiveIntensity = 1.0;
    mat.roughness = 0.4;
  } else {
    mat.emissive = new THREE.Color(ROAD_STYLES[style].emissive);
    mat.emissiveIntensity = ROAD_STYLES[style].emissiveIntensity * 0.35;
  }
  CUSTOM_MAT_CACHE.set(key, mat);
  return mat;
}

export { barrierMaterial, ribbonGeometry };

export function sampleRoadDef(def: RoadDef, spacing = 6): RoadSample[] {
  const pts: Vec3[] = def.points.map((p) => ({
    x: p.x,
    z: p.z,
    y: p.y !== undefined ? p.y : groundHeight(p.x, p.z) + 0.2,
  }));
  const poly = sampleSpline(pts, !!def.closed, 14);
  return buildSamples(poly, spacing, !!def.closed);
}

export class RoadSystem {
  readonly group = new THREE.Group();
  readonly edges: NavEdge[] = [];
  readonly samplesByRoad = new Map<string, RoadSample[]>();
  private physics: PhysicsWorld;
  private baseCollider: ReturnType<PhysicsWorld['addTrimesh']> | null = null;
  private realityRoads = new Map<string, RealityRoadHandle>();
  private sampleGrid = new Map<string, { x: number; z: number; half: number }[]>()
  private static readonly GRID = 60;

  constructor(physics: PhysicsWorld) {
    this.physics = physics;
    this.group.name = 'roads';
  }

  /** Build all roads. Reality-only roads are created but disabled until their reality is active. */
  build(): void {
    const basePos: number[] = [];
    const baseIdx: number[] = [];
    let baseVertex = 0;
    const rng = createRng(4242);

    for (const def of ROADS) {
      const samples = sampleRoadDef(def);
      if (samples.length < 2) continue;
      this.samplesByRoad.set(def.id, samples);
      // Spatial hash for fast road-proximity tests (scatter placement, AI).
      for (const s of samples) {
        const gx = Math.floor(s.x / RoadSystem.GRID);
        const gz = Math.floor(s.z / RoadSystem.GRID);
        const key = `${gx}:${gz}`;
        let cell = this.sampleGrid.get(key);
        if (!cell) {
          cell = [];
          this.sampleGrid.set(key, cell);
        }
        cell.push({ x: s.x, z: s.z, half: def.width / 2 });
      }
      const yJitter = def.closed ? 0.012 : 0.008 + rng() * 0.02;
      const raised = def.kind === 'bridge' || def.kind === 'ramp' || def.kind === 'path' || def.style === 'sky' || def.style === 'neon' || def.style === 'void';
      const thickness = raised ? 0.7 : 0;

      // Give every road a tiny unique lift so crossings do not z-fight.
      const lifted = samples.map((s) => ({ ...s, y: s.y + yJitter }));
      const ribbon = buildRibbon(lifted, def.width, 0.02, thickness);
      const geo = ribbonGeometry(ribbon);
      const mesh = new THREE.Mesh(geo, roadMaterial(def.style, def.lanes));
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();

      const roadGroup = new THREE.Group();
      roadGroup.add(mesh);

      if (def.barrier || raised) {
        const barrier = new THREE.Mesh(buildBarrierGeometry(lifted, def.width, raised ? 1.0 : 0.8), barrierMaterial(def.style));
        roadGroup.add(barrier);
      }

      // Collect collision triangles.
      const positions = ribbon.positions;
      const indices = ribbon.indices;
      if (def.realityOnly) {
        const col = this.physics.addTrimesh(new Float32Array(positions), new Uint32Array(indices), {
          kind: 'reality-road', region: def.region, style: def.style, grip: 1.0, ownerId: def.id,
        });
        roadGroup.visible = false;
        this.physics.setEnabled(col, false);
        this.realityRoads.set(def.id, { id: def.id, group: roadGroup, collider: col });
      } else {
        for (let i = 0; i < positions.length; i++) basePos.push(positions[i]);
        for (let i = 0; i < indices.length; i++) baseIdx.push(indices[i] + baseVertex);
        baseVertex += positions.length / 3;
      }
      this.group.add(roadGroup);

      if (!def.realityOnly) {
        const last = samples[samples.length - 1];
        this.edges.push({
          id: def.id, roadId: def.id, style: def.style, width: def.width, lanes: def.lanes, samples,
          length: last.dist, closed: !!def.closed,
          minor: def.kind === 'ramp' || def.kind === 'roundabout' || def.id.includes('town') || def.id.includes('village'),
        });
      }
    }

    this.baseCollider = this.physics.addTrimesh(new Float32Array(basePos), new Uint32Array(baseIdx), {
      kind: 'road', grip: 1.0, ownerId: 'base',
    });
  }

  /** Toggle the roads that exist only in Cyber or Void reality. Returns the active reality ids. */
  setReality(active: 'origin' | 'cyber' | 'void'): string[] {
    const activeIds: string[] = [];
    for (const def of ROADS) {
      if (!def.realityOnly) continue;
      const handle = this.realityRoads.get(def.id);
      if (!handle) continue;
      const on = def.realityOnly === active;
      handle.group.visible = on;
      this.physics.setEnabled(handle.collider, on);
      if (on) activeIds.push(def.id);
    }
    return activeIds;
  }

  getRealityGroup(): THREE.Group {
    return this.group;
  }

  /** Nearest sample on any road. Used for resets, AI spawns and road snapping. */
  nearestRoad(x: number, z: number, opts: { includeReality?: string[]; excludeMinor?: boolean } = {}): { roadId: string; sample: RoadSample; dist: number } | null {
    let best: { roadId: string; sample: RoadSample; dist: number } | null = null;
    for (const edge of this.edges) {
      if (opts.excludeMinor && edge.minor) continue;
      for (const s of edge.samples) {
        const d = Math.hypot(s.x - x, s.z - z);
        if (!best || d < best.dist) best = { roadId: edge.roadId, sample: s, dist: d };
      }
    }
    return best;
  }

  /** Nearest road samples for the minimap (returns points within radius). */
  nearbySamples(x: number, z: number, radius: number, step = 4): { roadId: string; x: number; z: number; closed: boolean; y: number }[] {
    const out: { roadId: string; x: number; z: number; closed: boolean; y: number }[] = [];
    for (const edge of this.edges) {
      for (let i = 0; i < edge.samples.length; i += step) {
        const s = edge.samples[i];
        if (Math.abs(s.x - x) <= radius && Math.abs(s.z - z) <= radius) {
          out.push({ roadId: edge.roadId, x: s.x, z: s.z, closed: edge.closed, y: s.y });
        }
      }
    }
    // Also include visible reality roads.
    for (const [id, handle] of this.realityRoads) {
      if (!handle.group.visible) continue;
      const samples = this.samplesByRoad.get(id) ?? [];
      for (let i = 0; i < samples.length; i += step) {
        const s = samples[i];
        if (Math.abs(s.x - x) <= radius && Math.abs(s.z - z) <= radius) {
          out.push({ roadId: id, x: s.x, z: s.z, closed: true, y: s.y });
        }
      }
    }
    return out;
  }

  /** Find a safe road position near (x, z), preferring surfaces not above/below by more than a limit. */
  findSafeSpot(x: number, z: number, nearY?: number): { x: number; y: number; z: number; yaw: number } | null {
    let best: { x: number; y: number; z: number; yaw: number; score: number } | null = null;
    for (const edge of this.edges) {
      for (const s of edge.samples) {
        const d = Math.hypot(s.x - x, s.z - z) + (nearY !== undefined ? Math.abs(s.y - nearY) * 1.5 : 0);
        if (!best || d < best.score) {
          best = { x: s.x, y: s.y + 0.35, z: s.z, yaw: Math.atan2(s.tx, s.tz), score: d };
        }
      }
    }
    return best ? { x: best.x, y: best.y, z: best.z, yaw: best.yaw } : null;
  }

  /** True when (x, z) is within `margin` metres of any base road edge. */
  nearRoad(x: number, z: number, margin: number): boolean {
    const gx = Math.floor(x / RoadSystem.GRID);
    const gz = Math.floor(z / RoadSystem.GRID);
    for (let ix = gx - 1; ix <= gx + 1; ix++) {
      for (let iz = gz - 1; iz <= gz + 1; iz++) {
        const cell = this.sampleGrid.get(`${ix}:${iz}`);
        if (!cell) continue;
        for (const s of cell) {
          if (Math.abs(s.x - x) < s.half + margin && Math.abs(s.z - z) < s.half + margin) {
            if (Math.hypot(s.x - x, s.z - z) < s.half + margin + 4) return true;
          }
        }
      }
    }
    return false;
  }

  /** Register a player-built road in the navigation graph so AI traffic can use it. */
  addCustomEdge(id: string, style: RoadStyle, width: number, lanes: number, samples: RoadSample[], closed: boolean): NavEdge {
    const edge: NavEdge = { id, roadId: id, style, width, lanes, samples, length: samples[samples.length - 1]?.dist ?? 0, closed, minor: true };
    this.edges.push(edge);
    return edge;
  }

  removeCustomEdge(id: string): void {
    const i = this.edges.findIndex((e) => e.id === id);
    if (i >= 0) this.edges.splice(i, 1);
  }

  regionAt(x: number, z: number): ReturnType<typeof regionAt> {
    return regionAt(x, z);
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    this.group.removeFromParent();
  }
}
