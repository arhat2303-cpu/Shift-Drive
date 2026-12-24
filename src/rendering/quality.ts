// Graphics presets and automatic hardware recommendation.
export type QualityId = 'low' | 'medium' | 'high' | 'ultra';

export interface QualitySettings {
  id: QualityId;
  label: string;
  desc: string;
  /** Renderer pixel ratio cap */
  pixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Active chunk radius (in 250 m chunks) */
  chunkRadius: number;
  trafficMax: number;
  ghostMax: number;
  rainDrops: number;
  dustParticles: number;
  clouds: boolean;
  antialias: boolean;
  dynamicResolution: boolean;
}

export const QUALITY_PRESETS: Record<QualityId, QualitySettings> = {
  low: {
    id: 'low', label: 'LOW', desc: 'Reduced resolution, minimal shadows, lighter traffic.',
    pixelRatio: 0.75, shadows: false, shadowMapSize: 512, chunkRadius: 2, trafficMax: 8, ghostMax: 3,
    rainDrops: 250, dustParticles: 120, clouds: false, antialias: false, dynamicResolution: true,
  },
  medium: {
    id: 'medium', label: 'MEDIUM', desc: 'Balanced resolution and standard effects.',
    pixelRatio: 1.0, shadows: true, shadowMapSize: 1024, chunkRadius: 3, trafficMax: 16, ghostMax: 5,
    rainDrops: 600, dustParticles: 250, clouds: true, antialias: true, dynamicResolution: true,
  },
  high: {
    id: 'high', label: 'HIGH', desc: 'Better lighting, longer view distance, detailed shadows.',
    pixelRatio: 1.5, shadows: true, shadowMapSize: 2048, chunkRadius: 4, trafficMax: 26, ghostMax: 8,
    rainDrops: 900, dustParticles: 400, clouds: true, antialias: true, dynamicResolution: false,
  },
  ultra: {
    id: 'ultra', label: 'ULTRA', desc: 'Extra effects for capable devices.',
    pixelRatio: 2.0, shadows: true, shadowMapSize: 4096, chunkRadius: 5, trafficMax: 36, ghostMax: 10,
    rainDrops: 1400, dustParticles: 600, clouds: true, antialias: true, dynamicResolution: false,
  },
};

/**
 * Recommend a preset from device signals. Returns the preset and the reason shown to the player.
 */
export function recommendQuality(opts: {
  ua: string;
  cores: number;
  memoryGb?: number;
  touch: boolean;
  screenPixels: number;
  reducedMotion?: boolean;
}): { quality: QualityId; reason: string } {
  return recommendQualityInner(opts);
}

function recommendQualityInner(opts: { ua: string; cores: number; memoryGb?: number; touch: boolean; screenPixels: number; reducedMotion?: boolean }): { quality: QualityId; reason: string } {
  const mem = opts.memoryGb ?? 4;
  if (opts.cores <= 2 || mem <= 1) return { quality: 'low', reason: 'Low device memory or few CPU cores detected.' };
  if (opts.touch) {
    if (opts.cores >= 8 && mem >= 8 && opts.screenPixels <= 4200000) {
      return { quality: 'medium', reason: 'Capable tablet: balanced preset chosen for smooth touch play.' };
    }
    return { quality: 'low', reason: 'Tablet or phone detected: lighter preset chosen for stable frame rate.' };
  }
  if (opts.cores >= 8 && mem >= 8) return { quality: 'high', reason: 'Desktop-class hardware detected.' };
  if (opts.cores >= 4 && mem >= 4) return { quality: 'medium', reason: 'Mid-range hardware detected.' };
  return { quality: 'low', reason: 'Limited hardware detected.' };
}
