// Lightweight AI traffic that follows the road navigation graph.
// Traffic uses kinematic movement on road samples (no full physics), avoids the player and despawns when far away.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RoadSystem, NavEdge } from '../world/roads';
import type { RealityId } from '../world/worldSettings';
import { clamp, createRng, damp } from '../utilities/math';

interface TrafficGeometrySet {
  body: THREE.BufferGeometry;
  detail: THREE.BufferGeometry;
}

function paint(geo: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const count = geo.attributes.position.count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function part(geo: THREE.BufferGeometry, x: number, y: number, z: number, color: string, rotX = 0): THREE.BufferGeometry {
  if (rotX) geo.rotateX(rotX);
  geo.translate(x, y, z);
  return paint(geo, color);
}

/** Build three stylised traffic silhouettes facing +Z. */
function buildTrafficGeometries(): Record<'sedan' | 'van' | 'sport', TrafficGeometrySet> {
  const wheel = (x: number, z: number, r: number) => {
    const g = new THREE.CylinderGeometry(r, r, 0.26, 8);
    g.rotateZ(Math.PI / 2);
    return part(g, x, r, z, '#15171c');
  };
  const make = (type: 'sedan' | 'van' | 'sport'): TrafficGeometrySet => {
    const L = type === 'van' ? 5.2 : type === 'sport' ? 4.5 : 4.4;
    const W = type === 'van' ? 2.0 : type === 'sport' ? 1.9 : 1.8;
    const r = type === 'van' ? 0.4 : 0.34;
    const bodyParts: THREE.BufferGeometry[] = [];
    const detailParts: THREE.BufferGeometry[] = [];
    const lowerH = type === 'van' ? 1.1 : type === 'sport' ? 0.55 : 0.68;
    const lowerY = 0.34 + lowerH / 2;
    bodyParts.push(part(new THREE.BoxGeometry(W, lowerH, L), 0, lowerY, 0, '#ffffff'));
    // Cabin / glasshouse.
    const cabL = type === 'van' ? L * 0.72 : L * 0.5;
    const cabH = type === 'van' ? 0.95 : type === 'sport' ? 0.46 : 0.56;
    const cabY = 0.34 + lowerH + cabH / 2;
    const cabZ = type === 'van' ? -0.35 : type === 'sport' ? -0.15 : -0.2;
    detailParts.push(part(new THREE.BoxGeometry(W * 0.84, cabH, cabL), 0, cabY, cabZ, '#141c2b'));
    bodyParts.push(part(new THREE.BoxGeometry(W * 0.88, 0.08, cabL * 0.9), 0, cabY + cabH / 2, cabZ, '#ffffff'));
    // Bumpers.
    detailParts.push(part(new THREE.BoxGeometry(W * 0.94, 0.2, 0.2), 0, 0.5, L / 2 + 0.02, '#1c1f26'));
    detailParts.push(part(new THREE.BoxGeometry(W * 0.94, 0.2, 0.2), 0, 0.5, -L / 2 - 0.02, '#1c1f26'));
    // Lights.
    for (const sx of [-1, 1]) {
      detailParts.push(part(new THREE.BoxGeometry(0.34, 0.12, 0.05), sx * W * 0.32, 0.34 + lowerH * 0.7, L / 2 + 0.05, '#fff3d0'));
      detailParts.push(part(new THREE.BoxGeometry(0.34, 0.1, 0.05), sx * W * 0.3, 0.34 + lowerH * 0.72, -L / 2 - 0.05, '#ff3048'));
      detailParts.push(wheel(sx * (W / 2 - 0.12), L * 0.31, r));
      detailParts.push(wheel(sx * (W / 2 - 0.12), -L * 0.31, r));
    }
    if (type === 'sport') {
      bodyParts.push(part(new THREE.BoxGeometry(W * 0.9, 0.06, 0.3), 0, 1.12, -L / 2 + 0.25, '#ffffff'));
    }
    if (type === 'van') {
      // Roof rack accent.
      detailParts.push(part(new THREE.BoxGeometry(W * 0.7, 0.1, L * 0.4), 0, 0.34 + lowerH + cabH + 0.08, -0.4, '#2b3140'));
    }
    const body = mergeGeometries(bodyParts, false)!;
    const detail = mergeGeometries(detailParts, false)!;
    for (const g of [...bodyParts, ...detailParts]) g.dispose();
    body.computeBoundingSphere();
    detail.computeBoundingSphere();
    return { body, detail };
  };
  return { sedan: make('sedan'), van: make('van'), sport: make('sport') };
}

const TRAFFIC_COLORS = ['#c9d1de', '#2b3344', '#e0243a', '#1f6f8b', '#d9a13b', '#5b6474', '#7a3fd6', '#3a8f6a', '#f5f7fa', '#b84a2e'];

interface TurnOption {
  edgeIdx: number;
  sampleIdx: number;
  dir: number;
  alignment: number;
}

interface TrafficCar {
  mesh: THREE.Group;
  body: THREE.Mesh;
  detail: THREE.Mesh;
  type: 'sedan' | 'van' | 'sport';
  active: boolean;
  edgeIdx: number;
  sampleIdx: number;
  dir: number;
  distance: number;
  speed: number;
  cruise: number;
  color: string;
  turnCooldown: number;
}

export class TrafficSystem {
  readonly group = new THREE.Group();
  private roads: RoadSystem;
  private edges: NavEdge[] = [];
  private turns: TurnOption[][][] = []; // per edge, per sample
  private cars: TrafficCar[] = [];
  private geos: Record<'sedan' | 'van' | 'sport', TrafficGeometrySet>;
  private bodyMats = new Map<string, THREE.MeshStandardMaterial>();
  private detailMats: THREE.MeshStandardMaterial[] = [];
  private maxCars = 16;
  private targetCount = 8;
  private spawnTimer = 0;
  private rng = createRng(2024);
  private reality: RealityId = 'origin';
  private nightGlow = 0;

  constructor(roads: RoadSystem) {
    this.roads = roads;
    this.group.name = 'traffic';
    this.geos = buildTrafficGeometries();
    for (let i = 0; i < 3; i++) {
      this.detailMats.push(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.25, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.25 }));
    }
    this.rebuildGraph();
  }

  setReality(reality: RealityId): void {
    this.reality = reality;
    for (const mat of this.bodyMats.values()) {
      mat.emissiveIntensity = reality === 'cyber' ? 0.55 : reality === 'void' ? 0.3 : 0;
    }
    for (const mat of this.detailMats) {
      mat.emissive.set(reality === 'cyber' ? '#7cf5ff' : reality === 'void' ? '#8b5cf6' : '#ffffff');
      mat.emissiveIntensity = reality === 'origin' ? 0.2 + this.nightGlow * 0.8 : 0.6 + this.nightGlow * 0.5;
    }
    for (const car of this.cars) {
      (car.body.material as THREE.MeshStandardMaterial).emissiveIntensity = reality === 'cyber' ? 0.55 : reality === 'void' ? 0.3 : 0;
    }
  }

  setNightGlow(night: number): void {
    this.nightGlow = clamp(night, 0, 1);
    if (this.reality === 'origin') {
      for (const mat of this.detailMats) mat.emissiveIntensity = 0.2 + this.nightGlow * 0.9;
    }
  }

  configure(maxCars: number): void {
    this.maxCars = Math.max(0, maxCars);
    while (this.cars.length > this.maxCars) {
      const car = this.cars.pop()!;
      this.group.remove(car.mesh);
    }
    // Pre-create pooled car objects.
    while (this.cars.length < this.maxCars) this.cars.push(this.createCar());
  }

  private bodyMaterial(color: string): THREE.MeshStandardMaterial {
    let mat = this.bodyMats.get(color);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color, vertexColors: true, roughness: 0.42, metalness: 0.4,
        emissive: new THREE.Color(color), emissiveIntensity: this.reality === 'cyber' ? 0.55 : this.reality === 'void' ? 0.3 : 0,
      });
      this.bodyMats.set(color, mat);
    }
    return mat;
  }

  private createCar(): TrafficCar {
    const types: ('sedan' | 'van' | 'sport')[] = ['sedan', 'sedan', 'van', 'sport'];
    const type = types[Math.floor(this.rng() * types.length)];
    const color = TRAFFIC_COLORS[Math.floor(this.rng() * TRAFFIC_COLORS.length)];
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(this.geos[type].body, this.bodyMaterial(color));
    body.castShadow = true;
    const detail = new THREE.Mesh(this.geos[type].detail, this.detailMats[Math.floor(this.rng() * 3)]);
    mesh.add(body, detail);
    mesh.visible = false;
    this.group.add(mesh);
    return {
      mesh, body, detail, type, active: false, edgeIdx: 0, sampleIdx: 0, dir: 1, distance: 0,
      speed: 0, cruise: 10 + this.rng() * 9, color, turnCooldown: 0,
    };
  }

  /** Build the turn graph from road samples. */
  private rebuildGraph(): void {
    this.edges = this.roads.edges.filter((e) => !e.minor);
    const grid = new Map<string, { e: number; s: number }[]>();
    const cell = 18;
    this.edges.forEach((edge, ei) => {
      for (let si = 0; si < edge.samples.length; si += 2) {
        const s = edge.samples[si];
        const key = `${Math.floor(s.x / cell)}:${Math.floor(s.z / cell)}`;
        let list = grid.get(key);
        if (!list) {
          list = [];
          grid.set(key, list);
        }
        list.push({ e: ei, s: si });
      }
    });
    this.turns = this.edges.map((edge) => {
      const perSample: TurnOption[][] = edge.samples.map(() => []);
      for (let si = 0; si < edge.samples.length; si += 2) {
        const s = edge.samples[si];
        const gx = Math.floor(s.x / cell);
        const gz = Math.floor(s.z / cell);
        for (let ix = gx - 1; ix <= gx + 1; ix++) {
          for (let iz = gz - 1; iz <= gz + 1; iz++) {
            const list = grid.get(`${ix}:${iz}`);
            if (!list) continue;
            for (const cand of list) {
              if (cand.e === this.edges.indexOf(edge)) continue;
              const other = this.edges[cand.e];
              const o = other.samples[cand.s];
              if (Math.hypot(o.x - s.x, o.z - s.z) > 9) continue;
              const dot = s.tx * o.tx + s.tz * o.tz;
              if (dot > 0.55) perSample[si].push({ edgeIdx: cand.e, sampleIdx: cand.s, dir: 1, alignment: dot });
              else if (dot < -0.55) perSample[si].push({ edgeIdx: cand.e, sampleIdx: cand.s, dir: -1, alignment: -dot });
            }
          }
        }
      }
      return perSample;
    });
  }

  private edgeIndexOf(edge: NavEdge): number {
    return this.edges.indexOf(edge);
  }

  private spawnCar(car: TrafficCar, playerX: number, playerZ: number): boolean {
    if (this.edges.length === 0) return false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const ei = Math.floor(this.rng() * this.edges.length);
      const edge = this.edges[ei];
      if (edge.realityOnly) continue;
      const si = Math.floor(this.rng() * edge.samples.length);
      const s = edge.samples[si];
      const d = Math.hypot(s.x - playerX, s.z - playerZ);
      if (d < 95 || d > 250) continue;
      // Too close to an existing car?
      if (this.cars.some((c) => c.active && Math.hypot(c.mesh.position.x - s.x, c.mesh.position.z - s.z) < 14)) continue;
      car.active = true;
      car.edgeIdx = ei;
      car.sampleIdx = si;
      car.dir = this.rng() < 0.5 ? 1 : -1;
      car.distance = 0;
      car.speed = 8 + this.rng() * 6;
      car.cruise = 9 + this.rng() * 10;
      car.turnCooldown = 0;
      car.mesh.visible = true;
      car.mesh.position.set(s.x, s.y, s.z);
      car.mesh.rotation.y = Math.atan2(s.tx * car.dir, s.tz * car.dir);
      return true;
    }
    return false;
  }

  update(dt: number, player: { x: number; z: number; speed: number; yaw: number; vx: number; vz: number }, density: number): void {
    this.targetCount = Math.round(clamp(this.maxCars * density, 0, this.maxCars));
    let activeCount = 0;
    for (const c of this.cars) if (c.active) activeCount++;

    // Spawn: despawn handles the far end, so spawn gradually.
    this.spawnTimer -= dt;
    if (activeCount < this.targetCount && this.spawnTimer <= 0) {
      this.spawnTimer = 0.35;
      for (const c of this.cars) {
        if (!c.active) {
          if (this.spawnCar(c, player.x, player.z)) activeCount++;
          break;
        }
      }
    }
    for (const c of this.cars) {
      if (c.active) this.updateCar(c, dt, player);
    }
  }

  private updateCar(car: TrafficCar, dt: number, player: { x: number; z: number; speed: number; yaw: number; vx: number; vz: number }): void {
    const edge = this.edges[car.edgeIdx];
    if (!edge) {
      car.active = false;
      car.mesh.visible = false;
      return;
    }
    const samples = edge.samples;
    const idx = clamp(car.sampleIdx, 0, samples.length - 1);
    const s = samples[idx];
    const dist = Math.hypot(s.x - player.x, s.z - player.z);
    if (dist > 330 || dist < 22) {
      // Despawn far away; the too-close case only happens right after the player teleports.
      if (dist > 330 || dist < 14) {
        car.active = false;
        car.mesh.visible = false;
        return;
      }
    }

    // Travel heading at this sample.
    const tx = s.tx * car.dir;
    const tz = s.tz * car.dir;

    // Slow down for the player if the player is close ahead.
    let desired = car.cruise;
    const toPlayerX = player.x - s.x;
    const toPlayerZ = player.z - s.z;
    const ahead = toPlayerX * tx + toPlayerZ * tz;
    const lateral = Math.abs(toPlayerX * s.nx + toPlayerZ * s.nz);
    if (ahead > 0 && ahead < 18 && lateral < 4.5) desired = Math.min(desired, 2 + ahead * 0.5);

    // Keep spacing from the car ahead (simple O(n) check against nearby cars).
    for (const other of this.cars) {
      if (other === car || !other.active) continue;
      const ox = other.mesh.position.x - s.x;
      const oz = other.mesh.position.z - s.z;
      if (ox * ox + oz * oz > 400) continue;
      const ah = ox * tx + oz * tz;
      const lat = Math.abs(ox * s.nx + oz * s.nz);
      if (ah > 0 && ah < 13 && lat < 2.6) desired = Math.min(desired, Math.max(0, other.speed * 0.8 - 1 + ah * 0.25));
    }

    // Slow down on the mountain/sky sections (visual realism and easier driving).
    if (edge.style === 'mountain' || edge.style === 'sky' || edge.style === 'desert') desired *= 0.8;

    car.speed = damp(car.speed, desired, 1.6, dt);
    car.distance += car.speed * dt;
    car.turnCooldown -= dt;

    // Advance sample index when we have moved past the next sample.
    const nextIdx = clamp(idx + car.dir, 0, samples.length - 1);
    const nextS = samples[nextIdx];
    const stepDist = Math.abs(nextS.dist - s.dist);
    let moveAlong = car.distance;
    if (moveAlong >= Math.max(0.5, stepDist) || nextIdx === idx) {
      car.distance = 0;
      // Turn check at intersections.
      if (car.turnCooldown <= 0 && this.turns[car.edgeIdx]?.[nextIdx]?.length) {
        const options = this.turns[car.edgeIdx][nextIdx];
        if (this.rng() < 0.32) {
          // Prefer straight options a little.
          let total = 0;
          const weights = options.map((o) => {
            const w = o.alignment > 0.9 ? 3 : 1;
            total += w;
            return w;
          });
          let pick = this.rng() * total;
          let chosen = options[0];
          for (let i = 0; i < options.length; i++) {
            pick -= weights[i];
            if (pick <= 0) {
              chosen = options[i];
              break;
            }
          }
          car.edgeIdx = chosen.edgeIdx;
          car.sampleIdx = chosen.sampleIdx;
          car.dir = chosen.dir;
          car.turnCooldown = 1.2;
          // Snap to the new sample for this frame's transform.
          const ns = this.edges[car.edgeIdx].samples[car.sampleIdx];
          this.placeCar(car, ns, edge.width);
          return;
        }
      }
      // Normal step.
      if (nextIdx === idx) {
        // At the end of an open edge: wrap if closed, otherwise bounce.
        if (edge.closed) {
          car.sampleIdx = car.dir > 0 ? 0 : samples.length - 1;
        } else {
          car.dir = -car.dir;
          car.turnCooldown = 0.6;
        }
      } else {
        car.sampleIdx = nextIdx;
      }
    } else {
      car.distance = moveAlong;
    }
    const cur = samples[clamp(car.sampleIdx, 0, samples.length - 1)];
    const curEdge = this.edges[car.edgeIdx];
    this.placeCar(car, cur, curEdge.width);
  }

  private placeCar(car: TrafficCar, s: { x: number; y: number; z: number; tx: number; tz: number; nx: number; nz: number }, width: number): void {
    // Drive on the right-hand side of the road relative to travel direction.
    const lane = width * 0.24;
    const dirX = s.tx * car.dir;
    const dirZ = s.tz * car.dir;
    const sideX = s.nx * -car.dir;
    const sideZ = s.nz * -car.dir;
    car.mesh.position.set(s.x + sideX * lane, s.y, s.z + sideZ * lane);
    car.mesh.rotation.y = Math.atan2(dirX, dirZ);
  }

  get activeCount(): number {
    let n = 0;
    for (const c of this.cars) if (c.active) n++;
    return n;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const key of ['sedan', 'van', 'sport'] as const) {
      this.geos[key].body.dispose();
      this.geos[key].detail.dispose();
    }
    for (const m of this.bodyMats.values()) m.dispose();
    for (const m of this.detailMats) m.dispose();
  }
}

export { createRng };
