// Vehicle Lab 3D preview: a small dedicated scene with an orbiting showcase vehicle.
import * as THREE from 'three';
import { buildVehicleVisual, type VehicleVisual } from '../vehicles/vehicleModel';
import type { VehicleConfig, VehicleSpec } from '../vehicles/vehicleData';

export interface GarageTheme {
  id: string;
  name: string;
  bg: string;
  floor: string;
  key: string;
  rim: string;
}

export const GARAGE_THEMES: GarageTheme[] = [
  { id: 'glitch', name: 'Glitchworks Cyan', bg: '#080b12', floor: '#0e1420', key: '#dff6ff', rim: '#00e5ff' },
  { id: 'void', name: 'Void Studio', bg: '#120a26', floor: '#1a0f33', key: '#e6dcff', rim: '#8b5cf6' },
  { id: 'sunset', name: 'Sunset Bay', bg: '#1f120c', floor: '#2a1810', key: '#ffe2c4', rim: '#ff8a3d' },
  { id: 'snow', name: 'Alpine Bay', bg: '#0f1a26', floor: '#16222f', key: '#ffffff', rim: '#6fd3ff' },
];

export class GaragePreview {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private visual: VehicleVisual | null = null;
  private turntable = new THREE.Group();
  private keyLight: THREE.SpotLight;
  private rimLight: THREE.PointLight;
  private fillLight: THREE.HemisphereLight;
  private floorMat: THREE.MeshStandardMaterial;
  private ringMat: THREE.MeshBasicMaterial;
  private autoRotate = true;
  private angle = 0.7;
  private dragging = false;
  private lastX = 0;
  private canvas: HTMLCanvasElement;
  private sizeW = 1;
  private sizeH = 1;
  private onDown: (e: PointerEvent) => void;
  private onMove: (e: PointerEvent) => void;
  private onUp: (e: PointerEvent) => void;
  private onWheel: (e: WheelEvent) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
    this.camera.position.set(0, 2.2, 8.6);
    this.camera.lookAt(0, 0.9, 0);

    this.scene.background = new THREE.Color('#080b12');
    this.scene.fog = new THREE.Fog('#080b12', 14, 34);

    const floorGeo = new THREE.CircleGeometry(14, 48);
    floorGeo.rotateX(-Math.PI / 2);
    this.floorMat = new THREE.MeshStandardMaterial({ color: '#0e1420', roughness: 0.35, metalness: 0.65 });
    const floor = new THREE.Mesh(floorGeo, this.floorMat);
    floor.position.y = 0.01;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(24, 24, '#1e3a4a', '#14202e');
    grid.position.y = 0.02;
    this.scene.add(grid);

    this.ringMat = new THREE.MeshBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.65 });
    const ringGeo = new THREE.TorusGeometry(3.6, 0.03, 6, 64);
    ringGeo.rotateX(Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, this.ringMat);
    ring.position.y = 0.03;
    this.scene.add(ring);
    this.turntable.add(ring);

    this.keyLight = new THREE.SpotLight('#dff6ff', 90, 40, 0.7, 0.5, 1.4);
    this.keyLight.position.set(4, 9, 5);
    this.keyLight.target.position.set(0, 0.6, 0);
    this.scene.add(this.keyLight, this.keyLight.target);
    this.rimLight = new THREE.PointLight('#00e5ff', 40, 30, 1.6);
    this.rimLight.position.set(-5, 2.6, -4);
    this.scene.add(this.rimLight);
    this.fillLight = new THREE.HemisphereLight('#9bb8ff', '#1a1410', 0.9);
    this.scene.add(this.fillLight);
    const back = new THREE.PointLight('#ffffff', 16, 30, 1.8);
    back.position.set(0, 3, -6);
    this.scene.add(back);

    this.scene.add(this.turntable);

    this.onDown = (e) => {
      this.dragging = true;
      this.autoRotate = false;
      this.lastX = e.clientX;
      this.canvas.setPointerCapture?.(e.pointerId);
    };
    this.onMove = (e) => {
      if (!this.dragging) return;
      this.angle -= (e.clientX - this.lastX) * 0.012;
      this.lastX = e.clientX;
    };
    this.onUp = () => {
      this.dragging = false;
      setTimeout(() => {
        this.autoRotate = true;
      }, 2200);
    };
    this.onWheel = (e) => {
      e.preventDefault();
      this.camera.position.z = THREE.MathUtils.clamp(this.camera.position.z + e.deltaY * 0.006, 5.6, 13);
    };
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  setVehicle(spec: VehicleSpec, config: VehicleConfig): void {
    if (this.visual) {
      this.visual.dispose();
      this.visual = null;
    }
    const visual = buildVehicleVisual(spec, config);
    visual.root.position.y = 0;
    this.turntable.add(visual.root);
    this.visual = visual;
  }

  setTheme(themeId: string): void {
    const theme = GARAGE_THEMES.find((t) => t.id === themeId) ?? GARAGE_THEMES[0];
    this.scene.background = new THREE.Color(theme.bg);
    (this.scene.fog as THREE.Fog).color.set(theme.bg);
    this.floorMat.color.set(theme.floor);
    this.keyLight.color.set(theme.key);
    this.rimLight.color.set(theme.rim);
    this.ringMat.color.set(theme.rim);
  }

  resize(width: number, height: number): void {
    this.sizeW = Math.max(1, width);
    this.sizeH = Math.max(1, height);
    this.renderer.setSize(this.sizeW, this.sizeH, false);
    this.camera.aspect = this.sizeW / this.sizeH;
    this.camera.updateProjectionMatrix();
  }

  render(dt: number): void {
    if (this.autoRotate) this.angle += dt * 0.45;
    this.turntable.rotation.y = this.angle;
    // Slight camera bob so the vehicle reads as a real 3D object.
    this.camera.position.y = 2.2 + Math.sin(performance.now() * 0.0006) * 0.08;
    this.camera.lookAt(0, 0.85, 0);
    this.renderer.render(this.scene, this.camera);
  }

  get width(): number {
    return this.sizeW;
  }

  get height(): number {
    return this.sizeH;
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.visual?.dispose();
    this.visual = null;
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    this.renderer.dispose();
  }
}
