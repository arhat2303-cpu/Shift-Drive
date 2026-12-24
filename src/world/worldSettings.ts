// World Controller settings, validation and presets.
import { clamp } from '../utilities/math';

export type WeatherType = 'clear' | 'cloudy' | 'rain' | 'fog' | 'dust';
export type RealityId = 'origin' | 'cyber' | 'void';

export interface WorldSettings {
  /** 0..24 hours */
  timeOfDay: number;
  /** Day/night cycle speed. 0 = frozen, 1 = full day in 10 minutes. */
  cycleSpeed: number;
  weather: WeatherType;
  rainIntensity: number;
  fogDensity: number;
  cloudDensity: number;
  wind: number;
  trafficDensity: number;
  /** Fictional gravity in m/s^2 */
  gravity: number;
  /** Fictional road friction multiplier */
  roadFriction: number;
  simSpeed: number;
  ghostDensity: number;
  /** Exposure / lighting multiplier */
  lighting: number;
}

export const DEFAULT_WORLD_SETTINGS: WorldSettings = {
  timeOfDay: 15.5,
  cycleSpeed: 0.4,
  weather: 'clear',
  rainIntensity: 0.6,
  fogDensity: 0.15,
  cloudDensity: 0.45,
  wind: 0.3,
  trafficDensity: 0.6,
  gravity: 9.81,
  roadFriction: 1.0,
  simSpeed: 1.0,
  ghostDensity: 1.0,
  lighting: 1.0,
};

export interface WorldPreset {
  id: string;
  name: string;
  desc: string;
  settings: Partial<WorldSettings>;
  reality?: RealityId;
}

export const WORLD_PRESETS: WorldPreset[] = [
  {
    id: 'sunny-afternoon', name: 'Sunny Afternoon', desc: 'Clear skies and warm light.',
    settings: { timeOfDay: 14.5, cycleSpeed: 0.4, weather: 'clear', rainIntensity: 0, fogDensity: 0.1, cloudDensity: 0.35, wind: 0.25, gravity: 9.81, roadFriction: 1, lighting: 1, trafficDensity: 0.6 },
    reality: 'origin',
  },
  {
    id: 'midnight-neon', name: 'Midnight Neon', desc: 'Night city with dense traffic.',
    settings: { timeOfDay: 0.5, cycleSpeed: 0, weather: 'clear', rainIntensity: 0, fogDensity: 0.2, cloudDensity: 0.4, wind: 0.2, gravity: 9.81, roadFriction: 1, lighting: 1.1, trafficDensity: 0.9 },
    reality: 'cyber',
  },
  {
    id: 'rainy-city', name: 'Rainy City', desc: 'Wet roads, low grip, heavy rain.',
    settings: { timeOfDay: 17.5, cycleSpeed: 0.2, weather: 'rain', rainIntensity: 0.85, fogDensity: 0.4, cloudDensity: 0.85, wind: 0.55, gravity: 9.81, roadFriction: 0.78, lighting: 0.9, trafficDensity: 0.5 },
    reality: 'origin',
  },
  {
    id: 'desert-sunset', name: 'Desert Sunset', desc: 'Golden hour over the dunes.',
    settings: { timeOfDay: 18.4, cycleSpeed: 0.1, weather: 'clear', rainIntensity: 0, fogDensity: 0.3, cloudDensity: 0.3, wind: 0.35, gravity: 9.81, roadFriction: 0.92, lighting: 1.05, trafficDensity: 0.35 },
    reality: 'origin',
  },
  {
    id: 'mountain-morning', name: 'Mountain Morning', desc: 'Cool mist in the valley.',
    settings: { timeOfDay: 7.4, cycleSpeed: 0.3, weather: 'fog', rainIntensity: 0, fogDensity: 0.55, cloudDensity: 0.35, wind: 0.2, gravity: 9.81, roadFriction: 0.95, lighting: 1, trafficDensity: 0.4 },
    reality: 'origin',
  },
  {
    id: 'cosmic-void', name: 'Cosmic Void', desc: 'Low gravity, dark skies, floating paths.',
    settings: { timeOfDay: 23, cycleSpeed: 0, weather: 'clear', rainIntensity: 0, fogDensity: 0.25, cloudDensity: 0.2, wind: 0.4, gravity: 4.2, roadFriction: 1.05, lighting: 1.05, trafficDensity: 0.5 },
    reality: 'void',
  },
  {
    id: 'zero-gravity', name: 'Zero Gravity', desc: 'Barely tethered to the ground.',
    settings: { gravity: 1.2, roadFriction: 1.0, timeOfDay: 21, cycleSpeed: 0, lighting: 1 },
    reality: 'void',
  },
  {
    id: 'custom-reality', name: 'Custom Reality', desc: 'Randomised mix of realities.',
    settings: { gravity: 6.5, roadFriction: 0.9, lighting: 1.1, timeOfDay: 20 },
    reality: 'cyber',
  },
];

function num(v: unknown, fallback: number, lo: number, hi: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
}

/** Clamp and repair arbitrary data into valid WorldSettings. */
export function validateWorldSettings(raw: unknown): WorldSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_WORLD_SETTINGS;
  const weather = ['clear', 'cloudy', 'rain', 'fog', 'dust'].includes(String(r.weather)) ? (r.weather as WeatherType) : d.weather;
  return {
    timeOfDay: num(r.timeOfDay, d.timeOfDay, 0, 24),
    cycleSpeed: num(r.cycleSpeed, d.cycleSpeed, 0, 4),
    weather,
    rainIntensity: num(r.rainIntensity, d.rainIntensity, 0, 1),
    fogDensity: num(r.fogDensity, d.fogDensity, 0, 1),
    cloudDensity: num(r.cloudDensity, d.cloudDensity, 0, 1),
    wind: num(r.wind, d.wind, 0, 1),
    trafficDensity: num(r.trafficDensity, d.trafficDensity, 0, 1),
    gravity: num(r.gravity, d.gravity, 0.4, 24),
    roadFriction: num(r.roadFriction, d.roadFriction, 0.3, 1.6),
    simSpeed: num(r.simSpeed, d.simSpeed, 0.25, 2),
    ghostDensity: num(r.ghostDensity, d.ghostDensity, 0, 1),
    lighting: num(r.lighting, d.lighting, 0.5, 1.8),
  };
}
