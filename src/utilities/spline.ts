// Spline sampling and road ribbon geometry generation (pure, testable).

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RoadSample {
  x: number;
  y: number;
  z: number;
  /** Unit tangent (direction of travel). */
  tx: number;
  ty: number;
  tz: number;
  /** Unit left normal on the XZ plane. */
  nx: number;
  nz: number;
  /** Distance along the road in meters. */
  dist: number;
}

/** Catmull-Rom interpolation between p1 and p2. */
function catmull(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number, out: Vec3): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  out.x = 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
  out.y = 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
  out.z = 0.5 * (2 * p1.z + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
  return out;
}

/** Dense polyline through the control points. 2-point inputs stay straight. */
export function sampleSpline(points: Vec3[], closed: boolean, perSegment = 12): Vec3[] {
  if (points.length < 2) return points.slice();
  if (points.length === 2 && !closed) {
    const a = points[0];
    const b = points[1];
    const out: Vec3[] = [];
    for (let i = 0; i <= perSegment; i++) {
      const t = i / perSegment;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    }
    return out;
  }
  const n = points.length;
  const segs = closed ? n : n - 1;
  const out: Vec3[] = [];
  const tmp: Vec3 = { x: 0, y: 0, z: 0 };
  for (let s = 0; s < segs; s++) {
    const p0 = closed ? points[(s - 1 + n) % n] : points[Math.max(0, s - 1)];
    const p1 = points[s % n];
    const p2 = points[(s + 1) % n];
    const p3 = closed ? points[(s + 2) % n] : points[Math.min(n - 1, s + 2)];
    for (let i = 0; i < perSegment; i++) {
      const t = i / perSegment;
      // Straight segments should stay straight: fall back to linear for axis-aligned pairs.
      const straight = Math.abs(p1.x - p2.x) < 1e-6 || Math.abs(p1.z - p2.z) < 1e-6;
      if (straight) {
        out.push({ x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t, z: p1.z + (p2.z - p1.z) * t });
      } else {
        catmull(p0, p1, p2, p3, t, tmp);
        out.push({ x: tmp.x, y: tmp.y, z: tmp.z });
      }
    }
  }
  out.push(closed ? { ...points[0] } : { ...points[n - 1] });
  return out;
}

/** Resample a polyline into evenly spaced samples with tangents and normals. */
export function buildSamples(poly: Vec3[], spacing: number, closed = false): RoadSample[] {
  if (poly.length < 2) return [];
  const dense: Vec3[] = [];
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const steps = Math.max(1, Math.ceil(len / (spacing * 0.5)));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  dense.push({ ...poly[poly.length - 1] });
  if (closed) dense.push({ ...poly[0] });

  // Resample by distance.
  const out: Vec3[] = [dense[0]];
  let acc = 0;
  let target = spacing;
  for (let i = 1; i < dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (seg < 1e-6) continue;
    while (acc + seg >= target) {
      const t = (target - acc) / seg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
      target += spacing;
    }
    acc += seg;
  }
  const last = dense[dense.length - 1];
  const prevOut = out[out.length - 1];
  if (Math.hypot(last.x - prevOut.x, last.y - prevOut.y, last.z - prevOut.z) > spacing * 0.25) out.push({ ...last });

  const samples: RoadSample[] = [];
  let dist = 0;
  for (let i = 0; i < out.length; i++) {
    const p = out[i];
    const pb = out[Math.max(0, i - 1)];
    const pf = out[Math.min(out.length - 1, i + 1)];
    let tx = pf.x - pb.x;
    let ty = pf.y - pb.y;
    let tz = pf.z - pb.z;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    if (i > 0) dist += Math.hypot(p.x - out[i - 1].x, p.y - out[i - 1].y, p.z - out[i - 1].z);
    // Left normal on XZ: rotate tangent -90 degrees around Y.
    const hl = Math.hypot(tx, tz) || 1;
    samples.push({ x: p.x, y: p.y, z: p.z, tx, ty, tz, nx: tz / hl, nz: -tx / hl, dist });
  }
  return samples;
}

export interface RibbonMeshData {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  /** Legacy triangle indices as a plain array (used for the physics mesh). */
  triIndices: number[];
}

/**
 * Build a flat road ribbon from samples.
 * @param width total road width in meters
 * @param yOffset vertical lift to avoid z-fighting with the ground
 * @param thickness optional raised curb/side wall depth (0 = flat ribbon)
 */
export function buildRibbon(samples: RoadSample[], width: number, yOffset: number, thickness = 0): RibbonMeshData {
  const n = samples.length;
  const half = width / 2;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const lx = s.x + s.nx * half;
    const lz = s.z + s.nz * half;
    const rx = s.x - s.nx * half;
    const rz = s.z - s.nz * half;
    const y = s.y + yOffset;
    pos.push(lx, y, lz, rx, y, rz);
    uv.push(0, s.dist / width, 1, s.dist / width);
    if (thickness > 0) {
      // Side walls for bridges: left wall then right wall.
      pos.push(lx, y - thickness, lz, rx, y - thickness, rz);
      uv.push(0, s.dist / width, 1, s.dist / width);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    const b = (i + 1) * 2;
    // Upward facing winding (counter-clockwise from above).
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  if (thickness > 0) {
    for (let i = 0; i < n - 1; i++) {
      const top = i * 4;
      const nxt = (i + 1) * 4;
      // left wall
      idx.push(top, top + 2, nxt, nxt, top + 2, nxt + 2);
      // right wall
      idx.push(top + 1, nxt + 1, top + 3, top + 3, nxt + 1, nxt + 3);
    }
  }
  return {
    positions: new Float32Array(pos),
    uvs: new Float32Array(uv),
    indices: new Uint32Array(idx),
    triIndices: idx,
  };
}

/** Closest point on a sampled road to (x, z). Returns distance, index and signed side. */
export function closestSample(samples: RoadSample[], x: number, z: number): { index: number; dist: number; side: number } {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const s = samples[best];
  const side = (x - s.x) * s.nx + (z - s.z) * s.nz;
  return { index: best, dist: Math.sqrt(bestD), side };
}
