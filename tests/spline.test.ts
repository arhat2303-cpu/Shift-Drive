import { describe, expect, it } from 'vitest';
import { buildRibbon, buildSamples, closestSample, sampleSpline } from '../src/utilities/spline';

describe('spline road sampling', () => {
  const line = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 100 }];

  it('samples a straight line with even spacing', () => {
    const samples = buildSamples(line, 5, false);
    expect(samples.length).toBeGreaterThanOrEqual(21);
    const first = samples[0];
    const last = samples[samples.length - 1];
    expect(first.z).toBeCloseTo(0, 1);
    expect(last.z).toBeCloseTo(100, 1);
    for (let i = 1; i < samples.length; i++) {
      const d = Math.hypot(samples[i].x - samples[i - 1].x, samples[i].z - samples[i - 1].z);
      expect(d).toBeLessThan(5.2);
      expect(d).toBeGreaterThan(0.5);
    }
    // Distance along the road must increase monotonically.
    for (let i = 1; i < samples.length; i++) expect(samples[i].dist).toBeGreaterThan(samples[i - 1].dist);
  });

  it('closes a loop when asked', () => {
    const square = [{ x: 0, y: 0, z: 0 }, { x: 60, y: 0, z: 0 }, { x: 60, y: 0, z: 60 }, { x: 0, y: 0, z: 60 }];
    const samples = buildSamples(square, 6, true);
    const a = samples[0];
    const b = samples[samples.length - 1];
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(8);
  });

  it('curve interpolation stays smooth (no NaN)', () => {
    const pts = sampleSpline([{ x: 0, y: 0, z: 0 }, { x: 20, y: 0, z: 30 }, { x: -10, y: 2, z: 60 }], false, 16);
    expect(pts.length).toBeGreaterThan(30);
    for (const p of pts) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(Number.isFinite(p.z)).toBe(true);
    }
  });

  it('builds a ribbon with upward-facing triangles and correct width', () => {
    const samples = buildSamples(line, 10, false);
    const ribbon = buildRibbon(samples, 12, 0.05);
    expect(ribbon.positions.length % 3).toBe(0);
    expect(ribbon.indices.length % 3).toBe(0);
    expect(ribbon.uvs.length / 2).toBe(ribbon.positions.length / 3);
    // Check width of the first pair of vertices.
    const w = Math.hypot(ribbon.positions[0] - ribbon.positions[3], ribbon.positions[2] - ribbon.positions[5]);
    expect(w).toBeCloseTo(12, 1);
    // Every triangle's normal must point up (+Y).
    for (let i = 0; i < ribbon.indices.length; i += 3) {
      const ia = ribbon.indices[i] * 3;
      const ib = ribbon.indices[i + 1] * 3;
      const ic = ribbon.indices[i + 2] * 3;
      const ux = ribbon.positions[ib] - ribbon.positions[ia];
      const uz = ribbon.positions[ib + 2] - ribbon.positions[ia + 2];
      const vx = ribbon.positions[ic] - ribbon.positions[ia];
      const vz = ribbon.positions[ic + 2] - ribbon.positions[ia + 2];
      const ny = uz * vx - ux * vz;
      expect(ny).toBeGreaterThan(0);
    }
  });

  it('finds the closest sample and side', () => {
    const samples = buildSamples(line, 5, false);
    const hit = closestSample(samples, 3, 50);
    expect(hit.index).toBeGreaterThan(0);
    expect(hit.dist).toBeLessThan(6);
    expect(hit.side).toBeGreaterThan(0);
  });
});
