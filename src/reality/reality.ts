// Reality system: Origin / Cyber / Void, the Reality Mixer and reality-only world geometry.
import * as THREE from 'three';
import { CITY_LINES, type RegionId } from '../world/worldConfig';
import type { RealityId } from '../world/worldSettings';
import { createRng } from '../utilities/math';

export type { RealityId };

export interface RealityMix {
  architecture: RealityId;
  lighting: RealityId;
  sky: RealityId;
  gravity: RealityId;
}

export const REALITY_INFO: Record<RealityId, { name: string; desc: string; color: string }> = {
  origin: { name: 'ORIGIN', desc: 'Conventional city, natural light, normal gravity.', color: '#f5f7fa' },
  cyber: { name: 'CYBER', desc: 'Neon architecture, glowing roads, holo pathways.', color: '#00e5ff' },
  void: { name: 'VOID', desc: 'Cosmic skies, floating geometry, reduced gravity.', color: '#8b5cf6' },
};

export const REALITY_ORDER: RealityId[] = ['origin', 'cyber', 'void'];

export function mixFor(reality: RealityId): RealityMix {
  return { architecture: reality, lighting: reality, sky: reality, gravity: reality };
}

export function validateMix(raw: unknown): RealityMix {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const one = (v: unknown): RealityId => (v === 'cyber' || v === 'void' ? v : 'origin');
  return { architecture: one(r.architecture), lighting: one(r.lighting), sky: one(r.sky), gravity: one(r.gravity) };
}

export function defaultMixPresets(): { id: string; name: string; mix: RealityMix }[] {
  return [
    { id: 'origin', name: 'Origin Reality', mix: mixFor('origin') },
    { id: 'cyber', name: 'Cyber Reality', mix: mixFor('cyber') },
    { id: 'void', name: 'Void Reality', mix: mixFor('void') },
    { id: 'holo-city', name: 'Origin City + Cyber Lighting', mix: { architecture: 'origin', lighting: 'cyber', sky: 'cyber', gravity: 'origin' } },
    { id: 'cyber-float', name: 'Cyber Roads + Void Gravity', mix: { architecture: 'cyber', lighting: 'cyber', sky: 'void', gravity: 'void' } },
    { id: 'void-sand', name: 'Void Sky + Origin Terrain', mix: { architecture: 'origin', lighting: 'origin', sky: 'void', gravity: 'void' } },
    { id: 'neon-desert', name: 'Neon Desert', mix: { architecture: 'origin', lighting: 'cyber', sky: 'cyber', gravity: 'origin' } },
  ];
}

export class RealityManager {
  current: RealityId = 'origin';
  mix: RealityMix = mixFor('origin');
  readonly group = new THREE.Group();
  private cyberGroup = new THREE.Group();
  private voidGroup = new THREE.Group();
  private floaters: { mesh: THREE.Object3D; baseY: number; speed: number; phase: number; spin: number }[] = [];
  private holoRings: THREE.Mesh[] = [];
  private time = 0;

  constructor() {
    this.group.name = 'reality-extras';
    this.group.add(this.cyberGroup, this.voidGroup);
    this.buildCyberExtras();
    this.buildVoidExtras();
    this.cyberGroup.visible = false;
    this.voidGroup.visible = false;
  }

  private buildCyberExtras(): void {
    const cyan = new THREE.MeshBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.85 });
    const purple = new THREE.MeshBasicMaterial({ color: '#ff4fd8', transparent: true, opacity: 0.8 });
    // Holo arches at city intersections.
    const archGeo = new THREE.TorusGeometry(11, 0.45, 6, 20, Math.PI);
    for (let i = 0; i < CITY_LINES.length; i++) {
      for (let j = 0; j < CITY_LINES.length; j++) {
        if ((i + j) % 2 === 1) continue;
        const x = CITY_LINES[i];
        const z = CITY_LINES[j];
        const arch = new THREE.Mesh(archGeo, (i + j) % 4 === 0 ? cyan : purple);
        arch.position.set(x, 0, z);
        arch.rotation.y = (i % 2) * Math.PI / 2;
        this.cyberGroup.add(arch);
        this.holoRings.push(arch);
      }
    }
    // Sky rings above the central hub.
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(120 + i * 34, 1.4, 6, 48), i % 2 ? purple : cyan);
      ring.position.set(0, 70 + i * 22, 0);
      ring.rotation.x = Math.PI / 2;
      ring.rotation.z = i * 0.4;
      this.cyberGroup.add(ring);
      this.floaters.push({ mesh: ring, baseY: ring.position.y, speed: 0.25 + i * 0.1, phase: i, spin: 0.06 - i * 0.02 });
    }
    // Floating holo cubes in the city.
    const cubeGeo = new THREE.BoxGeometry(6, 6, 6);
    const cubeMat = new THREE.MeshBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.35, wireframe: true });
    const rng = createRng(777);
    for (let i = 0; i < 16; i++) {
      const cube = new THREE.Mesh(cubeGeo, i % 2 ? cubeMat : new THREE.MeshBasicMaterial({ color: '#8b5cf6', transparent: true, opacity: 0.3, wireframe: true }));
      cube.position.set(-600 + (rng() - 0.5) * 780, 34 + rng() * 60, -600 + (rng() - 0.5) * 780);
      this.cyberGroup.add(cube);
      this.floaters.push({ mesh: cube, baseY: cube.position.y, speed: 0.4 + rng() * 0.5, phase: rng() * 6, spin: 0.2 + rng() * 0.3 });
    }
  }

  private buildVoidExtras(): void {
    const purple = new THREE.MeshStandardMaterial({ color: '#5b3bb8', emissive: '#8b5cf6', emissiveIntensity: 0.8, roughness: 0.3, metalness: 0.4, flatShading: true });
    const cyan = new THREE.MeshStandardMaterial({ color: '#2a6f8f', emissive: '#00e5ff', emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.4, flatShading: true });
    const rng = createRng(4242);
    // Floating monoliths over the Sky District and the mountains.
    for (let i = 0; i < 26; i++) {
      const a = rng() * Math.PI * 2;
      const d = 180 + rng() * 900;
      const cx = (i % 3 === 0 ? -1 : 1) * Math.abs(Math.cos(a)) * d;
      const cz = Math.abs(Math.sin(a)) * d * 0.9 + 100;
      const y = 110 + rng() * 150;
      const geo = i % 3 === 0
        ? new THREE.OctahedronGeometry(6 + rng() * 12, 0)
        : new THREE.ConeGeometry(4 + rng() * 8, 18 + rng() * 30, 5);
      const mesh = new THREE.Mesh(geo, i % 2 ? purple : cyan);
      mesh.position.set(cx, y, cz);
      mesh.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      this.voidGroup.add(mesh);
      this.floaters.push({ mesh, baseY: y, speed: 0.3 + rng() * 0.6, phase: rng() * 6, spin: (rng() - 0.5) * 0.4 });
    }
    // A huge energy ring far above the hub.
    const bigRing = new THREE.Mesh(new THREE.TorusGeometry(320, 4, 6, 64), new THREE.MeshBasicMaterial({ color: '#8b5cf6', transparent: true, opacity: 0.55, wireframe: true }));
    bigRing.position.set(0, 260, 0);
    bigRing.rotation.x = Math.PI / 2.3;
    this.voidGroup.add(bigRing);
    this.floaters.push({ mesh: bigRing, baseY: 260, speed: 0.12, phase: 0, spin: 0.03 });
  }

  /** Apply the architecture & visibility parts of a mix. */
  setMix(mix: RealityMix): void {
    this.mix = mix;
    this.cyberGroup.visible = mix.architecture === 'cyber';
    this.voidGroup.visible = mix.architecture === 'void';
  }

  setReality(reality: RealityId): void {
    this.current = reality;
    this.setMix(mixFor(reality));
  }

  /** Gravity multiplier contributed by the reality mix. */
  get gravityMul(): number {
    return this.mix.gravity === 'void' ? 0.45 : 1;
  }

  get architecture(): RealityId {
    return this.mix.architecture;
  }

  update(dt: number): void {
    this.time += dt;
    if (!this.cyberGroup.visible && !this.voidGroup.visible) return;
    for (const f of this.floaters) {
      f.mesh.position.y = f.baseY + Math.sin(this.time * f.speed + f.phase) * 6;
      f.mesh.rotation.y += f.spin * dt;
    }
    for (let i = 0; i < this.holoRings.length; i++) {
      const m = this.holoRings[i].material as THREE.MeshBasicMaterial;
      m.opacity = 0.6 + Math.sin(this.time * 2 + i) * 0.25;
    }
  }

  /** Extra geometry (for minimap/region hints). */
  isExtraRoadVisible(id: string): boolean {
    return (id.startsWith('cyber') && this.mix.architecture === 'cyber') || (id.startsWith('void') && this.mix.architecture === 'void');
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
}

export type { RegionId };
