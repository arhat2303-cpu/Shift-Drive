// Chunk-based world streaming. Buildings, trees and rocks are generated per chunk and unloaded
// when the player moves away. Landmarks, garages and floating islands are built once.
import * as THREE from 'three';
import {
  CHUNK_SIZE, CITY_LINES, DESERT_SETTLEMENT, GARAGE_LOCATIONS, ISLANDS, LAKE,
  LANDMARKS, MOUNTAIN_VILLAGE, groundHeight, regionAt, type RegionId,
} from './worldConfig';
import { chunkKey, CHUNKS_PER_AXIS } from './terrain';
import type { PhysicsWorld } from '../physics/physics';
import type { RoadSystem } from './roads';
import type RAPIER from '@dimforge/rapier3d-compat';
import { clamp, createRng, hashString } from '../utilities/math';

export type RealityName = 'origin' | 'cyber' | 'void';

interface ChunkRecord {
  group: THREE.Group;
  colliders: RAPIER.Collider[];
  buildingMeshes: THREE.Mesh[];
}

interface BuildingMats {
  origin: THREE.MeshStandardMaterial;
  cyber: THREE.MeshStandardMaterial;
  void: THREE.MeshStandardMaterial;
}

function makeWindowTextures(kind: RealityName): { base: THREE.CanvasTexture; lit: THREE.CanvasTexture } {
  const size = 128;
  const baseC = document.createElement('canvas');
  baseC.width = baseC.height = size;
  const litC = document.createElement('canvas');
  litC.width = litC.height = size;
  const b = baseC.getContext('2d')!;
  const l = litC.getContext('2d')!;
  const rng = createRng(kind.length * 113 + 7);

  const wall = kind === 'origin' ? '#3a4356' : kind === 'cyber' ? '#160d33' : '#1b1238';
  const frame = kind === 'origin' ? '#232a38' : kind === 'cyber' ? '#2a1554' : '#2a1b55';
  b.fillStyle = wall;
  b.fillRect(0, 0, size, size);
  l.fillStyle = '#000000';
  l.fillRect(0, 0, size, size);
  // Horizontal floor lines.
  b.fillStyle = frame;
  for (let y = 0; y < size; y += 16) b.fillRect(0, y, size, 2);

  const cols = 6;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw + 3;
      const y = r * ch + 4;
      const w = cw - 6;
      const h = ch - 8;
      const lit = rng() < (kind === 'void' ? 0.4 : 0.62);
      b.fillStyle = frame;
      b.fillRect(x - 1, y - 1, w + 2, h + 2);
      if (lit) {
        const hue = kind === 'origin'
          ? (rng() < 0.7 ? '#ffd9a0' : '#bfe4ff')
          : kind === 'cyber'
            ? (rng() < 0.5 ? '#00e5ff' : rng() < 0.5 ? '#ff4fd8' : '#8b5cf6')
            : (rng() < 0.5 ? '#b794ff' : '#5ee7ff');
        b.fillStyle = kind === 'origin' ? '#6b7382' : hue;
        b.fillRect(x, y, w, h);
        l.fillStyle = hue;
        l.globalAlpha = kind === 'origin' ? 0.5 + rng() * 0.5 : 0.75 + rng() * 0.25;
        l.fillRect(x, y, w, h);
        l.globalAlpha = 1;
      } else {
        b.fillStyle = kind === 'origin' ? '#1c2230' : '#0b0718';
        b.fillRect(x, y, w, h);
      }
    }
  }
  const base = new THREE.CanvasTexture(baseC);
  const lit = new THREE.CanvasTexture(litC);
  for (const t of [base, lit]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
  }
  return { base, lit };
}

function makeBuildingMaterials(kind: RealityName): THREE.MeshStandardMaterial {
  const { base, lit } = makeWindowTextures(kind);
  const cfg: Record<RealityName, { color: string; emissive: string; ei: number; rough: number; metal: number; opacity?: number }> = {
    origin: { color: '#c4cedf', emissive: '#ffffff', ei: 1.0, rough: 0.72, metal: 0.15 },
    cyber: { color: '#9a7bff', emissive: '#ffffff', ei: 2.2, rough: 0.35, metal: 0.55 },
    void: { color: '#9d86e8', emissive: '#ffffff', ei: 1.6, rough: 0.3, metal: 0.4, opacity: 0.9 },
  };
  const c = cfg[kind];
  const mat = new THREE.MeshStandardMaterial({
    map: base, color: c.color, roughness: c.rough, metalness: c.metal,
    emissive: new THREE.Color(c.emissive), emissiveMap: lit, emissiveIntensity: c.ei,
  });
  if (c.opacity !== undefined) {
    mat.transparent = true;
    mat.opacity = c.opacity;
  }
  return mat;
}

/** One-off world structures: garages, landmarks, floating islands. */
class WorldFeatures {
  readonly group = new THREE.Group();
  readonly colliders: RAPIER.Collider[] = [];
  private physics: PhysicsWorld;

  constructor(physics: PhysicsWorld, roads: RoadSystem) {
    this.physics = physics;
    this.group.name = 'features';
    this.buildGarages();
    this.buildLandmarks();
    this.buildIslands();
    void roads;
  }

  private addBox(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, collide = true, rotY = 0): THREE.Mesh {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    if (collide) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
      this.colliders.push(this.physics.addCuboid(w / 2, h / 2, d / 2, { x, y, z }, { x: q.x, y: q.y, z: q.z, w: q.w }, { kind: 'building' }));
    }
    return mesh;
  }

  private buildGarages(): void {
    const padMat = new THREE.MeshStandardMaterial({ color: '#1c2534', roughness: 0.7, metalness: 0.3 });
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#2a3446', roughness: 0.5, metalness: 0.5 });
    const glowMat = new THREE.MeshBasicMaterial({ color: '#00e5ff' });
    for (const g of GARAGE_LOCATIONS) {
      const gy = groundHeight(g.x, g.z);
      const grp = new THREE.Group();
      grp.position.set(g.x, gy, g.z);
      grp.rotation.y = g.rot;
      const pad = new THREE.Mesh(new THREE.BoxGeometry(16, 0.25, 16), padMat);
      pad.position.y = 0.12;
      pad.receiveShadow = true;
      grp.add(pad);
      for (const sx of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 5.2, 0.7), pillarMat);
        pillar.position.set(sx * 6.4, 2.6, 0);
        grp.add(pillar);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.4, 0.08), glowMat);
        strip.position.set(sx * 6.0, 2.6, 0.4);
        grp.add(strip);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.7, 0.9), pillarMat);
      beam.position.y = 5.3;
      grp.add(beam);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(9, 0.9, 0.3), glowMat);
      sign.position.set(0, 4.7, 0.45);
      grp.add(sign);
      this.group.add(grp);
    }
  }

  private buildLandmarks(): void {
    const concrete = new THREE.MeshStandardMaterial({ color: '#59627a', roughness: 0.7, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: '#20253a', roughness: 0.5, metalness: 0.5 });
    const cyan = new THREE.MeshBasicMaterial({ color: '#00e5ff' });
    const purple = new THREE.MeshBasicMaterial({ color: '#8b5cf6' });
    const gold = new THREE.MeshBasicMaterial({ color: '#ffd166' });

    // Neon Spire — central tower in the city.
    {
      const x = -587, z = -587;
      const gy = groundHeight(x, z);
      const h = 128;
      this.addBox(24, h, 24, x, gy + h / 2, z, dark);
      this.addBox(30, 3, 30, x, gy + 2, z, concrete, false);
      for (let i = 0; i < 7; i++) {
        const ring = new THREE.Mesh(new THREE.BoxGeometry(26, 0.6, 26), i % 2 ? cyan : purple);
        ring.position.set(x, gy + 16 + i * 16, z);
        this.group.add(ring);
      }
      const tip = new THREE.Mesh(new THREE.ConeGeometry(7, 22, 4), dark);
      tip.position.set(x, gy + h + 10, z);
      tip.rotation.y = Math.PI / 4;
      this.group.add(tip);
    }

    // Desert: Helios solar array.
    {
      const cx = 1040, cz = -560;
      const panelMat = new THREE.MeshStandardMaterial({ color: '#16305c', roughness: 0.25, metalness: 0.7, emissive: '#0a1a33', emissiveIntensity: 0.4 });
      const postMat = new THREE.MeshStandardMaterial({ color: '#8b8f98', roughness: 0.5, metalness: 0.6 });
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          const x = cx - 56 + c * 28;
          const z = cz - 40 + r * 20;
          const gy = groundHeight(x, z);
          const panel = new THREE.Mesh(new THREE.BoxGeometry(12, 0.25, 5), panelMat);
          panel.position.set(x, gy + 2.4, z);
          panel.rotation.x = -0.5;
          panel.castShadow = true;
          this.group.add(panel);
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.4, 0.3), postMat);
          post.position.set(x, gy + 1.2, z);
          this.group.add(post);
        }
      }
    }

    // Desert: derelict relay tower.
    {
      const x = 520, z = -880;
      const gy = groundHeight(x, z);
      const tower = this.addBox(9, 46, 9, x, gy + 22, z, concrete);
      tower.rotation.z = 0.12;
      this.addBox(1.2, 26, 1.2, x + 2, gy + 56, z, dark, false);
      const light = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 8), gold);
      light.position.set(x + 2.5, gy + 70, z);
      this.group.add(light);
    }

    // Desert: fallen survey ship.
    {
      const x = 1330, z = -1010;
      const gy = groundHeight(x, z);
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(7, 11, 46, 10), new THREE.MeshStandardMaterial({ color: '#7c8494', roughness: 0.45, metalness: 0.7 }));
      hull.position.set(x, gy + 7, z);
      hull.rotation.set(0.3, 0.6, 1.15);
      hull.castShadow = true;
      this.group.add(hull);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0.6, 1.15));
      void q;
      this.colliders.push(this.physics.addCuboid(20, 8, 9, { x, y: gy + 7, z }, { x: 0, y: 0.3, z: 0, w: 0.95 }, { kind: 'building' }));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const d = 16 + (i % 3) * 6;
        const debris = new THREE.Mesh(new THREE.BoxGeometry(2 + (i % 3), 1.2, 3 + (i % 2) * 2), concrete);
        const dx = x + Math.cos(a) * d;
        const dz = z + Math.sin(a) * d;
        debris.position.set(dx, groundHeight(dx, dz) + 0.7, dz);
        debris.rotation.y = a;
        this.group.add(debris);
      }
    }

    // Mountain: Peak Observatory.
    {
      const x = -1150, z = 1200;
      const gy = groundHeight(x, z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 10, 12), concrete);
      base.position.set(x, gy + 4, z);
      base.castShadow = true;
      this.group.add(base);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(9, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#cfd8e6', roughness: 0.35, metalness: 0.55 }));
      dome.position.set(x, gy + 9, z);
      this.group.add(dome);
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, 14, 10), dark);
      scope.position.set(x + 3, gy + 15, z - 2);
      scope.rotation.set(0.9, 0, 0.5);
      this.group.add(scope);
      this.colliders.push(this.physics.addCylinder(6, 12, { x, y: gy + 5, z }, { kind: 'building' }));
    }

    // Sky: Cloud Gate arch on the central island.
    {
      const x = 980, z = 480;
      const top = 78;
      for (const sx of [-1, 1]) {
        this.addBox(2.2, 16, 2.2, x + sx * 9, top + 8, z, dark, true);
      }
      const arch = new THREE.Mesh(new THREE.TorusGeometry(9, 1.1, 8, 20, Math.PI), purple);
      arch.position.set(x, top + 16, z);
      this.group.add(arch);
    }

    // Sky: Sky Bazaar stalls on the north-east island.
    {
      const x = 1230, z = 700;
      const top = 90;
      const stallMat = new THREE.MeshStandardMaterial({ color: '#3d2f7a', roughness: 0.4, metalness: 0.4, emissive: '#8b5cf6', emissiveIntensity: 0.5 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const sx = x + Math.cos(a) * 26;
        const sz = z + Math.sin(a) * 26;
        this.addBox(6, 4, 5, sx, top + 2, sz, stallMat, true, a);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(5, 3, 4), purple);
        roof.position.set(sx, top + 5.5, sz);
        roof.rotation.y = a + Math.PI / 4;
        this.group.add(roof);
      }
    }

    // Desert settlement houses.
    {
      const wallMat = new THREE.MeshStandardMaterial({ color: '#c79a6b', roughness: 0.9 });
      const roofMat = new THREE.MeshStandardMaterial({ color: '#8a5a3a', roughness: 0.85 });
      const spots: [number, number][] = [[-55, -55], [55, -55], [-55, 50], [55, 50], [-85, 0], [85, 0], [0, -85], [0, 85]];
      for (const [dx, dz] of spots) {
        const x = DESERT_SETTLEMENT.x + dx;
        const z = DESERT_SETTLEMENT.z + dz;
        const gy = groundHeight(x, z);
        this.addBox(9, 4.6, 9, x, gy + 2.3, z, wallMat, true);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(7.4, 3, 4), roofMat);
        roof.position.set(x, gy + 6, z);
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        this.group.add(roof);
      }
    }

    // Mountain village houses.
    {
      const wallMat = new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.9 });
      const roofMat = new THREE.MeshStandardMaterial({ color: '#6b2f2f', roughness: 0.8 });
      const spots: [number, number][] = [[-70, 20], [-55, 78], [60, 22], [50, 82], [-10, 105], [20, 100], [-105, 40], [80, 45]];
      for (const [dx, dz] of spots) {
        const x = MOUNTAIN_VILLAGE.x + dx;
        const z = MOUNTAIN_VILLAGE.z + dz;
        const gy = groundHeight(x, z);
        this.addBox(7.5, 4, 7.5, x, gy + 5, z, wallMat, true);
        this.addBox(8.4, 3.4, 8.4, x, gy + 2, z, wallMat, false);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(6.6, 3.4, 4), roofMat);
        roof.position.set(x, gy + 8.6, z);
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        this.group.add(roof);
      }
    }
  }

  private buildIslands(): void {
    const rockMat = new THREE.MeshStandardMaterial({ color: '#4a3a6b', roughness: 0.85, metalness: 0.1, flatShading: true });
    const topMat = new THREE.MeshStandardMaterial({ color: '#4d3f86', roughness: 0.65, metalness: 0.2, emissive: '#2a1a5c', emissiveIntensity: 0.45 });
    const crystalMat = new THREE.MeshStandardMaterial({ color: '#c4b5fd', emissive: '#8b5cf6', emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.3, flatShading: true });
    for (const isle of ISLANDS) {
      const grp = new THREE.Group();
      grp.position.set(isle.x, isle.y, isle.z);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(isle.radius, isle.radius * 0.94, 2.4, 14), topMat);
      top.position.y = -1.2;
      top.receiveShadow = true;
      grp.add(top);
      const under = new THREE.Mesh(new THREE.ConeGeometry(isle.radius * 0.94, isle.radius * 1.15, 12, 1), rockMat);
      under.rotation.x = Math.PI;
      under.position.y = -1.2 - (isle.radius * 1.15) / 2;
      grp.add(under);
      const rng = createRng(isle.seed * 7919);
      const crystals = 4 + Math.floor(rng() * 4);
      for (let i = 0; i < crystals; i++) {
        const a = rng() * Math.PI * 2;
        const d = isle.radius * (0.35 + rng() * 0.5);
        const h = 2.5 + rng() * 5;
        const cr = new THREE.Mesh(new THREE.ConeGeometry(0.8 + rng() * 1.4, h, 5), crystalMat);
        cr.position.set(Math.cos(a) * d, h / 2, Math.sin(a) * d);
        cr.rotation.z = (rng() - 0.5) * 0.3;
        grp.add(cr);
      }
      this.group.add(grp);
      this.colliders.push(this.physics.addCylinder(1.2, isle.radius, { x: isle.x, y: isle.y - 1.2, z: isle.z }, { kind: 'island', grip: 0.9 }));
    }
  }
}

export class ChunkManager {
  readonly group = new THREE.Group();
  private chunks = new Map<string, ChunkRecord>();
  private mats: BuildingMats;
  private reality: RealityName = 'origin';
  private physics: PhysicsWorld;
  private roads: RoadSystem;
  private features: WorldFeatures;
  private exclude: { x: number; z: number; r: number }[] = [];
  private currentRadius = -1;
  private lastCx = 999;
  private lastCz = 999;
  private nightFactor = 0;
  private treeTrunkMat: THREE.MeshStandardMaterial;
  private treeLeafMat: THREE.MeshStandardMaterial;
  private rockMats: THREE.MeshStandardMaterial[];
  private houseMats: THREE.MeshStandardMaterial[];

  constructor(physics: PhysicsWorld, roads: RoadSystem) {
    this.physics = physics;
    this.roads = roads;
    this.group.name = 'chunks';
    this.mats = { origin: makeBuildingMaterials('origin'), cyber: makeBuildingMaterials('cyber'), void: makeBuildingMaterials('void') };
    this.treeTrunkMat = new THREE.MeshStandardMaterial({ color: '#5a4632', roughness: 0.95, flatShading: true });
    this.treeLeafMat = new THREE.MeshStandardMaterial({ color: '#2f5d3a', roughness: 0.9, flatShading: true });
    this.rockMats = [
      new THREE.MeshStandardMaterial({ color: '#9a7a58', roughness: 0.95, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: '#7d7368', roughness: 0.95, flatShading: true }),
    ];
    this.houseMats = [
      new THREE.MeshStandardMaterial({ color: '#c79a6b', roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: '#a8896a', roughness: 0.9 }),
    ];

    this.exclude = [
      ...GARAGE_LOCATIONS.map((g) => ({ x: g.x, z: g.z, r: 36 })),
      ...LANDMARKS.map((l) => ({ x: l.x, z: l.z, r: Math.min(l.radius + 10, 90) })),
      { x: DESERT_SETTLEMENT.x, z: DESERT_SETTLEMENT.z, r: 125 },
      { x: MOUNTAIN_VILLAGE.x, z: MOUNTAIN_VILLAGE.z, r: 120 },
    ];

    this.features = new WorldFeatures(physics, roads);
  }

  /** Call once after construction to attach the feature group to a parent scene root. */
  get featureGroup(): THREE.Group {
    return this.features.group;
  }

  private excluded(x: number, z: number, pad = 0): boolean {
    for (const e of this.exclude) {
      if (Math.hypot(x - e.x, z - e.z) < e.r + pad) return true;
    }
    return false;
  }

  setReality(reality: RealityName): void {
    this.reality = reality;
    for (const chunk of this.chunks.values()) {
      const mat = this.mats[reality];
      for (const m of chunk.buildingMeshes) m.material = mat;
    }
  }

  /** 0 = day, 1 = full night. Window lights brighten at night. */
  setNightFactor(f: number): void {
    this.nightFactor = clamp(f, 0, 1);
    const base = { origin: 0.25, cyber: 1.0, void: 0.8 }[this.reality];
    for (const key of ['origin', 'cyber', 'void'] as RealityName[]) {
      this.mats[key].emissiveIntensity = base + this.nightFactor * 1.6;
    }
  }

  /** Stream chunks around (px, pz). radius is in chunks. */
  update(px: number, pz: number, radius: number): void {
    const cx = Math.floor((px + 1500) / CHUNK_SIZE);
    const cz = Math.floor((pz + 1500) / CHUNK_SIZE);
    if (cx === this.lastCx && cz === this.lastCz && radius === this.currentRadius) return;
    this.lastCx = cx;
    this.lastCz = cz;
    this.currentRadius = radius;

    const wanted = new Set<string>();
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        const x = cx + dx;
        const z = cz + dz;
        if (x < 0 || z < 0 || x >= CHUNKS_PER_AXIS || z >= CHUNKS_PER_AXIS) continue;
        if (dx * dx + dz * dz > (radius + 0.5) * (radius + 0.5)) continue;
        const key = chunkKey(x, z);
        wanted.add(key);
        if (!this.chunks.has(key)) this.chunks.set(key, this.generateChunk(x, z));
      }
    }
    for (const [key, rec] of this.chunks) {
      if (wanted.has(key)) continue;
      for (const c of rec.colliders) this.physics.removeCollider(c);
      rec.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      this.group.remove(rec.group);
      this.chunks.delete(key);
    }
  }

  private generateChunk(cx: number, cz: number): ChunkRecord {
    const group = new THREE.Group();
    group.name = `chunk-${cx}-${cz}`;
    const colliders: RAPIER.Collider[] = [];
    const buildingMeshes: THREE.Mesh[] = [];
    const x0 = -1500 + cx * CHUNK_SIZE;
    const z0 = -1500 + cz * CHUNK_SIZE;
    const centerX = x0 + CHUNK_SIZE / 2;
    const centerZ = z0 + CHUNK_SIZE / 2;
    const region: RegionId = regionAt(centerX, centerZ);

    if (region === 'city' || region === 'crossroads') {
      // Lattice of candidate building plots, each keyed by absolute grid cell so chunks stay consistent.
      for (let gx = Math.floor(x0 / 46); gx <= Math.floor((x0 + CHUNK_SIZE) / 46); gx++) {
        for (let gz = Math.floor(z0 / 46); gz <= Math.floor((z0 + CHUNK_SIZE) / 46); gz++) {
          const x = gx * 46 + 23;
          const z = gz * 46 + 23;
          if (x < x0 + 6 || x > x0 + CHUNK_SIZE - 6 || z < z0 + 6 || z > z0 + CHUNK_SIZE - 6) continue;
          if (x > -178 || z > -178) continue;
          if (Math.hypot(x, z) < 330) continue;
          if (CITY_LINES.some((c) => Math.abs(x - c) < 19 || Math.abs(z - c) < 19)) continue;
          if (this.excluded(x, z, 12)) continue;
          const rng = createRng(hashString(`bld:${gx}:${gz}`));
          if (rng() < 0.16) continue;
          const w = 18 + rng() * 13;
          const d = 18 + rng() * 13;
          const dc = Math.hypot(x + 600, z + 600);
          let h = 10 + rng() * 26;
          h *= 1 + 1.7 * Math.exp(-(dc * dc) / (2 * 290 * 290));
          if (rng() < 0.22) h *= 0.45;
          h = clamp(h, 7, 135);
          const geo = new THREE.BoxGeometry(w, h, d);
          // Tile the window texture by building size.
          const uv = geo.attributes.uv as THREE.BufferAttribute;
          const ru = Math.max(1, Math.round(Math.max(w, d) / 9));
          const rv = Math.max(1, Math.round(h / 11));
          for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
          const mesh = new THREE.Mesh(geo, this.mats[this.reality]);
          mesh.position.set(x, h / 2, z);
          mesh.castShadow = h > 24;
          mesh.receiveShadow = true;
          group.add(mesh);
          buildingMeshes.push(mesh);
          colliders.push(this.physics.addCuboid(w / 2, h / 2 + 1, d / 2, { x, y: h / 2, z }, null, { kind: 'building' }));
        }
      }
      return { group, colliders, buildingMeshes };
    }

    if (region === 'desert') {
      const rng = createRng(hashString(`desert:${cx}:${cz}`));
      // Rocks.
      const rockCount = Math.floor(rng() * 5);
      for (let i = 0; i < rockCount; i++) {
        const x = x0 + rng() * CHUNK_SIZE;
        const z = z0 + rng() * CHUNK_SIZE;
        if (this.excluded(x, z) || this.roads.nearRoad(x, z, 8)) continue;
        const s = 1 + rng() * 3.4;
        const geo = new THREE.IcosahedronGeometry(s, 0);
        const mesh = new THREE.Mesh(geo, this.rockMats[Math.floor(rng() * 2)]);
        mesh.position.set(x, groundHeight(x, z) + s * 0.35, z);
        mesh.scale.set(1 + rng() * 0.7, 0.6 + rng() * 0.6, 1 + rng() * 0.7);
        mesh.rotation.set(rng() * 3, rng() * 3, rng() * 3);
        mesh.castShadow = true;
        group.add(mesh);
        if (s > 2.6) {
          colliders.push(this.physics.addCuboid(s * 0.8, s * 0.6, s * 0.8, { x, y: groundHeight(x, z) + s * 0.4, z }, null, { kind: 'object' }));
        }
      }
      // Dry shrubs as simple crossed cones.
      const shrubCount = Math.floor(rng() * 6);
      for (let i = 0; i < shrubCount; i++) {
        const x = x0 + rng() * CHUNK_SIZE;
        const z = z0 + rng() * CHUNK_SIZE;
        if (this.excluded(x, z) || this.roads.nearRoad(x, z, 6)) continue;
        const h = 1.2 + rng() * 1.6;
        const geo = new THREE.ConeGeometry(0.7, h, 5);
        const mesh = new THREE.Mesh(geo, this.treeTrunkMat);
        mesh.position.set(x, groundHeight(x, z) + h / 2, z);
        group.add(mesh);
      }
      return { group, colliders, buildingMeshes };
    }

    if (region === 'mountain') {
      const rng = createRng(hashString(`mountain:${cx}:${cz}`));
      const maxTrees = 26;
      const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 1.6, 5);
      const leafGeo = new THREE.ConeGeometry(1.7, 5.4, 6);
      const trunkMesh = new THREE.InstancedMesh(trunkGeo, this.treeTrunkMat, maxTrees);
      const leafMesh = new THREE.InstancedMesh(leafGeo, this.treeLeafMat, maxTrees);
      trunkMesh.castShadow = true;
      leafMesh.castShadow = true;
      let count = 0;
      const dummy = new THREE.Object3D();
      for (let tries = 0; tries < maxTrees * 2 && count < maxTrees; tries++) {
        const x = x0 + rng() * CHUNK_SIZE;
        const z = z0 + rng() * CHUNK_SIZE;
        if (this.excluded(x, z, 4)) continue;
        if (this.roads.nearRoad(x, z, 7)) continue;
        const gy = groundHeight(x, z);
        if (gy > 66) continue; // above the tree line
        if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius + 8) continue;
        if (rng() < 0.3) continue;
        const s = 0.8 + rng() * 0.9;
        dummy.position.set(x, gy + 0.8 * s, z);
        dummy.scale.set(s, s, s);
        dummy.rotation.set(0, rng() * 3, 0);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(count, dummy.matrix);
        dummy.position.set(x, gy + (1.4 + 2.7) * s, z);
        dummy.updateMatrix();
        leafMesh.setMatrixAt(count, dummy.matrix);
        count++;
      }
      trunkMesh.count = count;
      leafMesh.count = count;
      if (count > 0) {
        group.add(trunkMesh, leafMesh);
      } else {
        trunkGeo.dispose();
        leafGeo.dispose();
      }
      // A few rocks.
      const rockCount = Math.floor(rng() * 3);
      for (let i = 0; i < rockCount; i++) {
        const x = x0 + rng() * CHUNK_SIZE;
        const z = z0 + rng() * CHUNK_SIZE;
        if (this.excluded(x, z) || this.roads.nearRoad(x, z, 7)) continue;
        const s = 1.2 + rng() * 2.2;
        const geo = new THREE.IcosahedronGeometry(s, 0);
        const mesh = new THREE.Mesh(geo, this.rockMats[1]);
        mesh.position.set(x, groundHeight(x, z) + s * 0.3, z);
        mesh.rotation.set(rng() * 3, rng() * 3, rng() * 3);
        group.add(mesh);
      }
      return { group, colliders, buildingMeshes };
    }

    // Sky chunks are empty apart from the islands and the far energy floor.
    return { group, colliders, buildingMeshes };
  }

  dispose(): void {
    for (const [, rec] of this.chunks) {
      for (const c of rec.colliders) this.physics.removeCollider(c);
    }
    this.chunks.clear();
  }
}

export { makeBuildingMaterials };
