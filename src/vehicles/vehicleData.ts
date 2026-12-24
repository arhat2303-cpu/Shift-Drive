// Vehicle catalogue and cosmetic definitions. All vehicles are original fictional designs.

export type VehicleId = 'stryde' | 'vortex' | 'phantom' | 'titan' | 'retrox' | 'aether' | 'pulse' | 'nomad';

export type Finish = 'gloss' | 'metallic' | 'matte' | 'pearl';
export type WheelDesign = 'aero' | 'mesh' | 'star' | 'offroad' | 'blade';
export type SpoilerDesign = 'none' | 'lip' | 'wing' | 'bigwing';
export type BodyKit = 'stock' | 'wide' | 'aero';
export type DecalDesign = 'none' | 'stripes' | 'racing' | 'visor';
export type ExhaustStyle = 'stock' | 'dual' | 'neon';
export type HandlingPreset = 'balanced' | 'arcade' | 'exploration' | 'float' | 'drift';

export interface VehicleConfig {
  vehicleId: VehicleId;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  finish: Finish;
  wheelDesign: WheelDesign;
  /** Wheel size multiplier, 0.85 .. 1.2 */
  wheelSize: number;
  suspension: 'stock' | 'low' | 'lift' | 'race';
  spoiler: SpoilerDesign;
  bodyKit: BodyKit;
  /** Window tint, 0 (clear) .. 1 (dark) */
  tint: number;
  headlight: string;
  /** Hex color or 'off' */
  underglow: string;
  decal: DecalDesign;
  exhaust: ExhaustStyle;
  realityFx: boolean;
  handling: HandlingPreset;
}

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  tagline: string;
  className: string;
  length: number;
  width: number;
  wheelR: number;
  clearance: number;
  wheelbase: number;
  track: number;
  mass: number;
  /** Top speed in m/s */
  maxSpeed: number;
  /** Engine acceleration in m/s^2 */
  accel: number;
  brake: number;
  /** Peak steering angle in radians at low speed */
  steerMax: number;
  /** Grip multiplier (higher = more lateral grip) */
  grip: number;
  /** Side-view body silhouette: [x along length (front +), y up] */
  bodyProfile: [number, number][];
  /** Side-view glasshouse silhouette */
  glassProfile: [number, number][];
  defaultConfig: Partial<VehicleConfig> & Pick<VehicleConfig, 'primary' | 'secondary' | 'accent'>;
}

export const VEHICLES: VehicleSpec[] = [
  {
    id: 'stryde', name: 'STRYDE', tagline: 'Everyday street machine', className: 'Street',
    length: 4.2, width: 1.82, wheelR: 0.34, clearance: 0.22, wheelbase: 2.55, track: 1.56, mass: 1180,
    maxSpeed: 52.8, accel: 12.5, brake: 26, steerMax: 0.58, grip: 1.0,
    bodyProfile: [[-2.1, 0.42], [2.1, 0.42], [2.1, 0.68], [1.98, 0.86], [1.0, 0.98], [-1.55, 1.02], [-2.05, 0.95], [-2.1, 0.62]],
    glassProfile: [[1.02, 0.96], [0.35, 1.43], [-0.85, 1.45], [-1.6, 1.0]],
    defaultConfig: { primary: '#00b8d9', secondary: '#111827', accent: '#f5f7fa', spoiler: 'lip', wheelDesign: 'aero' },
  },
  {
    id: 'vortex', name: 'VORTEX', tagline: 'Mid-engine track weapon', className: 'Supercar',
    length: 4.6, width: 1.98, wheelR: 0.36, clearance: 0.15, wheelbase: 2.72, track: 1.7, mass: 1320,
    maxSpeed: 80.5, accel: 18.5, brake: 30, steerMax: 0.52, grip: 1.12,
    bodyProfile: [[-2.3, 0.3], [2.3, 0.3], [2.3, 0.48], [2.05, 0.62], [1.0, 0.72], [0.4, 0.8], [-1.5, 0.92], [-2.25, 0.86], [-2.3, 0.55]],
    glassProfile: [[1.0, 0.72], [0.15, 1.12], [-0.75, 1.14], [-1.45, 0.92]],
    defaultConfig: { primary: '#e0243a', secondary: '#0b0d12', accent: '#00e5ff', spoiler: 'wing', wheelDesign: 'mesh' },
  },
  {
    id: 'phantom', name: 'PHANTOM', tagline: 'Hypercar from the far future', className: 'Hypercar',
    length: 4.8, width: 2.05, wheelR: 0.36, clearance: 0.13, wheelbase: 2.85, track: 1.76, mass: 1280,
    maxSpeed: 100, accel: 22.5, brake: 32, steerMax: 0.5, grip: 1.18,
    bodyProfile: [[-2.4, 0.28], [2.4, 0.28], [2.4, 0.44], [2.15, 0.56], [0.9, 0.66], [0.1, 0.74], [-1.7, 0.82], [-2.4, 0.8], [-2.4, 0.5]],
    glassProfile: [[0.9, 0.66], [0.0, 1.05], [-0.8, 1.06], [-1.6, 0.84]],
    defaultConfig: { primary: '#8b5cf6', secondary: '#080b12', accent: '#00e5ff', spoiler: 'bigwing', wheelDesign: 'blade' },
  },
  {
    id: 'titan', name: 'TITAN', tagline: 'Off-road expedition SUV', className: 'Off-road',
    length: 4.9, width: 2.12, wheelR: 0.48, clearance: 0.42, wheelbase: 2.9, track: 1.8, mass: 2200,
    maxSpeed: 44.4, accel: 10, brake: 24, steerMax: 0.6, grip: 0.96,
    bodyProfile: [[-2.45, 0.55], [2.45, 0.55], [2.45, 1.05], [2.3, 1.22], [1.25, 1.3], [-2.35, 1.32], [-2.45, 1.15]],
    glassProfile: [[1.25, 1.28], [0.75, 1.95], [-2.1, 1.97], [-2.35, 1.34]],
    defaultConfig: { primary: '#2f6b4f', secondary: '#1b1f27', accent: '#c7d2e0', spoiler: 'none', wheelDesign: 'offroad', suspension: 'lift', wheelSize: 1.05 },
  },
  {
    id: 'retrox', name: 'RETRO-X', tagline: 'Classic muscle, reborn', className: 'Muscle',
    length: 4.9, width: 1.95, wheelR: 0.36, clearance: 0.2, wheelbase: 2.9, track: 1.64, mass: 1550,
    maxSpeed: 61, accel: 15, brake: 25, steerMax: 0.56, grip: 0.94,
    bodyProfile: [[-2.45, 0.36], [2.45, 0.36], [2.45, 0.7], [2.35, 0.86], [0.65, 0.95], [-1.6, 0.98], [-2.4, 0.95], [-2.45, 0.6]],
    glassProfile: [[0.65, 0.94], [0.05, 1.32], [-0.75, 1.34], [-1.7, 0.98]],
    defaultConfig: { primary: '#f08a24', secondary: '#15171c', accent: '#f5f7fa', spoiler: 'lip', wheelDesign: 'star', decal: 'stripes' },
  },
  {
    id: 'aether', name: 'AETHER', tagline: 'Reality-bending concept', className: 'Concept',
    length: 4.7, width: 2.0, wheelR: 0.38, clearance: 0.16, wheelbase: 2.8, track: 1.72, mass: 1350,
    maxSpeed: 91.6, accel: 20, brake: 29, steerMax: 0.54, grip: 1.08,
    bodyProfile: [[-2.35, 0.3], [2.35, 0.3], [2.35, 0.5], [2.0, 0.62], [0.9, 0.7], [-2.0, 0.86], [-2.35, 0.72]],
    glassProfile: [[0.9, 0.68], [-0.1, 1.05], [-1.15, 0.98], [-1.95, 0.86]],
    defaultConfig: { primary: '#dfe6f0', secondary: '#1a2233', accent: '#8b5cf6', spoiler: 'none', wheelDesign: 'blade', underglow: '#8b5cf6', realityFx: true },
  },
  {
    id: 'pulse', name: 'PULSE', tagline: 'Silent electric sport coupe', className: 'Electric',
    length: 4.5, width: 1.9, wheelR: 0.35, clearance: 0.17, wheelbase: 2.7, track: 1.64, mass: 1480,
    maxSpeed: 69.4, accel: 19, brake: 28, steerMax: 0.56, grip: 1.06,
    bodyProfile: [[-2.25, 0.36], [2.25, 0.36], [2.25, 0.6], [2.1, 0.8], [1.1, 0.9], [0.55, 0.98], [-1.6, 1.04], [-2.2, 0.98], [-2.25, 0.6]],
    glassProfile: [[1.1, 0.9], [0.3, 1.34], [-0.9, 1.38], [-1.65, 1.04]],
    defaultConfig: { primary: '#e8f6ff', secondary: '#0e1622', accent: '#00e5ff', spoiler: 'lip', wheelDesign: 'aero', underglow: '#00e5ff', realityFx: true },
  },
  {
    id: 'nomad', name: 'NOMAD', tagline: 'Explore every reality', className: 'Rover',
    length: 4.6, width: 2.0, wheelR: 0.44, clearance: 0.36, wheelbase: 2.75, track: 1.74, mass: 1850,
    maxSpeed: 48.6, accel: 11, brake: 25, steerMax: 0.6, grip: 1.0,
    bodyProfile: [[-2.3, 0.5], [2.3, 0.5], [2.3, 0.95], [2.2, 1.12], [1.3, 1.2], [-2.25, 1.22], [-2.3, 1.0]],
    glassProfile: [[1.3, 1.18], [0.85, 1.78], [-1.95, 1.8], [-2.25, 1.24]],
    defaultConfig: { primary: '#c9a35c', secondary: '#22272f', accent: '#00e5ff', spoiler: 'none', wheelDesign: 'offroad', suspension: 'lift', wheelSize: 1.0, decal: 'racing' },
  },
];

export function getSpec(id: VehicleId): VehicleSpec {
  return VEHICLES.find((v) => v.id === id) || VEHICLES[0];
}

export function defaultConfigFor(id: VehicleId): VehicleConfig {
  const spec = getSpec(id);
  return {
    vehicleId: id,
    name: spec.name,
    primary: spec.defaultConfig.primary,
    secondary: spec.defaultConfig.secondary,
    accent: spec.defaultConfig.accent,
    finish: 'gloss',
    wheelDesign: spec.defaultConfig.wheelDesign ?? 'aero',
    wheelSize: spec.defaultConfig.wheelSize ?? 1,
    suspension: spec.defaultConfig.suspension ?? 'stock',
    spoiler: spec.defaultConfig.spoiler ?? 'none',
    bodyKit: 'stock',
    tint: 0.35,
    headlight: '#eaf6ff',
    underglow: spec.defaultConfig.underglow ?? 'off',
    decal: spec.defaultConfig.decal ?? 'none',
    exhaust: 'stock',
    realityFx: spec.defaultConfig.realityFx ?? false,
    handling: 'balanced',
  };
}

export interface HandlingMods {
  accel: number;
  maxSpeed: number;
  grip: number;
  steer: number;
  yaw: number;
  brake: number;
  gravityScale: number;
}

export const HANDLING_PRESETS: Record<HandlingPreset, { label: string; desc: string; mods: HandlingMods }> = {
  balanced: { label: 'Balanced', desc: 'Neutral grip and response.', mods: { accel: 1, maxSpeed: 1, grip: 1, steer: 1, yaw: 1, brake: 1, gravityScale: 1 } },
  arcade: { label: 'Arcade', desc: 'Faster response, stronger grip.', mods: { accel: 1.18, maxSpeed: 1.04, grip: 1.12, steer: 1.12, yaw: 1.15, brake: 1.1, gravityScale: 1 } },
  exploration: { label: 'Exploration', desc: 'Stable and predictable off-road.', mods: { accel: 0.95, maxSpeed: 0.94, grip: 1.08, steer: 0.95, yaw: 0.95, brake: 1.05, gravityScale: 1 } },
  float: { label: 'Float', desc: 'Lower gravity, gliding feel.', mods: { accel: 0.92, maxSpeed: 1.0, grip: 0.88, steer: 0.95, yaw: 0.9, brake: 0.95, gravityScale: 0.55 } },
  drift: { label: 'Drift', desc: 'Loose rear end, sharp rotation.', mods: { accel: 1.08, maxSpeed: 1.0, grip: 0.72, steer: 1.18, yaw: 1.35, brake: 1.05, gravityScale: 1 } },
};

// Paint swatches available in the Vehicle Lab. Some are unlocked with GlitchCoins.
export interface PaintSwatch { hex: string; name: string; price: number }

export const PAINT_SWATCHES: PaintSwatch[] = [
  { hex: '#00b8d9', name: 'Cyan Pulse', price: 0 },
  { hex: '#e0243a', name: 'Signal Red', price: 0 },
  { hex: '#f08a24', name: 'Sunset Orange', price: 0 },
  { hex: '#2f6b4f', name: 'Forest', price: 0 },
  { hex: '#c9a35c', name: 'Desert Gold', price: 0 },
  { hex: '#dfe6f0', name: 'Pearl White', price: 0 },
  { hex: '#1b1f27', name: 'Midnight', price: 0 },
  { hex: '#8b5cf6', name: 'Neon Purple', price: 0 },
  { hex: '#00e5ff', name: 'Electric Cyan', price: 80 },
  { hex: '#ff4fd8', name: 'Hyper Magenta', price: 80 },
  { hex: '#9cff2e', name: 'Acid Lime', price: 100 },
  { hex: '#ffd166', name: 'Solar Gold', price: 120 },
  { hex: '#3a5bff', name: 'Deep Cobalt', price: 100 },
  { hex: '#ff6b3d', name: 'Volcano', price: 120 },
  { hex: '#7cf5d0', name: 'Mint Glow', price: 140 },
  { hex: '#b8bcc8', name: 'Liquid Chrome', price: 160 },
];

export const UNDERGLOW_COLORS: { hex: string; name: string; price: number }[] = [
  { hex: '#00e5ff', name: 'Cyan', price: 0 },
  { hex: '#8b5cf6', name: 'Purple', price: 0 },
  { hex: '#ff4fd8', name: 'Magenta', price: 60 },
  { hex: '#9cff2e', name: 'Lime', price: 60 },
  { hex: '#ff8a3d', name: 'Amber', price: 60 },
  { hex: '#f5f7fa', name: 'White', price: 40 },
];

export const HEADLIGHT_COLORS: { hex: string; name: string }[] = [
  { hex: '#eaf6ff', name: 'Ice White' },
  { hex: '#00e5ff', name: 'Cyan' },
  { hex: '#8b5cf6', name: 'Violet' },
  { hex: '#ffd166', name: 'Warm Gold' },
  { hex: '#ff4fd8', name: 'Magenta' },
];

export const WHEEL_DESIGNS: { id: WheelDesign; name: string; price: number }[] = [
  { id: 'aero', name: 'Aero Disc', price: 0 },
  { id: 'star', name: 'Star Five', price: 0 },
  { id: 'mesh', name: 'Mesh Race', price: 100 },
  { id: 'blade', name: 'Turbine Blade', price: 140 },
  { id: 'offroad', name: 'Trail Knobby', price: 90 },
];

export const FINISHES: { id: Finish; name: string; price: number; desc: string }[] = [
  { id: 'gloss', name: 'Gloss', price: 0, desc: 'Deep reflective clear coat.' },
  { id: 'metallic', name: 'Metallic', price: 0, desc: 'Flake shine with stronger highlights.' },
  { id: 'matte', name: 'Matte', price: 0, desc: 'Flat finish without gloss.' },
  { id: 'pearl', name: 'Pearlescent', price: 150, desc: 'Shift-color clear coat.' },
];
