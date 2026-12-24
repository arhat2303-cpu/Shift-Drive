// Camera rig: chase, close chase, cockpit, hood, cinematic, top-down and free (orbit) cameras.
import * as THREE from 'three';
import type { VehicleController } from '../vehicles/vehiclePhysics';
import type { PhysicsWorld } from '../physics/physics';
import { clamp, damp, dampAngle } from '../utilities/math';

export type CameraMode = 'chase' | 'close' | 'cockpit' | 'hood' | 'cinematic' | 'topdown' | 'free';

export const CAMERA_MODES: CameraMode[] = ['chase', 'close', 'cockpit', 'hood', 'cinematic', 'topdown'];
export const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase', close: 'Close Chase', cockpit: 'Cockpit', hood: 'Hood', cinematic: 'Cinematic', topdown: 'Top-Down', free: 'Free',
};

export interface CameraSettings {
  mode: CameraMode;
  fov: number;
  sensitivity: number;
  distance: number;
  shake: boolean;
}

export const DEFAULT_CAMERA_SETTINGS: CameraSettings = {
  mode: 'chase', fov: 62, sensitivity: 1.0, distance: 7.6, shake: true,
};

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  settings: CameraSettings;
  /** Extra orbit offsets controlled by touch/mouse drag. */
  orbitYaw = 0;
  orbitPitch = 0;
  private posSmooth = new THREE.Vector3();
  private lookSmooth = new THREE.Vector3();
  private initialized = false;
  private shakeAmount = 0;
  private cinematicAngle = 0;
  private fovCurrent = 62;

  // Free / orbit camera state.
  freeTarget = new THREE.Vector3();
  freeYaw = 0;
  freePitch = 0.45;
  freeDist = 18;
  freeFov = 60;
  freeRoll = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.08, 4200);
    this.camera.position.set(-500, 8, -720);
    this.settings = { ...DEFAULT_CAMERA_SETTINGS };
  }

  get mode(): CameraMode {
    return this.settings.mode;
  }

  setMode(mode: CameraMode): void {
    if (this.settings.mode === mode) return;
    this.settings.mode = mode;
    if (mode !== 'free') this.camera.rotation.z = 0;
  }

  cycleMode(): CameraMode {
    const idx = CAMERA_MODES.indexOf(this.settings.mode);
    const next = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
    this.setMode(next);
    this.resetOrbit();
    return next;
  }

  resetOrbit(): void {
    this.orbitYaw = 0;
    this.orbitPitch = 0;
  }

  addLook(dx: number, dy: number): void {
    const s = 0.0045 * this.settings.sensitivity;
    if (this.settings.mode === 'free') {
      this.orbitFree(dx, dy);
      return;
    }
    this.orbitYaw -= dx * s;
    this.orbitPitch = clamp(this.orbitPitch - dy * s, -0.35, 0.95);
  }

  orbitFree(dx: number, dy: number): void {
    const s = 0.005 * this.settings.sensitivity;
    this.freeYaw -= dx * s;
    this.freePitch = clamp(this.freePitch - dy * s, -1.35, 1.45);
  }

  zoomFree(delta: number): void {
    this.freeDist = clamp(this.freeDist * (1 + delta * 0.0012), 2.5, 260);
  }

  panFree(right: number, forward: number, dt: number): void {
    const speed = clamp(this.freeDist * 0.8, 6, 90) * dt;
    const sinY = Math.sin(this.freeYaw);
    const cosY = Math.cos(this.freeYaw);
    this.freeTarget.x += (cosY * right + sinY * forward) * speed;
    this.freeTarget.z += (-sinY * right + cosY * forward) * speed;
  }

  /** Enter orbit/free camera around a target point. */
  enterFree(target: THREE.Vector3, yaw = 0, pitch = 0.45, dist = 18): void {
    this.freeTarget.copy(target);
    this.freeYaw = yaw;
    this.freePitch = pitch;
    this.freeDist = dist;
    this.settings.mode = 'free';
  }

  bumpShake(amount: number): void {
    this.shakeAmount = clamp(this.shakeAmount + amount, 0, 1.2);
  }

  private computeFreePosition(): THREE.Vector3 {
    const cp = Math.cos(this.freePitch);
    return new THREE.Vector3(
      this.freeTarget.x + Math.sin(this.freeYaw) * cp * this.freeDist,
      this.freeTarget.y + Math.sin(this.freePitch) * this.freeDist,
      this.freeTarget.z + Math.cos(this.freeYaw) * cp * this.freeDist,
    );
  }

  /** Snap directly to the current mode target (used after teleports and resets). */
  snap(): void {
    this.initialized = false;
  }

  update(dt: number, car: VehicleController, physics: PhysicsWorld): void {
    const cam = this.camera;
    const mode = this.settings.mode;
    const carPos = car.position; // chassis centre
    const yaw = car.yaw;
    const speed = Math.abs(car.speed);
    let targetFov = this.settings.fov;

    if (mode === 'free') {
      cam.position.copy(this.computeFreePosition());
      cam.up.set(0, 1, 0);
      cam.lookAt(this.freeTarget);
      cam.rotateZ(this.freeRoll);
      targetFov = this.freeFov;
      this.fovCurrent = damp(this.fovCurrent, targetFov, 8, dt);
      cam.fov = this.fovCurrent;
      cam.updateProjectionMatrix();
      this.initialized = false;
      return;
    }

    const dist = this.settings.distance;
    const lx = Math.sin(yaw);
    const lz = Math.cos(yaw);

    if (mode === 'cockpit' || mode === 'hood') {
      const visual = car.visual;
      let local: THREE.Vector3;
      if (mode === 'cockpit') {
        local = visual.cockpitEye.clone();
        targetFov = this.settings.fov + 12;
      } else {
        local = new THREE.Vector3(0, car.spec.wheelR + 0.98, car.spec.length / 2 - 0.35);
        targetFov = this.settings.fov + 6;
      }
      const gx = Math.sin(yaw) * local.z + Math.cos(yaw) * local.x;
      const gz = Math.cos(yaw) * local.z - Math.sin(yaw) * local.x;
      cam.position.set(carPos.x + gx, carPos.y - car.offsetY + local.y, carPos.z + gz);
      const look = new THREE.Vector3(cam.position.x + lx * 20, cam.position.y - 0.6 + this.orbitPitch * 8, cam.position.z + lz * 20);
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
      this.fovCurrent = damp(this.fovCurrent, targetFov, 6, dt);
      cam.fov = this.fovCurrent;
      cam.updateProjectionMatrix();
      this.initialized = false;
      return;
    }

    // Third-person style modes.
    let orbitYaw = this.orbitYaw;
    let pitch = 0.24 + this.orbitPitch;
    let distance = dist;
    const focus = new THREE.Vector3(carPos.x, carPos.y + 0.9, carPos.z);

    if (mode === 'close') {
      distance = Math.max(3.4, dist * 0.56);
      pitch = 0.2 + this.orbitPitch;
    } else if (mode === 'topdown') {
      distance = Math.max(20, dist * 3.0);
      pitch = 1.32;
      orbitYaw = this.orbitYaw;
      targetFov = Math.max(42, this.settings.fov - 12);
    } else if (mode === 'cinematic') {
      this.cinematicAngle += dt * 0.22;
      orbitYaw = Math.sin(this.cinematicAngle) * 1.1;
      pitch = 0.12 + Math.sin(this.cinematicAngle * 0.7) * 0.1;
      distance = dist * 1.25;
      targetFov = Math.max(40, this.settings.fov - 8);
    }
    // Dynamic FOV with speed.
    if (mode === 'chase') targetFov = this.settings.fov + clamp(speed / car.spec.maxSpeed, 0, 1) * 8;

    const totalYaw = yaw + orbitYaw;
    const cosP = Math.cos(pitch);
    const desired = new THREE.Vector3(
      focus.x + Math.sin(totalYaw) * -distance * cosP,
      focus.y + Math.sin(pitch) * distance + 0.4,
      focus.z + Math.cos(totalYaw) * -distance * cosP,
    );

    // Camera collision: keep line of sight between focus and camera.
    const dir = desired.clone().sub(focus);
    const len = dir.length();
    if (len > 0.1) {
      dir.multiplyScalar(1 / len);
      // Ignore the car itself via its collider.
      const hit = physics.raycast(focus, dir, len, car.collider);
      if (hit && hit.dist < len) {
        desired.copy(focus).addScaledVector(dir, Math.max(1.2, hit.dist - 0.35));
      }
    }
    // Never go below the ground under the camera.
    const groundHit = physics.groundBelow(desired.x, desired.y + 5, desired.z, 60, car.collider);
    if (groundHit && desired.y < groundHit.point.y + 0.6) desired.y = groundHit.point.y + 0.6;

    const lookAt = new THREE.Vector3(
      focus.x + lx * (mode === 'topdown' ? 0 : 1.6),
      focus.y + (mode === 'topdown' ? 0 : 0.25),
      focus.z + lz * (mode === 'topdown' ? 0 : 1.6),
    );

    if (!this.initialized) {
      this.posSmooth.copy(desired);
      this.lookSmooth.copy(lookAt);
      this.initialized = true;
    } else {
      const k = mode === 'topdown' ? 8 : 10;
      this.posSmooth.x = damp(this.posSmooth.x, desired.x, k, dt);
      this.posSmooth.y = damp(this.posSmooth.y, desired.y, k * 0.85, dt);
      this.posSmooth.z = damp(this.posSmooth.z, desired.z, k, dt);
      this.lookSmooth.x = damp(this.lookSmooth.x, lookAt.x, k * 1.2, dt);
      this.lookSmooth.y = damp(this.lookSmooth.y, lookAt.y, k * 1.2, dt);
      this.lookSmooth.z = damp(this.lookSmooth.z, lookAt.z, k * 1.2, dt);
    }

    cam.position.copy(this.posSmooth);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.lookSmooth);
    // Slight roll into corners for a dynamic feel.
    if (mode === 'chase' || mode === 'close') {
      cam.rotateZ(clamp(car.body.angvel().y * car.speed * 0.004, -0.05, 0.05));
    }

    // Camera shake.
    this.shakeAmount = Math.max(0, this.shakeAmount - dt * 1.8);
    if (this.settings.shake) {
      const amt = this.shakeAmount + (car.groundedWheels === 0 ? 0.04 : 0) + clamp(speed / car.spec.maxSpeed, 0, 1) * 0.045;
      if (amt > 0.001) {
        const t = performance.now() * 0.001;
        cam.position.x += Math.sin(t * 41.3) * amt * 0.35;
        cam.position.y += Math.sin(t * 57.7) * amt * 0.3;
        cam.rotateZ(Math.sin(t * 33.1) * amt * 0.012);
      }
    }

    this.fovCurrent = damp(this.fovCurrent, targetFov, 5, dt);
    cam.fov = this.fovCurrent;
    cam.updateProjectionMatrix();
  }

  /** Update camera after a viewport resize. */
  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Position used for the audio listener. */
  get position(): THREE.Vector3 {
    return this.camera.position;
  }

  /** Small helper for the minimap and HUD compass. */
  cameraYaw(): number {
    const e = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
    return e.y;
  }
}

export { dampAngle };
