import { describe, expect, it } from 'vitest';
import { getFrame, quantizeFrames, realityAt, sampleRecording, validateRecording, type RawFrame, type Recording } from '../src/replay/recorder';
import { defaultConfigFor } from '../src/vehicles/vehicleData';
import { validateImportedRecordings, wrapExport } from '../src/storage/save';

function makeRecording(frames: RawFrame[]): Recording {
  return {
    id: 'replay_test_1',
    name: 'Test drive',
    createdAt: 1700000000000,
    duration: frames.length > 0 ? frames[frames.length - 1].t : 0,
    rate: 10,
    vehicleId: 'stryde',
    config: defaultConfigFor('stryde'),
    frames: quantizeFrames(frames),
    reality: [{ t: 0, reality: 'origin' }, { t: 1.5, reality: 'cyber' }],
    kind: 'replay',
  };
}

describe('recording codec', () => {
  const raw: RawFrame[] = [
    { t: 0, x: 0, y: 0.5, z: 0, yaw: 0, speed: 0 },
    { t: 0.5, x: 10, y: 0.5, z: 5, yaw: 0.5, speed: 12 },
    { t: 1, x: 20, y: 0.6, z: 10, yaw: 1.0, speed: 20 },
  ];
  const rec = makeRecording(raw);

  it('quantises frames to integers compactly', () => {
    expect(rec.frames.length).toBe(18);
    for (const v of rec.frames) expect(Number.isInteger(v)).toBe(true);
  });

  it('round-trips frames within quantisation error', () => {
    const f = getFrame(rec, 1);
    expect(f.t).toBeCloseTo(0.5, 2);
    expect(f.x).toBeCloseTo(10, 2);
    expect(f.z).toBeCloseTo(5, 2);
    expect(f.yaw).toBeCloseTo(0.5, 3);
    expect(f.speed).toBeCloseTo(12, 2);
  });

  it('interpolates between samples', () => {
    const mid = sampleRecording(rec, 0.25);
    expect(mid).not.toBeNull();
    expect(mid!.x).toBeCloseTo(5, 1);
    expect(mid!.z).toBeCloseTo(2.5, 1);
    expect(mid!.speed).toBeCloseTo(6, 1);
    expect(mid!.yaw).toBeCloseTo(0.25, 2);
  });

  it('clamps outside the recording range', () => {
    const before = sampleRecording(rec, -1);
    const after = sampleRecording(rec, 99);
    expect(before!.x).toBeCloseTo(0, 2);
    expect(after!.x).toBeCloseTo(20, 2);
  });

  it('returns the reality key active at a time', () => {
    expect(realityAt(rec, 0.5)).toBe('origin');
    expect(realityAt(rec, 1.5)).toBe('cyber');
    expect(realityAt(rec, 10)).toBe('cyber');
  });

  it('rejects malformed recordings', () => {
    expect(validateRecording(null)).toBeNull();
    expect(validateRecording({})).toBeNull();
    expect(validateRecording({ ...rec, frames: [1, 2, 3] })).toBeNull();
    const badCar = validateRecording({ ...rec, vehicleId: 'not-a-car' });
    expect(badCar).not.toBeNull();
    expect(badCar!.vehicleId).toBe('stryde');
    expect(validateRecording({ ...rec, frames: [1, 2, 3, 4, 5, 6, 7] })).toBeNull();
    const ok = validateRecording(JSON.parse(JSON.stringify(rec)));
    expect(ok).not.toBeNull();
    expect(ok!.kind).toBe('replay');
    expect(validateRecording({ ...rec, kind: 'bogus' })!.kind).toBe('ghost');
  });

  it('validates exported recording bundles', () => {
    const exported = wrapExport('recordings', { recordings: [rec, { broken: true }] });
    const list = validateImportedRecordings(exported);
    expect(list.length).toBe(1);
    expect(list[0].name).toBe('Test drive');
    expect(validateImportedRecordings({ app: 'other-app', kind: 'recordings', data: { recordings: [rec] } }).length).toBe(0);
    expect(validateImportedRecordings('garbage').length).toBe(0);
  });
});
