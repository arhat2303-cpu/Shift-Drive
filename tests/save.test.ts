import { describe, expect, it } from 'vitest';
import { defaultConfigFor, HANDLING_PRESETS, VEHICLES } from '../src/vehicles/vehicleData';
import { SAVE_VERSION, validateConfig, validateImportedSave, validatePlayer, validateSettings, wrapExport } from '../src/storage/save';
import { DEFAULT_WORLD_SETTINGS, validateWorldSettings } from '../src/world/worldSettings';
import { validateCustomWorld } from '../src/construction/roadforge';
import { validateMix, defaultMixPresets } from '../src/reality/reality';
import { CurrencyService, SHOP_ITEMS } from '../src/currency/currency';

describe('config and vehicle data', () => {
  it('has the eight required vehicles', () => {
    expect(VEHICLES.map((v) => v.id)).toEqual(['stryde', 'vortex', 'phantom', 'titan', 'retrox', 'aether', 'pulse', 'nomad']);
    for (const spec of VEHICLES) {
      const cfg = defaultConfigFor(spec.id);
      expect(cfg.vehicleId).toBe(spec.id);
      expect(validateConfig(cfg, spec.id)).toEqual(cfg);
    }
  });

  it('sanitises invalid config values', () => {
    const cfg = validateConfig({ vehicleId: 'wrong', primary: 123, wheelSize: 99, handling: 'nope', tint: -5, underglow: 'red' }, 'vortex');
    expect(cfg.vehicleId).toBe('vortex');
    expect(typeof cfg.primary).toBe('string');
    expect(cfg.wheelSize).toBeLessThanOrEqual(1.2);
    expect(cfg.wheelSize).toBeGreaterThanOrEqual(0.85);
    expect(Object.keys(HANDLING_PRESETS)).toContain(cfg.handling);
    expect(cfg.tint).toBeGreaterThanOrEqual(0);
    expect(cfg.tint).toBeLessThanOrEqual(1);
    expect(cfg.underglow === 'off' || /^#[0-9a-f]{6}$/i.test(cfg.underglow)).toBe(true);
  });
});

describe('save validation', () => {
  it('fills defaults for bad settings', () => {
    for (const bad of [null, 42, 'x', [], { graphics: { quality: 'NOPE' }, audio: { master: 99 }, camera: { fov: -5 } }]) {
      const s = validateSettings(bad);
      expect(['auto', 'low', 'medium', 'high', 'ultra']).toContain(s.graphics.quality);
      expect(s.audio.master).toBeGreaterThanOrEqual(0);
      expect(s.audio.master).toBeLessThanOrEqual(1);
      expect(s.camera.fov).toBeGreaterThanOrEqual(35);
      expect(s.camera.fov).toBeLessThanOrEqual(100);
    }
  });

  it('validates player state and keeps it inside world bounds', () => {
    const p = validatePlayer({ pos: { x: 1e9, y: 1e9, z: -1e9, yaw: 0 }, coins: -50, vehicle: 'ghost-car', distance: 'abc' });
    expect(p.pos.x).toBeLessThanOrEqual(1500);
    expect(p.pos.z).toBeGreaterThanOrEqual(-1500);
    expect(p.coins).toBeGreaterThanOrEqual(0);
    expect(VEHICLES.map((v) => v.id)).toContain(p.vehicle);
    expect(p.distance).toBe(0);
    expect(validatePlayer(undefined).vehicle).toBe('stryde');
  });

  it('validates imported saves wrapped or bare', () => {
    expect(validateImportedSave('nope')).toBeNull();
    const wrapped = wrapExport('save', { settings: { graphics: { quality: 'high' } }, player: { coins: 25, vehicle: 'nomad' } });
    const st = validateImportedSave(wrapped);
    expect(st).not.toBeNull();
    expect(st!.version).toBe(SAVE_VERSION);
    expect(st!.settings.graphics.quality).toBe('high');
    expect(st!.player.coins).toBe(25);
    expect(st!.player.vehicle).toBe('nomad');
    expect(validateImportedSave({ settings: { graphics: { quality: 'low' } }, player: {} })).not.toBeNull();
  });
});

describe('world settings and reality mixer', () => {
  it('clamps world settings', () => {
    const w = validateWorldSettings({ timeOfDay: 99, cycleSpeed: -4, trafficDensity: 5, weather: 'lava', fogDensity: 100, gravity: 999 });
    expect(w.timeOfDay).toBe(24);
    expect(w.cycleSpeed).toBe(0);
    expect(w.trafficDensity).toBeLessThanOrEqual(1);
    expect(['clear', 'cloudy', 'rain', 'fog', 'dust']).toContain(w.weather);
    expect(w.fogDensity).toBeLessThanOrEqual(1);
    expect(w.gravity).toBeLessThanOrEqual(24);
    expect(validateWorldSettings(null)).toEqual(DEFAULT_WORLD_SETTINGS);
  });

  it('keeps every reality mix valid', () => {
    for (const preset of defaultMixPresets()) expect(validateMix(preset.mix)).toEqual(preset.mix);
    const m = validateMix({ architecture: 'bogus', lighting: 'cyber', sky: 2, gravity: 'void' });
    expect(m).toEqual({ architecture: 'origin', lighting: 'cyber', sky: 'origin', gravity: 'void' });
    expect(validateMix(undefined).architecture).toBe('origin');
  });
});

describe('custom world validation', () => {
  it('handles garbage without crashing', () => {
    expect(validateCustomWorld(null)).toEqual({ version: 1, roads: [], objects: [] });
    expect(validateCustomWorld({ roads: 'x', objects: 5 }).roads).toEqual([]);
  });

  it('keeps valid pieces and drops malformed ones', () => {
    const data = validateCustomWorld({
      roads: [
        { id: 'r1', tool: 'straight', points: [{ x: 0, y: 0, z: 0 }, { x: 50, y: 0, z: 0 }], width: 12, lanes: 2, style: 'neon' },
        { id: 'bad', points: [{ x: 0, y: 0, z: 0 }] },
        { id: 'bad2', points: [{ x: 'a', y: 0, z: 0 }, { x: 1, y: 0, z: 1 }] },
      ],
      objects: [
        { id: 'o1', type: 'neon_arch', x: 10, y: 0, z: 10 },
        { id: 'o2', type: 'neon_arch', x: 99999, y: 0, z: 0 },
      ],
    });
    expect(data.roads.length).toBe(1);
    expect(data.roads[0].style).toBe('neon');
    expect(data.roads[0].width).toBe(12);
    expect(data.roads[0].lanes).toBe(2);
    expect(data.objects.length).toBe(2);
    expect(data.objects.every((o) => o.x <= 1400 && o.x >= -1400)).toBe(true);
  });
});

describe('GlitchCoins economy', () => {
  it('earns, buys and refuses purchases without enough coins', () => {
    const c = new CurrencyService();
    c.load(0, 0, []);
    expect(c.buy(SHOP_ITEMS[0].id)).toBe(false);
    c.add(10000);
    expect(c.coins).toBe(10000);
    const item = SHOP_ITEMS[0];
    expect(c.buy(item.id)).toBe(true);
    expect(c.owned(item.id)).toBe(true);
    expect(c.coins).toBe(10000 - item.cost);
    // Buying again is free (already owned).
    expect(c.buy(item.id)).toBe(true);
    expect(c.coins).toBe(10000 - item.cost);
    c.add(-500);
    expect(c.coins).toBe(10000 - item.cost);
    expect(c.totalEarned).toBe(10000);
  });

  it('only sells cosmetics and has no real-money or random purchase API', () => {
    expect(SHOP_ITEMS.length).toBeGreaterThan(0);
    for (const item of SHOP_ITEMS) {
      expect(item.cost).toBeGreaterThanOrEqual(0);
      expect(['paint', 'finish', 'wheel', 'underglow', 'decor']).toContain(item.type);
    }
    const svc = new CurrencyService();
    const proto = Object.getOwnPropertyNames(Object.getPrototypeOf(svc));
    expect(proto.filter((k) => /pay|purchase|real|money|loot|gamble|bet/i.test(k))).toEqual([]);
  });
});
