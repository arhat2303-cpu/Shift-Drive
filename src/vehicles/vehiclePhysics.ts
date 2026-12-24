// Arcade vehicle controller. A Rapier rigid body with locked rotations + raycast suspension,
// traction and steering forces. Built for stable, responsive driving rather than strict realism.
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { buildVehicleVisual, type VehicleVisual, type RealityVisual } from './vehicleModel';
import { HANDLING_PRESETS, type VehicleConfig, type VehicleSpec } from './vehicleData';
import type { PhysicsWorld, RayHit } from '../physics/physics';
import { clamp, damp, lerp } from '../utilities/math';

export interface DriveInput {
  throttle: number; // -1 (brake/reverse) .. 1 (accelerate)
  steer: number; // -1 (left) .. 1 (right)
  handbrake: boolean;
}

export interface DriveEnv {
  gravityScale: number; // world gravity multiplier (Void reality, Controller)
  roadFriction: number; // world road friction multiplier
  timeScale: number; // simulation speed
}

export const EMPTY_INPUT: DriveInput = { throttle: 0, steer: 0, handbrake: false };

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

export class VehicleController {
  readonly spec: VehicleSpec;
  config: VehicleConfig;
  visual: VehicleVisual;
  body!: RAPIER.RigidBody;
  collider!: RAPIER.Collider;
  yaw = 0;
  speed = 0; // forward speed in m/s
  lateralSpeed = 0;
  steerAngle = 0;
  groundedWheels = 0;
  gear = 'N';
  rpm = 0.2;
  surfaceGrip = 1;
  surfaceLabel = 'Road';
  slipAmount = 0; // 0..1 tire slip for effects/audio
  airTime = 0;
  private physics: PhysicsWorld;
  private wheelHits: (RayHit | null)[] = [];
  private rideHeight: number;
  private rayLength: number;
  private prevSpeedForAccel = 0;
  private accelSmooth = 0;
  private wheelSpin = 0;
  private disposed = false;

  constructor(physics: PhysicsWorld, spec: VehicleSpec, config: VehicleConfig, visual: VehicleVisual, pos: { x: number; y: number; z: number; yaw: number }) {
    this.physics = physics;
    this.spec = spec;
    this.config = config;
    this.visual = visual;
    this.rideHeight = spec.wheelR + 0.45;
    this.rayLength = this.rideHeight + 0.3;
    this.createBody(pos);
  }

  private createBody(pos: { x: number; y: number; z: number; yaw: number }): void {
    const R = this.physics.raw;
    const desc = R.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y + this.rideHeight, pos.z)
      .lockRotations()
      .setLinearDamping(0.02);
    this.body = this.physics.world.createRigidBody(desc);
    const colDesc = R.ColliderDesc.cuboid(this.spec.width * 0.46, 0.4, this.spec.length * 0.46)
      .setMass(this.spec.mass)
      .setFriction(0.25)
      .setRestitution(0.05);
    this.collider = this.physics.world.createCollider(colDesc, this.body);
    this.yaw = pos.yaw;
  }

  get position(): THREE.Vector3 {
    const t = this.body.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  /** Ground contact position under the car center. */
  get groundPosition(): THREE.Vector3 {
    const t = this.body.translation();
    return new THREE.Vector3(t.x, t.y - this.offsetY, t.z);
  }

  /** Visual offset from body center to model root (ground level). */
  get offsetY(): number {
    return this.rideHeight + 0.18;
  }

  setPosition(x: number, y: number, z: number, yaw: number, keepVelocity = false): void {
    this.body.setTranslation({ x, y: y + this.rideHeight, z }, true);
    if (!keepVelocity) {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.yaw = yaw;
      this.speed = 0;
      this.steerAngle = 0;
    }
    this.prevSpeedForAccel = 0;
  }

  /** Replace the visual model (garage customization) and keep the physics body. */
  setVisual(visual: VehicleVisual, config: VehicleConfig): void {
    this.visual.dispose();
    this.visual = visual;
    this.config = config;
  }

  update(dt: number, input: DriveInput, env: DriveEnv): void {
    if (this.disposed) return;
    const mods = HANDLING_PRESETS[this.config.handling]?.mods ?? HANDLING_PRESETS.balanced.mods;
    const m = this.body.mass() || this.spec.mass;
    const t = this.body.translation();
    const v = this.body.linvel();

    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = -Math.cos(this.yaw);
    const rz = Math.sin(this.yaw);
    const vF = v.x * fx + v.z * fz;
    const vR = v.x * rx + v.z * rz;
    this.speed = vF;
    this.lateralSpeed = vR;

    // --- Raycast suspension and ground detection ---
    const wheelR = this.spec.wheelR * this.config.wheelSize;
    const halfTrack = this.spec.track / 2;
    const halfBase = this.spec.wheelbase / 2;
    const offsets: [number, number][] = [
      [halfTrack, halfBase], [-halfTrack, halfBase], [halfTrack, -halfBase], [-halfTrack, -halfBase],
    ];
    let grounded = 0;
    let surfaceSet = false;
    const gravityScale = env.gravityScale * mods.gravityScale;
    this.body.setGravityScale(Math.max(0.05, gravityScale), true);

    for (let i = 0; i < 4; i++) {
      const [ox, oz] = offsets[i];
      const wx = t.x + rx * ox + fx * oz;
      const wz = t.z + rz * ox + fz * oz;
      const origin = new THREE.Vector3(wx, t.y, wz);
      const hit = this.physics.raycast(origin, DOWN, this.rayLength, this.collider);
      this.wheelHits[i] = hit;
      if (!hit) continue;
      const comp = clamp(this.rayLength - hit.dist, 0, 0.36);
      const k = m * 20;
      const c = m * 3.0;
      let F = k * comp - c * v.y;
      if (F > 0) {
        F = Math.min(F, k * 0.4);
        grounded++;
        this.body.applyImpulse({ x: 0, y: F * dt, z: 0 }, true);
        // Surface metadata comes from the first grounded wheel each step.
        if (!surfaceSet) {
          const surf = this.surfaceFromHit(hit);
          this.surfaceGrip = surf.grip;
          this.surfaceLabel = surf.label;
          surfaceSet = true;
        }
      }
    }
    this.groundedWheels = grounded;
    this.airTime = grounded > 0 ? 0 : this.airTime + dt;
    const onGround = grounded > 0;

    // --- Steering ---
    const maxSpeed = this.spec.maxSpeed * mods.maxSpeed;
    const speedFrac = clamp(Math.abs(vF) / maxSpeed, 0, 1.4);
    const steerLimit = this.spec.steerMax * mods.steer * (1 - 0.58 * clamp(speedFrac, 0, 1));
    const steerTarget = clamp(input.steer, -1, 1) * steerLimit;
    this.steerAngle = damp(this.steerAngle, steerTarget, 9, dt);

    // --- Engine / brake forces ---
    let driveForce = 0;
    let brakeForce = 0;
    const throttle = clamp(input.throttle, -1, 1);
    const accel = this.spec.accel * mods.accel;
    const brakePow = this.spec.brake * mods.brake;
    if (throttle > 0.01) {
      if (vF < -0.6) brakeForce = brakePow * throttle;
      else driveForce = accel * m * throttle * clamp(1 - vF / maxSpeed, 0, 1);
    } else if (throttle < -0.01) {
      if (vF > 0.6) brakeForce = -brakePow * -throttle;
      else driveForce = accel * 0.65 * m * throttle * clamp(1 + vF / (maxSpeed * 0.32), 0, 1);
    }
    // Coasting drag and rolling resistance.
    const dragK = throttle === 0 ? 0.28 : 0.05;
    const dragForce = -vF * m * dragK - Math.sign(vF) * vF * vF * m * 0.0012;

    if (onGround) {
      const fraction = grounded / 4;
      const totalLong = (driveForce + brakeForce + dragForce) * fraction;
      this.body.applyImpulse({ x: fx * totalLong * dt, y: 0, z: fz * totalLong * dt }, true);

      // Handbrake: strong deceleration + loose rear grip.
      if (input.handbrake) {
        const hb = -Math.sign(vF) * Math.min(Math.abs(vF) / dt, brakePow * 0.75) * m * dt;
        this.body.applyImpulse({ x: fx * hb, y: 0, z: fz * hb }, true);
      }

      // --- Lateral grip ---
      const surfaceMul = this.surfaceGrip * env.roadFriction * mods.grip;
      const handbrakeGrip = input.handbrake ? 0.32 : 1;
      const gripRate = 10 * surfaceMul * handbrakeGrip;
      const q = 1 - Math.exp(-gripRate * dt);
      let latImpulse = -vR * m * q;
      const maxLat = 13.5 * surfaceMul * handbrakeGrip * m * dt;
      latImpulse = clamp(latImpulse, -maxLat, maxLat);
      this.body.applyImpulse({ x: rx * latImpulse, y: 0, z: rz * latImpulse }, true);

      this.slipAmount = clamp((Math.abs(vR) - 2.2) / 7 + (input.handbrake && Math.abs(vF) > 5 ? 0.55 : 0) + (Math.abs(throttle) > 0.9 && Math.abs(vF) < 6 ? 0.25 : 0), 0, 1);
    } else {
      this.slipAmount = 0;
    }

    // --- Yaw ---
    const ang = this.body.angvel();
    if (onGround) {
      const drift = input.handbrake ? 1.3 : 1;
      const targetYawRate = (vF / Math.max(0.6, this.spec.wheelbase)) * Math.tan(this.steerAngle) * mods.yaw * 1.45 * drift;
      // Limit yaw rate at very low speeds to avoid spinning in place.
      const limited = clamp(targetYawRate, -2.6, 2.6) * clamp(Math.abs(vF) / 1.2, 0, 1);
      const newY = damp(ang.y, limited, 10, dt);
      this.body.setAngvel({ x: 0, y: newY, z: 0 }, true);
    } else if (input.throttle !== 0 || input.steer !== 0) {
      // Mild air control.
      const newY = damp(ang.y, input.steer * 0.7, 1.5, dt);
      this.body.setAngvel({ x: 0, y: newY, z: 0 }, true);
    }
    this.yaw += this.body.angvel().y * dt;

    // Anti-roll assist: if the car tips over the sky floor boundary nothing to do; the body cannot roll.

    // --- Gear + rpm for HUD and audio ---
    const absF = Math.abs(vF);
    if (vF < -0.5) this.gear = 'R';
    else if (absF < 0.4 && Math.abs(throttle) < 0.05) this.gear = 'N';
    else {
      const thresholds = [0, 0.16, 0.3, 0.45, 0.62, 0.8];
      let g = 1;
      for (let i = 0; i < thresholds.length; i++) if (speedFrac >= thresholds[i]) g = i + 1;
      this.gear = String(g);
    }
    const gearFrac = speedFrac * 6 - (parseInt(this.gear, 10) || 1) + 1;
    const targetRpm = clamp(0.22 + gearFrac * 0.55 + Math.abs(throttle) * 0.2, 0.15, 1);
    this.rpm = damp(this.rpm, targetRpm, 8, dt);

    // Acceleration smoothing for body pitch and camera.
    const accelNow = (vF - this.prevSpeedForAccel) / Math.max(dt, 0.001);
    this.accelSmooth = damp(this.accelSmooth, clamp(accelNow, -30, 30), 6, dt);
    this.prevSpeedForAccel = vF;

    // --- Visual update ---
    this.syncVisual(dt, input, onGround, mods.gravityScale);
  }

  private surfaceFromHit(hit: RayHit): { grip: number; label: string } {
    const meta = hit.meta;
    if (!meta) return { grip: 0.8, label: 'Surface' };
    switch (meta.kind) {
      case 'road':
      case 'custom':
      case 'reality-road':
        return { grip: 1.0, label: meta.style === 'neon' ? 'Neon Road' : 'Road' };
      case 'building':
        return { grip: 0.9, label: 'Structure' };
      case 'object':
        return { grip: 0.95, label: 'Platform' };
      default:
        return { grip: meta.grip ?? 0.85, label: 'Terrain' };
    }
  }

  private syncVisual(dt: number, input: DriveInput, onGround: boolean, gravityScale: number): void {
    const t = this.body.translation();
    const root = this.visual.root;
    root.position.set(t.x, t.y - this.offsetY, t.z);
    root.rotation.set(0, this.yaw, 0);

    const wheelR = this.visual.wheelRadius;
    const spin = (this.speed * dt) / Math.max(0.1, wheelR);
    this.wheelSpin += spin;
    for (const g of this.visual.spinGroups) g.rotation.x = this.wheelSpin;
    this.visual.setSteer(this.steerAngle);

    // Body pitch/roll from acceleration and cornering.
    const roll = clamp(-this.body.angvel().y * this.speed * 0.01, -0.085, 0.085);
    const pitch = clamp(-this.accelSmooth * 0.0035, -0.05, 0.06);
    this.visual.body.rotation.z = damp(this.visual.body.rotation.z, onGround ? roll : 0, 8, dt);
    this.visual.body.rotation.x = damp(this.visual.body.rotation.x, onGround ? pitch : 0, 6, dt);

    // Small suspension travel: body lifts slightly when airborne.
    const targetLift = onGround ? 0 : 0.06;
    this.visual.body.position.y = damp(this.visual.body.position.y, targetLift, 8, dt);

    // Wheel visual droop when the suspension is extended.
    void gravityScale;
    void input;
  }

  setReality(reality: RealityVisual | 'origin'): void {
    const show = this.config.realityFx || reality === 'cyber';
    this.visual.setReality(show);
    if (this.config.underglow !== 'off' && this.visual.underglowMesh) {
      const mat = this.visual.underglowMesh.material as THREE.MeshBasicMaterial;
      mat.opacity = reality === 'void' ? 0.7 : reality === 'cyber' ? 0.6 : 0.45;
    }
  }

  /** True when the car is roughly upright and near a surface. */
  get isStable(): boolean {
    return this.groundedWheels > 0 || this.airTime < 1.2;
  }

  get forward(): THREE.Vector3 {
    return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.physics.removeCollider(this.collider);
    try {
      this.physics.world.removeRigidBody(this.body);
    } catch {
      /* ignore */
    }
    this.visual.dispose();
  }
}

export { UP, lerp, buildVehicleVisual };
