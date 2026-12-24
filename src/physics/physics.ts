// Thin wrapper around Rapier. Owns the physics world, static collider metadata and ray queries.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { RegionId, RoadStyle } from '../world/worldConfig';

export interface ColliderMeta {
  kind: 'terrain' | 'road' | 'reality-road' | 'custom' | 'building' | 'island' | 'object';
  region?: RegionId;
  style?: RoadStyle;
  /** Surface grip multiplier for wheels (1 = normal road). */
  grip?: number;
  ownerId?: string;
}

export interface RayHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  dist: number;
  collider: RAPIER.Collider;
  meta: ColliderMeta | undefined;
}

const DOWN = new THREE.Vector3(0, -1, 0);

export class PhysicsWorld {
  readonly world: RAPIER.World;
  private metas = new Map<number, ColliderMeta>();
  private rapiers = RAPIER;

  private constructor(world: RAPIER.World) {
    this.world = world;
    this.world.timestep = 1 / 60;
  }

  static async create(gravityY = -9.81): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: gravityY, z: 0 });
    return new PhysicsWorld(world);
  }

  get raw(): typeof RAPIER {
    return this.rapiers;
  }

  setGravity(y: number): void {
    this.world.gravity = { x: 0, y, z: 0 };
  }

  addTrimesh(vertices: Float32Array, indices: Uint32Array, meta: ColliderMeta): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices).setFriction(0.9).setRestitution(0.02);
    const col = this.world.createCollider(desc);
    this.metas.set(col.handle, meta);
    return col;
  }

  addCuboid(
    hx: number, hy: number, hz: number,
    pos: { x: number; y: number; z: number },
    quat: { x: number; y: number; z: number; w: number } | null,
    meta: ColliderMeta,
  ): RAPIER.Collider {
    let desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(pos.x, pos.y, pos.z).setFriction(0.7);
    if (quat) desc = desc.setRotation(quat);
    const col = this.world.createCollider(desc);
    this.metas.set(col.handle, meta);
    return col;
  }

  addCylinder(
    halfHeight: number, radius: number,
    pos: { x: number; y: number; z: number },
    meta: ColliderMeta,
  ): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius).setTranslation(pos.x, pos.y, pos.z).setFriction(0.8);
    const col = this.world.createCollider(desc);
    this.metas.set(col.handle, meta);
    return col;
  }

  removeCollider(col: RAPIER.Collider | null | undefined): void {
    if (!col) return;
    this.metas.delete(col.handle);
    try {
      this.world.removeCollider(col, true);
    } catch {
      /* already removed */
    }
  }

  metaOf(handle: number): ColliderMeta | undefined {
    return this.metas.get(handle);
  }

  setEnabled(col: RAPIER.Collider, enabled: boolean): void {
    col.setEnabled(enabled);
  }

  /** Cast a ray and return the first hit with metadata. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, exclude?: RAPIER.Collider | null): RayHit | null {
    const ray = new RAPIER.Ray({ x: origin.x, y: origin.y, z: origin.z }, { x: dir.x, y: dir.y, z: dir.z });
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, undefined, undefined, exclude ?? undefined);
    if (!hit) return null;
    const d = hit.timeOfImpact;
    return {
      point: new THREE.Vector3(origin.x + dir.x * d, origin.y + dir.y * d, origin.z + dir.z * d),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      dist: d,
      collider: hit.collider,
      meta: this.metas.get(hit.collider.handle),
    };
  }

  /** Height of the first solid surface below (x, y, z). */
  groundBelow(x: number, y: number, z: number, maxDist = 400, exclude?: RAPIER.Collider | null): RayHit | null {
    return this.raycast(new THREE.Vector3(x, y, z), DOWN, maxDist, exclude);
  }

  step(): void {
    this.world.step();
  }
}
