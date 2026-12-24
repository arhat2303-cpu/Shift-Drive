// Procedural low-poly vehicle model builder. Used by the player vehicle, the garage preview and replays.
import * as THREE from 'three';
import {
  type VehicleConfig,
  type VehicleSpec,
  type Finish,
  type WheelDesign,
} from './vehicleData';

export type RealityVisual = 'origin' | 'cyber' | 'void';

export interface VehicleVisual {
  root: THREE.Group;
  body: THREE.Group;
  wheels: THREE.Group[];
  steerPivots: THREE.Group[];
  spinGroups: THREE.Group[];
  steeringWheel: THREE.Group | null;
  wheelRadius: number;
  cockpitEye: THREE.Vector3;
  underglowMesh: THREE.Mesh | null;
  setSteer(angle: number): void;
  setReality(showNeon: boolean): void;
  dispose(): void;
}

function mat<T extends THREE.Material>(m: T): T {
  return m;
}

function applyFinish(m: THREE.MeshPhysicalMaterial, finish: Finish, accent: string): void {
  m.metalness = 0.45;
  m.roughness = 0.28;
  m.clearcoat = 1;
  m.clearcoatRoughness = 0.08;
  m.iridescence = 0;
  m.iridescenceIOR = 1.6;
  if (finish === 'metallic') {
    m.metalness = 0.9;
    m.roughness = 0.26;
    m.clearcoat = 0.8;
  } else if (finish === 'matte') {
    m.metalness = 0.08;
    m.roughness = 0.88;
    m.clearcoat = 0;
  } else if (finish === 'pearl') {
    m.metalness = 0.55;
    m.roughness = 0.2;
    m.clearcoat = 1;
    m.clearcoatRoughness = 0.04;
    m.iridescence = 1;
    m.sheen = 1;
    m.sheenColor = new THREE.Color(accent);
    m.sheenRoughness = 0.4;
  }
  m.needsUpdate = true;
}

/** Extrude a side-view [x=length, y=height] profile across the vehicle width. */
function extrudeProfile(points: [number, number][], width: number, bevel = 0.035): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const depth = Math.max(0.05, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    steps: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2); // shape X -> +Z (front), extrusion -> X (width)
  geo.computeVertexNormals();
  return geo;
}

function profileTop(points: [number, number][], fromX: number, toX: number): number {
  let y = -Infinity;
  for (const [x, py] of points) if (x >= fromX && x <= toX) y = Math.max(y, py);
  return Number.isFinite(y) ? y : points[0][1];
}

function makeWheel(radius: number, width: number, design: WheelDesign, rimColor: string, carAccent: string): { group: THREE.Group; mats: THREE.Material[] } {
  const group = new THREE.Group();
  const mats: THREE.Material[] = [];
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.92, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: rimColor, roughness: 0.3, metalness: 0.85 });
  mats.push(tireMat, rimMat);

  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 16), tireMat);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  group.add(tire);

  const rimR = radius * 0.62;
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(rimR, rimR, width + 0.02, 14),
    design === 'offroad' ? tireMat : rimMat,
  );
  rim.rotation.z = Math.PI / 2;
  group.add(rim);

  if (design === 'offroad') {
    // Knobby tread blocks around the tire.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const knob = new THREE.Mesh(new THREE.BoxGeometry(width * 1.08, radius * 0.16, radius * 0.24), tireMat);
      knob.position.set(0, Math.cos(a) * radius, Math.sin(a) * radius);
      knob.rotation.x = -a;
      group.add(knob);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.3, radius * 0.3, width + 0.05, 8), rimMat);
    hub.rotation.z = Math.PI / 2;
    group.add(hub);
  } else if (design === 'aero') {
    const discMat = new THREE.MeshStandardMaterial({
      color: rimColor, roughness: 0.25, metalness: 0.9, emissive: new THREE.Color(carAccent), emissiveIntensity: 0.15,
    });
    mats.push(discMat);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 1.04, rimR * 1.04, width + 0.03, 16), discMat);
    disc.rotation.z = Math.PI / 2;
    group.add(disc);
    const slitMat = new THREE.MeshStandardMaterial({ color: 0x05070b, roughness: 0.5, metalness: 0.4 });
    mats.push(slitMat);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const slit = new THREE.Mesh(new THREE.BoxGeometry(width + 0.05, rimR * 0.22, rimR * 0.2), slitMat);
      slit.position.set(0, Math.cos(a) * rimR * 0.6, Math.sin(a) * rimR * 0.6);
      slit.rotation.x = -a;
      group.add(slit);
    }
  } else {
    const spokes = design === 'mesh' ? 8 : design === 'blade' ? 3 : 5;
    const spokeW = design === 'blade' ? rimR * 0.42 : rimR * 0.2;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(width + 0.05, rimR * 0.95, spokeW), rimMat);
      const off = rimR * 0.48;
      spoke.position.set(0, Math.cos(a) * off, Math.sin(a) * off);
      spoke.rotation.x = -a + (design === 'blade' ? 0.35 : 0);
      group.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.07, 10), rimMat);
    hub.rotation.z = Math.PI / 2;
    group.add(hub);
  }
  return { group, mats };
}

/** Build a full vehicle model from a spec and a configuration. */
export function buildVehicleVisual(spec: VehicleSpec, cfg: VehicleConfig): VehicleVisual {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const owned: (THREE.BufferGeometry | THREE.Material)[] = [];

  const L = spec.length;
  const W = spec.width;
  const wheelR = spec.wheelR * cfg.wheelSize;
  const wheelW = 0.26 * Math.max(0.9, cfg.wheelSize);
  const clearance = spec.clearance + (cfg.suspension === 'lift' ? 0.12 : cfg.suspension === 'low' || cfg.suspension === 'race' ? -0.04 : 0);
  const beltY = profileTop(spec.bodyProfile, -L, L) - 0.06;

  const paint = mat(new THREE.MeshPhysicalMaterial({ color: new THREE.Color(cfg.primary) })) as THREE.MeshPhysicalMaterial;
  applyFinish(paint, cfg.finish, cfg.accent);
  const secondary = mat(new THREE.MeshStandardMaterial({ color: new THREE.Color(cfg.secondary), roughness: 0.55, metalness: 0.35 }));
  const accent = mat(new THREE.MeshStandardMaterial({
    color: new THREE.Color(cfg.accent), roughness: 0.3, metalness: 0.7,
    emissive: new THREE.Color(cfg.accent), emissiveIntensity: 0.25,
  }));
  const glassTint = new THREE.Color(0x0a1622).lerp(new THREE.Color(0x6fb6ff), 0.55 - cfg.tint * 0.5);
  const glass = mat(new THREE.MeshPhysicalMaterial({
    color: glassTint, roughness: 0.06, metalness: 0.1, transparent: true,
    opacity: 0.42 + cfg.tint * 0.48, depthWrite: false, side: THREE.DoubleSide, clearcoat: 1,
  }));
  const darkMat = mat(new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.8, metalness: 0.15 }));
  const headMat = mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.headlight) }));
  const tailMat = mat(new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2d4a') }));

  // --- Body shell ---
  const bodyGeo = extrudeProfile(spec.bodyProfile, W, 0.04);
  owned.push(bodyGeo);
  // Lift the profile by clearance so the underbody sits above the ground.
  bodyGeo.translate(0, clearance, 0);
  const bodyMesh = new THREE.Mesh(bodyGeo, paint);
  bodyMesh.castShadow = true;
  body.add(bodyMesh);

  // --- Glasshouse ---
  const glassW = W * 0.86;
  const glassGeo = extrudeProfile(spec.glassProfile, glassW, 0.04);
  owned.push(glassGeo);
  glassGeo.translate(0, clearance, 0);
  const glassMesh = new THREE.Mesh(glassGeo, glass);
  body.add(glassMesh);

  // Roof panel between the two highest glass points.
  const sorted = [...spec.glassProfile].sort((a, b) => b[1] - a[1]);
  const topA = sorted[0];
  const topB = sorted[1];
  if (topA && topB) {
    const zMin = Math.min(topA[0], topB[0]);
    const zMax = Math.max(topA[0], topB[0]);
    const roofY = topA[1] + clearance + 0.015;
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(glassW * 0.95, 0.06, Math.max(0.35, zMax - zMin + 0.12)),
      paint,
    );
    roof.position.set(0, roofY, (zMin + zMax) / 2);
    roof.castShadow = true;
    body.add(roof);
    // A-pillar / roof rails for a stronger silhouette
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, Math.max(0.35, zMax - zMin + 0.1)), secondary);
      rail.position.set(sx * glassW * 0.43, roofY + 0.045, (zMin + zMax) / 2);
      body.add(rail);
    }
  }

  // --- Cabin floor, seats, dashboard, steering wheel ---
  const floor = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.06, L * 0.55), darkMat);
  floor.position.set(0, clearance + 0.42, -0.25);
  body.add(floor);
  const seatZ = Math.min(-0.25, (spec.glassProfile[2]?.[0] ?? -0.6) + 0.1);
  for (const sx of [-0.4, 0.4]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.5), darkMat);
    seat.position.set(sx, clearance + 0.62, seatZ);
    body.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.14), darkMat);
    back.position.set(sx, clearance + 0.9, seatZ - 0.26);
    back.rotation.x = -0.14;
    body.add(back);
  }
  const cowlX = spec.glassProfile[0][0];
  const dash = new THREE.Mesh(new THREE.BoxGeometry(W * 0.76, 0.18, 0.3), darkMat);
  dash.position.set(0, clearance + beltY + 0.02, cowlX - 0.25);
  body.add(dash);

  // Steering wheel (left-hand drive: +X side when facing +Z)
  const steerTilt = new THREE.Group();
  steerTilt.position.set(0.4, clearance + beltY + 0.02, cowlX - 0.56);
  steerTilt.rotation.x = 0.32;
  const steerSpin = new THREE.Group();
  steerTilt.add(steerSpin);
  const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.028, 8, 18), darkMat);
  steerSpin.add(rimTorus);
  const hubBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.03), accent);
  steerSpin.add(hubBar);
  body.add(steerTilt);

  // --- Front bumper, rear bumper, grille ---
  const noseY = profileTop(spec.bodyProfile, L * 0.7, L) + clearance;
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.16, 0.22), secondary);
  bumper.position.set(0, clearance + 0.36 + (noseY - clearance) * 0.25, L / 2 + 0.02);
  body.add(bumper);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.16, 0.2), secondary);
  rearBumper.position.set(0, clearance + 0.38, -L / 2 - 0.01);
  body.add(rearBumper);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.5, 0.12, 0.05), darkMat);
  grille.position.set(0, clearance + 0.5 + (noseY - clearance) * 0.3, L / 2 + 0.06);
  body.add(grille);

  // --- Lights ---
  for (const sx of [-1, 1]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(W * 0.2, 0.08, 0.06), headMat);
    head.position.set(sx * W * 0.32, noseY - 0.1, L / 2 + 0.06);
    body.add(head);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(W * 0.22, 0.07, 0.05), tailMat);
    tail.position.set(sx * W * 0.3, clearance + profileTop(spec.bodyProfile, -L, -L * 0.6) - 0.12, -L / 2 - 0.05);
    body.add(tail);
  }

  // --- Exhaust ---
  const exhaustMat = mat(cfg.exhaust === 'neon'
    ? new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.accent) })
    : new THREE.MeshStandardMaterial({ color: 0x8a93a3, roughness: 0.35, metalness: 0.9 }));
  const exhaustCount = cfg.exhaust === 'dual' ? 2 : 1;
  for (let i = 0; i < exhaustCount; i++) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.2, 8), exhaustMat);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(exhaustCount === 2 ? (i === 0 ? -0.36 : 0.36) : -0.42, clearance + 0.3, -L / 2 - 0.06);
    body.add(ex);
  }

  // --- Body kits ---
  if (cfg.bodyKit === 'wide') {
    const fenderZ = [spec.wheelbase / 2, -spec.wheelbase / 2];
    for (const sx of [-1, 1]) {
      for (const fz of fenderZ) {
        const flare = new THREE.Mesh(new THREE.BoxGeometry(0.17, wheelR * 1.0, wheelR * 2.5), secondary);
        flare.position.set(sx * (W / 2 + 0.03), wheelR * 1.02, fz);
        body.add(flare);
      }
    }
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(W + 0.12, 0.1, spec.wheelbase * 0.72), secondary);
    skirt.position.set(0, clearance + 0.08, 0);
    body.add(skirt);
  } else if (cfg.bodyKit === 'aero') {
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, 0.045, 0.42), secondary);
    splitter.position.set(0, clearance + 0.1, L / 2 + 0.12);
    body.add(splitter);
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.1, 0.3), secondary);
    diffuser.position.set(0, clearance + 0.14, -L / 2 - 0.04);
    body.add(diffuser);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(W + 0.1, 0.07, spec.wheelbase * 0.7), secondary);
    skirt.position.set(0, clearance + 0.06, 0);
    body.add(skirt);
    for (const sx of [-1, 1]) {
      const canard = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.32), accent);
      canard.position.set(sx * (W / 2 + 0.02), clearance + 0.3, L / 2 - 0.25);
      canard.rotation.z = sx * 0.25;
      body.add(canard);
    }
  }

  // --- Spoilers ---
  const tailTop = profileTop(spec.bodyProfile, -L, -L * 0.6) + clearance;
  if (cfg.spoiler === 'lip') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.06, 0.24), secondary);
    lip.position.set(0, tailTop + 0.1, -L / 2 + 0.08);
    lip.rotation.x = -0.16;
    body.add(lip);
  } else if (cfg.spoiler === 'wing' || cfg.spoiler === 'bigwing') {
    const big = cfg.spoiler === 'bigwing';
    const postH = big ? 0.46 : 0.3;
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, postH, 0.16), secondary);
      post.position.set(sx * W * 0.32, tailTop + postH / 2 - 0.02, -L / 2 + 0.18);
      body.add(post);
    }
    const wing = new THREE.Mesh(new THREE.BoxGeometry(big ? W * 0.98 : W * 0.88, 0.055, big ? 0.42 : 0.32), secondary);
    wing.position.set(0, tailTop + postH, -L / 2 + 0.2);
    wing.rotation.x = 0.12;
    wing.castShadow = true;
    body.add(wing);
    if (big) {
      for (const sx of [-1, 1]) {
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 0.46), accent);
        plate.position.set(sx * W * 0.5, tailTop + postH, -L / 2 + 0.2);
        body.add(plate);
      }
    }
  }

  // --- Decals ---
  if (cfg.decal === 'stripes' || cfg.decal === 'racing') {
    const hoodMax = profileTop(spec.bodyProfile, cowlX, L);
    const stripeLen = Math.max(0.6, L / 2 - cowlX - 0.1);
    const stripeZ = (L / 2 + cowlX) / 2;
    for (const sx of [-0.22, 0.22]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, stripeLen), secondary);
      stripe.position.set(sx, hoodMax + clearance + 0.035, stripeZ);
      body.add(stripe);
    }
    if (topA && topB) {
      const roofY = topA[1] + clearance + 0.05;
      const zMin = Math.min(topA[0], topB[0]);
      const zMax = Math.max(topA[0], topB[0]);
      for (const sx of [-0.22, 0.22]) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, Math.max(0.3, zMax - zMin)), secondary);
        stripe.position.set(sx, roofY, (zMin + zMax) / 2);
        body.add(stripe);
      }
    }
  }
  if (cfg.decal === 'racing') {
    for (const sx of [-1, 1]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, L * 0.62), secondary);
      band.position.set(sx * (W / 2 + 0.012), clearance + beltY - 0.18, 0);
      body.add(band);
    }
  } else if (cfg.decal === 'visor') {
    const g0 = spec.glassProfile[0];
    const g1 = spec.glassProfile[1];
    const len = Math.hypot(g1[0] - g0[0], g1[1] - g0[1]);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(glassW * 0.86, 0.035, len * 0.3), secondary);
    visor.position.set(0, clearance + (g0[1] + g1[1]) / 2 + 0.02, (g0[0] + g1[0]) / 2);
    visor.rotation.x = -Math.atan2(g1[1] - g0[1], g1[0] - g0[0]);
    body.add(visor);
  }

  // --- Extra silhouette details per class ---
  if (spec.id === 'retrox') {
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.7), secondary);
    scoop.position.set(0, profileTop(spec.bodyProfile, 0.8, L * 0.7) + clearance + 0.08, L * 0.33);
    body.add(scoop);
  }
  if (spec.id === 'nomad' || spec.id === 'titan') {
    // Roof rack + cargo boxes for the expedition vehicles.
    const rackY = clearance + Math.max(...spec.glassProfile.map((p) => p[1])) + 0.12;
    const rackLen = L * 0.45;
    const rackZ = -0.55;
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, rackLen), secondary);
      rail.position.set(sx * W * 0.34, rackY + 0.05, rackZ);
      body.add(rail);
    }
    for (let i = -1; i <= 1; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.05, 0.05), secondary);
      bar.position.set(0, rackY + 0.05, rackZ + i * rackLen * 0.45);
      body.add(bar);
    }
    if (spec.id === 'nomad') {
      const cargo = new THREE.Mesh(new THREE.BoxGeometry(W * 0.5, 0.26, rackLen * 0.5), accent);
      cargo.position.set(0, rackY + 0.22, rackZ);
      body.add(cargo);
    }
    // Spare wheel on the tailgate.
    const spare = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.85, wheelR * 0.85, 0.22, 14), darkMat);
    spare.rotation.x = Math.PI / 2;
    spare.position.set(0.0, clearance + beltY * 0.55, -L / 2 - 0.16);
    body.add(spare);
  }
  if (spec.id === 'aether') {
    // Floating fin accents that sell the concept-car look.
    for (const sx of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 1.0), accent);
      fin.position.set(sx * W * 0.42, clearance + 0.86, -L / 2 + 0.5);
      fin.rotation.x = 0.32;
      body.add(fin);
    }
  }

  // --- Reality glow strips ---
  const neonMat = mat(new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.accent) }));
  const neonStrips = new THREE.Group();
  for (const sx of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.05, L * 0.7), neonMat);
    strip.position.set(sx * (W / 2 + 0.015), clearance + 0.36, 0);
    neonStrips.add(strip);
  }
  const frontBar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.04, 0.03), neonMat);
  frontBar.position.set(0, clearance + 0.32, L / 2 + 0.075);
  neonStrips.add(frontBar);
  neonStrips.visible = cfg.realityFx;
  body.add(neonStrips);

  // --- Underglow ---
  let underglowMesh: THREE.Mesh | null = null;
  if (cfg.underglow !== 'off' && cfg.underglow) {
    const glowMat = mat(new THREE.MeshBasicMaterial({
      color: new THREE.Color(cfg.underglow), transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    const glowGeo = new THREE.PlaneGeometry(W * 1.7, L * 1.2);
    owned.push(glowGeo);
    underglowMesh = new THREE.Mesh(glowGeo, glowMat);
    underglowMesh.rotation.x = -Math.PI / 2;
    underglowMesh.position.y = 0.06;
    root.add(underglowMesh);
  }

  // --- Wheels ---
  const wheelMats: THREE.Material[] = [];
  const wheels: THREE.Group[] = [];
  const steerPivots: THREE.Group[] = [];
  const spinGroups: THREE.Group[] = [];
  const wheelZ = [spec.wheelbase / 2, -spec.wheelbase / 2];
  const wheelX = [spec.track / 2, -spec.track / 2];
  for (let zi = 0; zi < 2; zi++) {
    for (let xi = 0; xi < 2; xi++) {
      const built = makeWheel(wheelR, wheelW, cfg.wheelDesign, cfg.accent, cfg.accent);
      wheelMats.push(...built.mats);
      const pivot = new THREE.Group();
      pivot.position.set(wheelX[xi], wheelR, wheelZ[zi]);
      const spin = new THREE.Group();
      spin.add(built.group);
      pivot.add(spin);
      root.add(pivot);
      wheels.push(pivot);
      spinGroups.push(spin);
      if (zi === 0) steerPivots.push(pivot);
    }
  }

  // Cockpit eye position (local space, ground origin).
  const eyeY = clearance + (beltY + (sorted[0]?.[1] ?? beltY + 0.4)) / 2 + 0.02;
  const cockpitEye = new THREE.Vector3(0.4, eyeY, cowlX - 0.72);

  return {
    root, body, wheels, steerPivots, spinGroups, steeringWheel: steerSpin, wheelRadius: wheelR,
    cockpitEye, underglowMesh,
    setSteer(angle: number) {
      for (const p of steerPivots) p.rotation.y = angle;
      if (steerSpin) steerSpin.rotation.z = -angle * 3.2;
    },
    setReality(showNeon: boolean) {
      neonStrips.visible = showNeon;
    },
    dispose() {
      root.removeFromParent();
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
        }
      });
      for (const m of [...wheelMats, paint, secondary, accent, glass, darkMat, headMat, tailMat, exhaustMat, neonMat]) {
        m.dispose?.();
      }
    },
  };
}
