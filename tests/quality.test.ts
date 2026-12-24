import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS, recommendQuality, type QualityId } from '../src/rendering/quality';
import { REGIONS, regionAt, terrainHeight } from '../src/world/worldConfig';

describe('graphics quality presets', () => {
  it('defines low, medium, high and ultra with increasing budgets', () => {
    const ids: QualityId[] = ['low', 'medium', 'high', 'ultra'];
    expect(Object.keys(QUALITY_PRESETS).sort()).toEqual([...ids].sort());
    const p = ids.map((id) => QUALITY_PRESETS[id]);
    for (const preset of p) expect(preset.id).toBeTruthy();
    for (let i = 1; i < p.length; i++) {
      expect(p[i].shadowMapSize).toBeGreaterThanOrEqual(p[i - 1].shadowMapSize);
      expect(p[i].trafficMax).toBeGreaterThanOrEqual(p[i - 1].trafficMax);
      expect(p[i].ghostMax).toBeGreaterThanOrEqual(p[i - 1].ghostMax);
      expect(p[i].pixelRatio).toBeGreaterThanOrEqual(p[i - 1].pixelRatio);
    }
  });

  it('recommends a valid preset for typical devices', () => {
    const ids: QualityId[] = ['low', 'medium', 'high', 'ultra'];
    const tablet = recommendQuality({ ua: 'Android', cores: 8, memoryGb: 4, touch: true, screenPixels: 2_000_000 });
    expect(ids).toContain(tablet.quality);
    expect(tablet.reason.length).toBeGreaterThan(3);
    const desktop = recommendQuality({ ua: 'Windows', cores: 16, memoryGb: 16, touch: false, screenPixels: 2_000_000 });
    expect(['high', 'ultra']).toContain(desktop.quality);
    const potato = recommendQuality({ ua: 'Android', cores: 2, memoryGb: 2, touch: true, screenPixels: 3_000_000 });
    expect(['low', 'medium']).toContain(potato.quality);
  });
});

describe('world configuration', () => {
  it('has the four main regions in four quadrants', () => {
    for (const id of ['city', 'desert', 'mountain', 'sky']) expect(REGIONS[id as keyof typeof REGIONS]).toBeTruthy();
    expect(regionAt(-500, -700)).toBe('city');
    expect(regionAt(500, -700)).toBe('desert');
    expect(regionAt(-500, 700)).toBe('mountain');
    expect(regionAt(500, 700)).toBe('sky');
  });

  it('produces finite terrain heights across the world', () => {
    for (let x = -1400; x <= 1400; x += 280) {
      for (let z = -1400; z <= 1400; z += 280) {
        const h = terrainHeight(x, z);
        expect(Number.isFinite(h)).toBe(true);
        expect(Math.abs(h)).toBeLessThan(260);
      }
    }
  });
});
