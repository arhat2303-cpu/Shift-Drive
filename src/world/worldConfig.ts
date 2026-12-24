// Static description of the SHIFT DRIVE world: regions, terrain, roads, landmarks and islands.
// Coordinates: +X east, +Z south, +Y up. The four regions meet at the central Crossroads hub (0,0).
import { fbm, smoothstep, clamp } from '../utilities/math';

export const WORLD_SIZE = 3000;
export const WORLD_HALF = WORLD_SIZE / 2;
export const CHUNK_SIZE = 250;
export const TERRAIN_SEGMENTS = 120;

export type RegionId = 'city' | 'desert' | 'mountain' | 'sky' | 'crossroads';
export type RoadStyle = 'city' | 'arterial' | 'highway' | 'desert' | 'mountain' | 'sky' | 'neon' | 'void';

export interface RegionInfo {
  id: RegionId;
  name: string;
  subtitle: string;
  color: string;
  skyTop: string;
  skyHorizon: string;
  fog: string;
  sun: string;
  ambient: number;
  groundGrip: number;
}

export const REGIONS: Record<RegionId, RegionInfo> = {
  city: {
    id: 'city', name: 'Neon City', subtitle: 'Futuristic metro', color: '#00e5ff',
    skyTop: '#0b1226', skyHorizon: '#31406b', fog: '#1a2744', sun: '#ffe2b8', ambient: 0.65, groundGrip: 1.0,
  },
  desert: {
    id: 'desert', name: 'Desert Wasteland', subtitle: 'Open dunes & relics', color: '#f0a24b',
    skyTop: '#3b6fb5', skyHorizon: '#ffc27a', fog: '#e8b07a', sun: '#ffd9a0', ambient: 0.8, groundGrip: 0.84,
  },
  mountain: {
    id: 'mountain', name: 'Mountain Valley', subtitle: 'Forests, lakes & peaks', color: '#4ade80',
    skyTop: '#2a5d9e', skyHorizon: '#bfe0f5', fog: '#a8c6dd', sun: '#fff1d6', ambient: 0.75, groundGrip: 0.92,
  },
  sky: {
    id: 'sky', name: 'Sky District', subtitle: 'Floating islands', color: '#8b5cf6',
    skyTop: '#1b1040', skyHorizon: '#b46be0', fog: '#4a2a7a', sun: '#ffd6ff', ambient: 0.7, groundGrip: 0.8,
  },
  crossroads: {
    id: 'crossroads', name: 'Crossroads', subtitle: 'Shift Hub', color: '#f5f7fa',
    skyTop: '#0e1730', skyHorizon: '#5a6ea8', fog: '#2a3a5e', sun: '#ffffff', ambient: 0.7, groundGrip: 1.0,
  },
};

/** Region by quadrant; the central hub counts as Crossroads. */
export function regionAt(x: number, z: number): RegionId {
  if (Math.abs(x) < 130 && Math.abs(z) < 130) return 'crossroads';
  if (x < 0 && z < 0) return 'city';
  if (x >= 0 && z < 0) return 'desert';
  if (x < 0 && z >= 0) return 'mountain';
  return 'sky';
}

// --- Terrain ---------------------------------------------------------------

const BLEND = 130;

function desertHeight(x: number, z: number): number {
  const dunes = (fbm(x * 0.0035 + 3.1, z * 0.0035 - 1.7, 3, 77) - 0.5) * 16;
  const ripples = Math.sin(x * 0.02 + z * 0.011) * 1.8;
  return 4 + dunes + ripples;
}

function mountainHeight(x: number, z: number): number {
  const n = fbm(x * 0.0021 + 11.3, z * 0.0021 + 5.7, 4, 311);
  const big = 10 + 78 * smoothstep(0.28, 0.92, n);
  const detail = (fbm(x * 0.011, z * 0.011, 2, 97) - 0.5) * 5;
  // Carve a basin for Mirror Lake near (-650, 900).
  const d = Math.hypot(x + 650, z - 900);
  const basin = 30 * Math.exp(-(d * d) / (2 * 105 * 105));
  return Math.max(0.5, big + detail - basin);
}

function skyFloorHeight(x: number, z: number): number {
  return -22 + Math.sin(x * 0.012) * 1.6 + Math.cos(z * 0.01) * 1.6;
}

/** Analytic terrain height. The visual mesh and collider are built from the same function. */
export function terrainHeight(x: number, z: number): number {
  const cx = 1 - smoothstep(-BLEND, BLEND, x);
  const cz = 1 - smoothstep(-BLEND, BLEND, z);
  const wCity = cx * cz;
  const wDesert = (1 - cx) * cz;
  const wMountain = cx * (1 - cz);
  const wSky = (1 - cx) * (1 - cz);
  let h = wCity * 0 + wDesert * desertHeight(x, z) + wMountain * mountainHeight(x, z) + wSky * skyFloorHeight(x, z);
  // Flatten the central hub so the roundabout and region spokes are level.
  const hubFlat = 1 - smoothstep(190, 430, Math.hypot(x, z));
  h *= 1 - hubFlat;
  return h;
}

// --- Terrain grid (bilinear lookup matching the rendered/collidable mesh) -----

const gridCache: { n: number; heights: Float32Array } | null = null;
let terrainGrid: Float32Array | null = null;
const GRID_N = TERRAIN_SEGMENTS + 1;

function ensureGrid(): Float32Array {
  if (terrainGrid) return terrainGrid;
  terrainGrid = new Float32Array(GRID_N * GRID_N);
  for (let iz = 0; iz < GRID_N; iz++) {
    for (let ix = 0; ix < GRID_N; ix++) {
      const x = -WORLD_HALF + (ix / TERRAIN_SEGMENTS) * WORLD_SIZE;
      const z = -WORLD_HALF + (iz / TERRAIN_SEGMENTS) * WORLD_SIZE;
      terrainGrid[iz * GRID_N + ix] = terrainHeight(x, z);
    }
  }
  return terrainGrid;
}

/** Height of the terrain mesh surface (bilinear across the triangle grid). */
export function groundHeight(x: number, z: number): number {
  const g = ensureGrid();
  const fx = clamp(((x + WORLD_HALF) / WORLD_SIZE) * TERRAIN_SEGMENTS, 0, TERRAIN_SEGMENTS - 0.0001);
  const fz = clamp(((z + WORLD_HALF) / WORLD_SIZE) * TERRAIN_SEGMENTS, 0, TERRAIN_SEGMENTS - 0.0001);
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const h00 = g[iz * GRID_N + ix];
  const h10 = g[iz * GRID_N + ix + 1];
  const h01 = g[(iz + 1) * GRID_N + ix];
  const h11 = g[(iz + 1) * GRID_N + ix + 1];
  return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
}

export const TERRAIN_GRID_N = GRID_N;
export { gridCache };

// --- Roads -----------------------------------------------------------------

export interface RoadDef {
  id: string;
  region: RegionId;
  style: RoadStyle;
  width: number;
  lanes: number;
  /** x/z are required; y (if defined) is absolute elevation, else the road follows the terrain. */
  points: { x: number; z: number; y?: number }[];
  closed?: boolean;
  kind?: 'street' | 'highway' | 'bridge' | 'roundabout' | 'ramp' | 'path';
  realityOnly?: 'cyber' | 'void';
  barrier?: boolean;
}

export const CITY_LINES = [-1025, -850, -675, -500, -325, -150];
export const DESERT_SETTLEMENT = { x: 880, z: -640 };
export const MOUNTAIN_VILLAGE = { x: -330, z: 760 };
export const LAKE = { x: -650, z: 900, radius: 150, waterY: 6 };

function buildRoadDefs(): RoadDef[] {
  const roads: RoadDef[] = [];

  // Central roundabout ring.
  const ringRadius = 56;
  const ring: RoadDef = {
    id: 'hub-ring', region: 'crossroads', style: 'highway', width: 20, lanes: 2, kind: 'roundabout', closed: true,
    points: [],
  };
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ring.points.push({ x: Math.cos(a) * ringRadius, z: Math.sin(a) * ringRadius });
  }
  roads.push(ring);

  // Region spokes from the ring to each region's road entry.
  const diag = ringRadius * Math.SQRT1_2;
  const spokes: { from: [number, number]; to: [number, number]; id: string; style: RoadStyle }[] = [
    { from: [-diag, -diag], to: [-150, -150], id: 'spoke-city', style: 'arterial' },
    { from: [diag, -diag], to: [170, -170], id: 'spoke-desert', style: 'highway' },
    { from: [-diag, diag], to: [-170, 170], id: 'spoke-mountain', style: 'mountain' },
  ];
  for (const s of spokes) {
    roads.push({
      id: s.id, region: 'crossroads', style: s.style, width: s.id === 'spoke-city' ? 20 : 16, lanes: 2, kind: 'highway',
      points: [{ x: s.from[0], z: s.from[1] }, { x: (s.from[0] + s.to[0]) / 2, z: (s.from[1] + s.to[1]) / 2 }, { x: s.to[0], z: s.to[1] }],
    });
  }

  // City grid streets (arterials on the two middle lines).
  CITY_LINES.forEach((c, i) => {
    const arterial = i === 2 || i === 3;
    const width = arterial ? 20 : 13;
    roads.push({
      id: `city-ns-${i}`, region: 'city', style: arterial ? 'arterial' : 'city', width, lanes: 2, kind: 'street',
      points: [{ x: c, z: -1025 }, { x: c, z: -150 }],
    });
    roads.push({
      id: `city-ew-${i}`, region: 'city', style: arterial ? 'arterial' : 'city', width, lanes: 2, kind: 'street',
      points: [{ x: -1025, z: c }, { x: -150, z: c }],
    });
  });

  // Desert highway loop.
  roads.push({
    id: 'desert-loop', region: 'desert', style: 'highway', width: 18, lanes: 2, kind: 'highway', closed: true, barrier: true,
    points: [
      { x: 170, z: -170 }, { x: 420, z: -330 }, { x: 760, z: -200 }, { x: 1180, z: -360 }, { x: 1290, z: -760 },
      { x: 1000, z: -1010 }, { x: 560, z: -1050 }, { x: 300, z: -820 }, { x: 230, z: -480 },
    ],
  });
  // Desert settlement streets.
  roads.push({
    id: 'desert-town-1', region: 'desert', style: 'desert', width: 11, lanes: 1, kind: 'street',
    points: [{ x: DESERT_SETTLEMENT.x - 110, z: DESERT_SETTLEMENT.z }, { x: DESERT_SETTLEMENT.x + 110, z: DESERT_SETTLEMENT.z }],
  });
  roads.push({
    id: 'desert-town-2', region: 'desert', style: 'desert', width: 11, lanes: 1, kind: 'street',
    points: [{ x: DESERT_SETTLEMENT.x, z: DESERT_SETTLEMENT.z - 110 }, { x: DESERT_SETTLEMENT.x, z: DESERT_SETTLEMENT.z + 110 }],
  });

  // Mountain loop (winding).
  roads.push({
    id: 'mountain-loop', region: 'mountain', style: 'mountain', width: 13, lanes: 2, kind: 'highway', closed: true,
    points: [
      { x: -170, z: 170 }, { x: -320, z: 300 }, { x: -560, z: 360 }, { x: -800, z: 560 }, { x: -930, z: 850 },
      { x: -650, z: 1080 }, { x: -350, z: 1010 }, { x: -190, z: 760 },
    ],
  });
  // Mountain village lane.
  roads.push({
    id: 'mountain-village', region: 'mountain', style: 'mountain', width: 10, lanes: 1, kind: 'street',
    points: [{ x: MOUNTAIN_VILLAGE.x - 90, z: MOUNTAIN_VILLAGE.z }, { x: MOUNTAIN_VILLAGE.x, z: MOUNTAIN_VILLAGE.z + 65 }, { x: MOUNTAIN_VILLAGE.x + 100, z: MOUNTAIN_VILLAGE.z }],
  });

  // Sky District: elevated ramp from the hub and a floating loop.
  roads.push({
    id: 'sky-ramp', region: 'sky', style: 'sky', width: 16, lanes: 2, kind: 'ramp', barrier: true,
    points: [
      { x: diag, z: diag, y: 0.6 }, { x: 190, z: 190, y: 7 }, { x: 300, z: 300, y: 34 }, { x: 400, z: 400, y: 60 }, { x: 480, z: 480, y: 74 },
    ],
  });
  roads.push({
    id: 'sky-loop', region: 'sky', style: 'sky', width: 16, lanes: 2, kind: 'bridge', closed: true, barrier: true,
    points: [
      { x: 480, z: 480, y: 74 }, { x: 700, z: 330, y: 88 }, { x: 980, z: 480, y: 82 }, { x: 1230, z: 700, y: 95 },
      { x: 1180, z: 1040, y: 76 }, { x: 860, z: 1200, y: 88 }, { x: 560, z: 1050, y: 96 }, { x: 380, z: 760, y: 78 },
    ],
  });

  // Reality-only roads: extra geometry that only exists in Cyber or Void reality.
  roads.push({
    id: 'cyber-skyway', region: 'city', style: 'neon', width: 16, lanes: 2, kind: 'bridge', closed: true, realityOnly: 'cyber', barrier: true,
    points: [
      { x: -620, z: -330, y: 52 }, { x: -330, z: -320, y: 50 }, { x: -250, z: -620, y: 56 }, { x: -380, z: -950, y: 52 },
      { x: -700, z: -1000, y: 56 }, { x: -1000, z: -820, y: 50 }, { x: -1050, z: -560, y: 54 }, { x: -950, z: -330, y: 52 },
    ],
  });
  roads.push({
    id: 'cyber-ramp', region: 'city', style: 'neon', width: 14, lanes: 2, kind: 'ramp', realityOnly: 'cyber', barrier: true,
    points: [
      { x: -600, z: -600, y: 0.5 }, { x: -610, z: -520, y: 18 }, { x: -618, z: -430, y: 38 }, { x: -620, z: -330, y: 52 },
    ],
  });
  roads.push({
    id: 'void-path', region: 'sky', style: 'void', width: 14, lanes: 2, kind: 'path', closed: true, realityOnly: 'void', barrier: false,
    points: [
      { x: 380, z: 1020, y: 165 }, { x: 600, z: 650, y: 160 }, { x: 900, z: 760, y: 150 }, { x: 1150, z: 900, y: 170 },
      { x: 1000, z: 1150, y: 140 }, { x: 650, z: 1250, y: 155 },
    ],
  });
  roads.push({
    id: 'void-ramp', region: 'sky', style: 'void', width: 13, lanes: 2, kind: 'ramp', realityOnly: 'void',
    points: [
      { x: 560, z: 1050, y: 96 }, { x: 500, z: 1040, y: 120 }, { x: 430, z: 1030, y: 148 }, { x: 380, z: 1020, y: 165 },
    ],
  });

  return roads;
}

export const ROADS: RoadDef[] = buildRoadDefs();

// --- Floating islands --------------------------------------------------------

export interface IslandDef { x: number; z: number; y: number; radius: number; seed: number; secret?: boolean }

export const ISLANDS: IslandDef[] = [
  { x: 700, z: 330, y: 84, radius: 62, seed: 11 },
  { x: 980, z: 480, y: 78, radius: 78, seed: 23 },
  { x: 1230, z: 700, y: 90, radius: 66, seed: 37 },
  { x: 1180, z: 1040, y: 72, radius: 58, seed: 41 },
  { x: 860, z: 1200, y: 84, radius: 84, seed: 59 },
  { x: 560, z: 1050, y: 92, radius: 56, seed: 67 },
  { x: 380, z: 760, y: 74, radius: 46, seed: 73 },
  { x: 1350, z: 1250, y: 118, radius: 48, seed: 89, secret: true },
  { x: 150, z: 1150, y: 62, radius: 40, seed: 97, secret: true },
];

// --- Landmarks (optional discoveries) ---------------------------------------

export interface LandmarkDef {
  id: string; name: string; region: RegionId; x: number; z: number; y?: number; radius: number; reward: number; desc: string;
}

export const LANDMARKS: LandmarkDef[] = [
  { id: 'shift-hub', name: 'Shift Hub', region: 'crossroads', x: 0, z: 0, radius: 60, reward: 20, desc: 'The ring where all four regions meet.' },
  { id: 'neon-spire', name: 'Neon Spire Plaza', region: 'city', x: -587, z: -587, radius: 45, reward: 30, desc: 'The heart of Neon City.' },
  { id: 'city-garage', name: 'Glitchworks Garage', region: 'city', x: -587, z: -762, radius: 22, reward: 25, desc: 'Your home garage in Neon City.' },
  { id: 'midnight-crossing', name: 'Midnight Crossing', region: 'city', x: -500, z: -325, radius: 30, reward: 20, desc: 'The busiest interchange in the city.' },
  { id: 'west-dock', name: 'West Arcade', region: 'city', x: -850, z: -675, radius: 30, reward: 20, desc: 'A quiet corner of the western blocks.' },
  { id: 'solar-array', name: 'Helios Solar Array', region: 'desert', x: 1040, z: -560, radius: 70, reward: 35, desc: 'Endless mirrors in the sand.' },
  { id: 'derelict-tower', name: 'Derelict Relay Tower', region: 'desert', x: 520, z: -880, radius: 40, reward: 35, desc: 'An abandoned future, half buried.' },
  { id: 'dust-settlement', name: 'Dust Junction', region: 'desert', x: DESERT_SETTLEMENT.x, z: DESERT_SETTLEMENT.z, radius: 55, reward: 30, desc: 'A small settlement on the desert highway.' },
  { id: 'crashed-ship', name: 'Fallen Survey Ship', region: 'desert', x: 1330, z: -1010, radius: 45, reward: 45, desc: 'A wreck from the first Shift experiment.' },
  { id: 'mirror-lake', name: 'Mirror Lake', region: 'mountain', x: LAKE.x - 130, z: LAKE.z + 40, radius: 50, reward: 35, desc: 'Still water below the peaks.' },
  { id: 'pine-village', name: 'Pine Hollow', region: 'mountain', x: MOUNTAIN_VILLAGE.x, z: MOUNTAIN_VILLAGE.z, radius: 40, reward: 30, desc: 'A quiet mountain village.' },
  { id: 'observatory', name: 'Peak Observatory', region: 'mountain', x: -1150, z: 1200, radius: 50, reward: 50, desc: 'The highest viewpoint in the valley.' },
  { id: 'north-bridge', name: 'Cedar Ridge Bridge', region: 'mountain', x: -800, z: 560, radius: 35, reward: 25, desc: 'A scenic crossing on the mountain loop.' },
  { id: 'first-isle', name: 'First Floating Isle', region: 'sky', x: 700, z: 330, y: 88, radius: 45, reward: 40, desc: 'The gateway island of the Sky District.' },
  { id: 'cloud-gate', name: 'Cloud Gate', region: 'sky', x: 980, z: 480, y: 82, radius: 50, reward: 40, desc: 'An arch of light above the clouds.' },
  { id: 'sky-bazaar', name: 'Sky Bazaar', region: 'sky', x: 1230, z: 700, y: 94, radius: 45, reward: 45, desc: 'Floating market platforms in the sky.' },
  { id: 'secret-isle', name: 'Secret Isle', region: 'sky', x: 1350, z: 1250, y: 122, radius: 40, reward: 75, desc: 'A hidden island far above the loop.' },
];

// Garages where the Vehicle Lab can be opened from the world.
export const GARAGE_LOCATIONS = [
  { id: 'home', name: 'Glitchworks Garage', x: -587, z: -762, rot: 0 },
  { id: 'hub', name: 'Hub Service Bay', x: 96, z: -96, rot: Math.PI / 4 },
];

export const SPAWN = { x: -500, z: -700, yaw: 0 };

/** Visual/colour scheme for each road style. */
export const ROAD_STYLES: Record<RoadStyle, { color: string; emissive: string; emissiveIntensity: number; line: string }> = {
  city: { color: '#20242c', emissive: '#000000', emissiveIntensity: 0, line: '#d7dbe3' },
  arterial: { color: '#1b1f27', emissive: '#000000', emissiveIntensity: 0, line: '#ffd166' },
  highway: { color: '#1a1d24', emissive: '#000000', emissiveIntensity: 0, line: '#e6eaf2' },
  desert: { color: '#6f5c46', emissive: '#000000', emissiveIntensity: 0, line: '#e8d9bb' },
  mountain: { color: '#2a2c30', emissive: '#000000', emissiveIntensity: 0, line: '#e6eaf2' },
  sky: { color: '#3a3566', emissive: '#7c5cff', emissiveIntensity: 0.35, line: '#d6c8ff' },
  neon: { color: '#0e0d24', emissive: '#00e5ff', emissiveIntensity: 1.1, line: '#ff4fd8' },
  void: { color: '#120a26', emissive: '#8b5cf6', emissiveIntensity: 0.9, line: '#c4b5fd' },
};
