// Terrain mesh, vertex colours, water and physics collider built from the shared height grid.
import * as THREE from 'three';
import {
  CHUNK_SIZE,
  LAKE,
  TERRAIN_GRID_N,
  TERRAIN_SEGMENTS,
  WORLD_HALF,
  WORLD_SIZE,
  groundHeight,
} from './worldConfig';
import type { PhysicsWorld } from '../physics/physics';
import { smoothstep } from '../utilities/math';

export interface TerrainBuild {
  mesh: THREE.Mesh;
  collider: ReturnType<PhysicsWorld['addTrimesh']>;
  water: THREE.Mesh;
}

const C = {
  city: new THREE.Color('#262b36'),
  desertLow: new THREE.Color('#c99a5b'),
  desertHigh: new THREE.Color('#e7bd79'),
  grass: new THREE.Color('#3f6b45'),
  rock: new THREE.Color('#6b6f78'),
  snow: new THREE.Color('#eef3fa'),
  skyFloor: new THREE.Color('#1b1436'),
};

export function buildTerrain(physics: PhysicsWorld): TerrainBuild {
  const n = TERRAIN_GRID_N;
  const positions = new Float32Array(n * n * 3);
  const colors = new Float32Array(n * n * 3);
  const step = WORLD_SIZE / TERRAIN_SEGMENTS;

  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const x = -WORLD_HALF + ix * step;
      const z = -WORLD_HALF + iz * step;
      const h = groundHeight(x, z);
      const i = (iz * n + ix) * 3;
      positions[i] = x;
      positions[i + 1] = h;
      positions[i + 2] = z;

      const col = new THREE.Color();
      if (x < 0 && z < 0) {
        col.copy(C.city);
      } else if (x >= 0 && z < 0) {
        col.copy(C.desertLow).lerp(C.desertHigh, smoothstep(2, 18, h));
      } else if (x < 0 && z >= 0) {
        const grass = smoothstep(2, 16, h);
        const rock = smoothstep(42, 62, h);
        const snow = smoothstep(64, 80, h);
        col.copy(C.desertLow).lerp(C.grass, grass).lerp(C.rock, rock).lerp(C.snow, snow);
      } else {
        col.copy(C.skyFloor).lerp(new THREE.Color('#3b2a7a'), smoothstep(-23, -18, h));
      }
      // Blend near the hub so the terrain colours do not jump at region borders.
      const hub = 1 - smoothstep(180, 420, Math.hypot(x, z));
      if (hub > 0) col.lerp(C.city, hub * 0.85);
      colors[i] = col.r;
      colors[i + 1] = col.g;
      colors[i + 2] = col.b;
    }
  }

  const indices = new Uint32Array(TERRAIN_SEGMENTS * TERRAIN_SEGMENTS * 6);
  let k = 0;
  for (let iz = 0; iz < TERRAIN_SEGMENTS; iz++) {
    for (let ix = 0; ix < TERRAIN_SEGMENTS; ix++) {
      const a = iz * n + ix;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      // Counter-clockwise when viewed from above (+Y).
      indices[k++] = a; indices[k++] = c; indices[k++] = b;
      indices[k++] = b; indices[k++] = c; indices[k++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.02, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrain';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();

  const collider = physics.addTrimesh(positions, indices, { kind: 'terrain', grip: 1.0 });

  // Mirror Lake water disc.
  const waterGeo = new THREE.CircleGeometry(LAKE.radius, 40);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#2f7fb8', roughness: 0.12, metalness: 0.5, transparent: true, opacity: 0.82,
    emissive: '#0d2c4a', emissiveIntensity: 0.4,
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.set(LAKE.x, LAKE.waterY, LAKE.z);
  water.receiveShadow = true;

  return { mesh, collider, water };
}

/** Chunk key helpers shared by the chunk manager. */
export const CHUNKS_PER_AXIS = Math.round(WORLD_SIZE / CHUNK_SIZE);

export function chunkKey(cx: number, cz: number): string {
  return `${cx}:${cz}`;
}
