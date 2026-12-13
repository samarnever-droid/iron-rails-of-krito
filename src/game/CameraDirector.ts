import * as THREE from 'three';
import type { AABB, ControlSettings, ScreenProjection, Vec3 } from './types';
import { applyCameraLookDelta, resolveCameraSpringArm } from './physics';
import type { GameFeel } from '../core/GameFeel';
import type { EventBus, GameEventMap, StoryCameraCuePayload } from '../core/EventBus';

export type CameraMode = 'action' | 'hallway' | 'cinematic' | 'title_orbit';

export interface ActionCameraTarget {
  playerPos: Vec3;
  playerVel: Vec3;
  wallStanding: boolean;
  wallNormal?: Vec3;
  lockTargetPos?: Vec3 | null;
  colliders: AABB[];
}

const CAMERA_DISTANCES = [6.4, 8.2, 10.4] as const;

/**
 * Dual-mode Camera Director:
 * 1. Cinematic Cutscene Spline/Blend Mode (driven by `story:cameraCue` with Dutch tilt, FOV & breathing).
 * 2. Dynamic 3rd-Person Action Spring-Arm Mode (velocity FOV 64->86°, lateral banking roll,
 *    boss lock-on framing, hallway frantic chase framing, and zero-clipping spring-arm collision).
 */
export class CameraDirector {
  readonly camera: THREE.PerspectiveCamera;
  private readonly feel: GameFeel;
  private readonly unsubs: Array<() => void> = [];

  private mode: CameraMode = 'action';
  private yaw = 0;
  private pitch = 0.22;
  private distanceIndex = 0;
  private zoomOffset = 0;
  private currentRoll = 0;
  private reducedMotion = false;
  private clock = 0;

  // Cinematic interpolation state
  private readonly cinStartPos = new THREE.Vector3(0, 2.2, 6);
  private readonly cinEndPos = new THREE.Vector3(0, 2.2, 6);
  private readonly cinStartTarget = new THREE.Vector3(0, 1.4, 0);
  private readonly cinEndTarget = new THREE.Vector3(0, 1.4, 0);
  private cinStartFov = 54;
  private cinEndFov = 54;
  private cinStartRollDeg = 0;
  private cinEndRollDeg = 0;
  private cinElapsed = 0;
  private cinDuration = 0.01;
  private cinHasShot = false;

  // Working vectors (zero per-frame allocations)
  private readonly smoothedPos = new THREE.Vector3(0, 4, 8);
  private readonly smoothedLookAt = new THREE.Vector3(0, 1.5, 0);
  private readonly tmpForward = new THREE.Vector3(0, 0, -1);
  private readonly tmpRight = new THREE.Vector3(1, 0, 0);
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpProj = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpRollQuat = new THREE.Quaternion();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);

  constructor(camera: THREE.PerspectiveCamera, feel: GameFeel, bus?: EventBus<GameEventMap>) {
    this.camera = camera;
    this.feel = feel;
    if (bus) {
      this.bindEvents(bus);
    }
  }

  bindEvents(bus: EventBus<GameEventMap>): void {
    this.unbindEvents();
    this.unsubs.push(
      bus.on('story:cameraCue', (cue) => {
        this.applyStoryCue(cue);
      }),
    );
  }

  unbindEvents(): void {
    for (let i = 0; i < this.unsubs.length; i++) {
      this.unsubs[i]();
    }
    this.unsubs.length = 0;
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    if (mode === 'action') {
      this.feel.setBaseFov(64);
    } else if (mode === 'hallway') {
      this.feel.setBaseFov(72);
    } else if (mode === 'title_orbit') {
      this.feel.setBaseFov(52);
    }
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
  }

  setAngles(yaw: number, pitch = 0.22): void {
    this.yaw = yaw;
    this.pitch = Math.max(-0.88, Math.min(1.18, pitch));
  }

  getYaw(): number {
    return this.yaw;
  }

  getPitch(): number {
    return this.pitch;
  }

  cycleDistancePreset(): void {
    this.distanceIndex = (this.distanceIndex + 1) % CAMERA_DISTANCES.length;
    this.zoomOffset = 0;
  }

  applyLookInput(dx: number, dy: number, settings: ControlSettings, zoomDelta = 0): void {
    if (this.mode === 'cinematic' || this.mode === 'title_orbit') return;
    if (dx !== 0 || dy !== 0) {
      const next = applyCameraLookDelta({
        yaw: this.yaw,
        pitch: this.pitch,
        dx,
        dy,
        sensitivity: settings.sensitivity,
        invertX: settings.invertX,
        invertY: settings.invertY,
      });
      this.yaw = next.yaw;
      this.pitch = next.pitch;
    }
    if (zoomDelta !== 0) {
      this.zoomOffset = Math.max(-1.6, Math.min(3.5, this.zoomOffset + zoomDelta * 0.75));
    }
  }

  /**
   * Transitions smoothly into a story camera shot (or snaps immediately when blendSec <= 0).
   */
  applyStoryCue(cue: StoryCameraCuePayload): void {
    this.mode = 'cinematic';
    const blend = Math.max(0, cue.blendSec ?? 0.85);
    if (!this.cinHasShot || blend <= 0.01) {
      this.cinStartPos.set(cue.position.x, cue.position.y, cue.position.z);
      this.cinEndPos.copy(this.cinStartPos);
      this.cinStartTarget.set(cue.target.x, cue.target.y, cue.target.z);
      this.cinEndTarget.copy(this.cinStartTarget);
      this.cinStartFov = cue.fov ?? 54;
      this.cinEndFov = this.cinStartFov;
      this.cinStartRollDeg = cue.dutchRollDeg ?? 0;
      this.cinEndRollDeg = this.cinStartRollDeg;
      this.cinElapsed = 1;
      this.cinDuration = 1;
      this.cinHasShot = true;
      this.smoothedPos.copy(this.cinEndPos);
      this.smoothedLookAt.copy(this.cinEndTarget);
    } else {
      this.cinStartPos.copy(this.smoothedPos);
      this.cinStartTarget.copy(this.smoothedLookAt);
      this.cinStartFov = this.camera.fov;
      this.cinStartRollDeg = THREE.MathUtils.radToDeg(this.currentRoll);
      this.cinEndPos.set(cue.position.x, cue.position.y, cue.position.z);
      this.cinEndTarget.set(cue.target.x, cue.target.y, cue.target.z);
      this.cinEndFov = cue.fov ?? 54;
      this.cinEndRollDeg = cue.dutchRollDeg ?? 0;
      this.cinElapsed = 0;
      this.cinDuration = blend;
    }
    this.feel.setBaseFov(this.cinEndFov);
    if (cue.shake && cue.shake > 0) {
      this.feel.addTrauma(cue.shake);
    }
  }

  /** Instant deterministic camera placement (ideal for QA setState snapshots & scene cuts). */
  snapTo(position: Vec3, target: Vec3, fov = 56, dutchRollDeg = 0): void {
    this.smoothedPos.set(position.x, position.y, position.z);
    this.smoothedLookAt.set(target.x, target.y, target.z);
    this.cinStartPos.copy(this.smoothedPos);
    this.cinEndPos.copy(this.smoothedPos);
    this.cinStartTarget.copy(this.smoothedLookAt);
    this.cinEndTarget.copy(this.smoothedLookAt);
    this.cinStartFov = fov;
    this.cinEndFov = fov;
    this.cinStartRollDeg = dutchRollDeg;
    this.cinEndRollDeg = dutchRollDeg;
    this.cinElapsed = 1;
    this.cinDuration = 1;
    this.cinHasShot = true;
    this.currentRoll = THREE.MathUtils.degToRad(dutchRollDeg);

    this.camera.position.copy(this.smoothedPos);
    this.camera.lookAt(this.smoothedLookAt);
    if (Math.abs(this.currentRoll) > 1e-4) {
      this.tmpRollQuat.setFromAxisAngle(this.zAxis, this.currentRoll);
      this.camera.quaternion.multiply(this.tmpRollQuat);
    }
    this.feel.setBaseFov(fov);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /** Returns normalized camera forward direction vector (zero allocation). */
  getForward(out: Vec3 = { x: 0, y: 0, z: -1 }): Vec3 {
    const cosP = Math.cos(this.pitch);
    out.x = -Math.sin(this.yaw) * cosP;
    out.y = Math.sin(this.pitch);
    out.z = -Math.cos(this.yaw) * cosP;
    const len = Math.hypot(out.x, out.y, out.z) || 1;
    out.x /= len;
    out.y /= len;
    out.z /= len;
    return out;
  }

  /** Returns normalized horizontal camera right vector (zero allocation). */
  getRight(out: Vec3 = { x: 1, y: 0, z: 0 }): Vec3 {
    out.x = Math.cos(this.yaw);
    out.y = 0;
    out.z = -Math.sin(this.yaw);
    const len = Math.hypot(out.x, out.z) || 1;
    out.x /= len;
    out.z /= len;
    return out;
  }

  /**
   * Updates camera transform using UNSCALED rawDt so hitstop keeps camera shake & framing fluid.
   */
  update(rawDt: number, actionTarget?: ActionCameraTarget): void {
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
    this.clock += dt;

    if (this.mode === 'title_orbit') {
      const orbitAngle = this.clock * (this.reducedMotion ? 0.02 : 0.085);
      const radius = 26;
      const cx = Math.sin(orbitAngle) * radius;
      const cz = Math.cos(orbitAngle) * radius + 4;
      const cy = 7.2 + Math.sin(this.clock * 0.35) * (this.reducedMotion ? 0.1 : 0.65);
      this.smoothedPos.set(cx, cy, cz);
      this.smoothedLookAt.set(0, 3.6, -4);
      this.currentRoll = 0;
      this.applyCameraWithFeel(this.feel.getCurrentFov());
      return;
    }

    if (this.mode === 'cinematic') {
      this.cinElapsed = Math.min(this.cinDuration, this.cinElapsed + dt);
      const rawT = this.cinDuration > 0 ? this.cinElapsed / this.cinDuration : 1;
      // Smoothstep quintic easing for buttery filmic camera moves
      const t = rawT * rawT * rawT * (rawT * (rawT * 6 - 15) + 10);

      this.smoothedPos.lerpVectors(this.cinStartPos, this.cinEndPos, t);
      this.smoothedLookAt.lerpVectors(this.cinStartTarget, this.cinEndTarget, t);

      // Subtle breathing handheld drift when reducedMotion is off
      if (!this.reducedMotion) {
        this.smoothedPos.x += Math.sin(this.clock * 0.9) * 0.025;
        this.smoothedPos.y += Math.cos(this.clock * 1.15) * 0.018;
      }

      const rollDeg = this.cinStartRollDeg + (this.cinEndRollDeg - this.cinStartRollDeg) * t;
      this.currentRoll = this.reducedMotion ? 0 : THREE.MathUtils.degToRad(rollDeg);
      const fov = this.cinStartFov + (this.cinEndFov - this.cinStartFov) * t;
      this.applyCameraWithFeel(fov);
      return;
    }

    if (!actionTarget) return;

    const { playerPos, playerVel, lockTargetPos, colliders } = actionTarget;
    const speed = Math.hypot(playerVel.x, playerVel.y, playerVel.z);

    if (this.mode === 'hallway') {
      // Frantic over-shoulder hallway sprint chase camera looking down -Z toward the almirah
      const desiredX = playerPos.x * 0.55;
      const desiredY = playerPos.y + 1.95;
      const desiredZ = playerPos.z + 3.6;

      const resolved = resolveCameraSpringArm(
        { x: playerPos.x, y: playerPos.y + 1.35, z: playerPos.z },
        { x: desiredX, y: desiredY, z: desiredZ },
        colliders,
        0.35,
        1.1,
      );

      const followAlpha = 1 - Math.exp(-12 * dt);
      this.smoothedPos.x += (resolved.x - this.smoothedPos.x) * followAlpha;
      this.smoothedPos.y += (resolved.y - this.smoothedPos.y) * followAlpha;
      this.smoothedPos.z += (resolved.z - this.smoothedPos.z) * followAlpha;

      const lookX = playerPos.x * 0.65;
      const lookY = playerPos.y + 1.45;
      const lookZ = playerPos.z - 8.5;
      this.smoothedLookAt.x += (lookX - this.smoothedLookAt.x) * followAlpha;
      this.smoothedLookAt.y += (lookY - this.smoothedLookAt.y) * followAlpha;
      this.smoothedLookAt.z += (lookZ - this.smoothedLookAt.z) * followAlpha;

      const targetRoll = this.reducedMotion ? 0 : THREE.MathUtils.clamp(-playerVel.x * 0.014, -0.09, 0.09);
      this.currentRoll += (targetRoll - this.currentRoll) * Math.min(1, dt * 10);

      const speedFov = Math.min(82, 70 + speed * 0.9);
      this.feel.setBaseFov(speedFov);
      this.applyCameraWithFeel(this.feel.getCurrentFov());
      return;
    }

    // Standard 3rd-person Gas Rig action camera
    if (lockTargetPos) {
      // Soft lock-on assist: smoothly steer yaw/pitch toward locked Titan nape while still letting player orbit
      const toTx = lockTargetPos.x - playerPos.x;
      const toTy = lockTargetPos.y - (playerPos.y + 1.6);
      const toTz = lockTargetPos.z - playerPos.z;
      const horiz = Math.hypot(toTx, toTz) || 1;
      const targetYaw = Math.atan2(-toTx, -toTz);
      const targetPitch = Math.max(-0.55, Math.min(0.65, Math.atan2(toTy, horiz) - 0.08));

      let yawDiff = targetYaw - this.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

      const lockTrack = 1 - Math.exp(-5.5 * dt);
      this.yaw += yawDiff * lockTrack;
      this.pitch += (targetPitch - this.pitch) * lockTrack;
    }

    const fwd = this.getForward(this.tmpForward);
    const right = this.getRight(this.tmpRight);

    const baseDist = CAMERA_DISTANCES[this.distanceIndex] + this.zoomOffset;
    const speedPullback = Math.min(2.6, Math.max(0, (speed - 14) * 0.055));
    const armDist = baseDist + speedPullback;

    // Slight right-shoulder offset so Kreepa's Gas Rig silhouette never obscures center reticle
    const shoulderOffset = 0.62;
    const pivot: Vec3 = {
      x: playerPos.x + right.x * shoulderOffset,
      y: playerPos.y + 1.72,
      z: playerPos.z + right.z * shoulderOffset,
    };

    const desired: Vec3 = {
      x: pivot.x - fwd.x * armDist,
      y: pivot.y - fwd.y * armDist + 0.95,
      z: pivot.z - fwd.z * armDist,
    };

    const resolved = resolveCameraSpringArm(pivot, desired, colliders, 0.72, 0.95);
    const posAlpha = 1 - Math.exp(-18 * dt);
    this.smoothedPos.x += (resolved.x - this.smoothedPos.x) * posAlpha;
    this.smoothedPos.y += (resolved.y - this.smoothedPos.y) * posAlpha;
    this.smoothedPos.z += (resolved.z - this.smoothedPos.z) * posAlpha;

    // Look point ahead along camera sightline (or blended toward locked Titan)
    let lookX = pivot.x + fwd.x * 16;
    let lookY = pivot.y + fwd.y * 16;
    let lookZ = pivot.z + fwd.z * 16;
    if (lockTargetPos) {
      lookX = lookX * 0.52 + lockTargetPos.x * 0.48;
      lookY = lookY * 0.52 + lockTargetPos.y * 0.48;
      lookZ = lookZ * 0.52 + lockTargetPos.z * 0.48;
    }

    const lookAlpha = 1 - Math.exp(-20 * dt);
    this.smoothedLookAt.x += (lookX - this.smoothedLookAt.x) * lookAlpha;
    this.smoothedLookAt.y += (lookY - this.smoothedLookAt.y) * lookAlpha;
    this.smoothedLookAt.z += (lookZ - this.smoothedLookAt.z) * lookAlpha;

    // Velocity-based lateral banking roll (Dutch tilt when whipping around Titan flanks!)
    const lateralSpeed = playerVel.x * right.x + playerVel.z * right.z;
    const targetRoll = this.reducedMotion
      ? 0
      : THREE.MathUtils.clamp(-lateralSpeed * 0.0042, -0.15, 0.15);
    this.currentRoll += (targetRoll - this.currentRoll) * Math.min(1, dt * 8.5);

    // Dynamic velocity FOV 64 -> 86° coupled cleanly through GameFeel
    const targetBaseFov = this.reducedMotion
      ? 64
      : Math.min(86, 64 + Math.max(0, speed - 12) * 0.34);
    this.feel.setBaseFov(targetBaseFov);

    this.applyCameraWithFeel(this.feel.getCurrentFov());
  }

  private applyCameraWithFeel(targetFov: number): void {
    const shake = this.feel.getShakeOffset();

    this.camera.position.set(
      this.smoothedPos.x + shake.offset.x,
      this.smoothedPos.y + shake.offset.y,
      this.smoothedPos.z + shake.offset.z,
    );
    this.camera.lookAt(this.smoothedLookAt);

    // Apply banking roll + trauma rotational shake on top of lookAt orientation (never accumulates)
    const totalRoll = this.currentRoll + shake.rollRad;
    if (
      Math.abs(totalRoll) > 1e-4 ||
      Math.abs(shake.pitchRad) > 1e-4 ||
      Math.abs(shake.yawRad) > 1e-4
    ) {
      this.tmpQuat.setFromEuler(
        new THREE.Euler(shake.pitchRad, shake.yawRad, totalRoll, 'YXZ'),
      );
      this.camera.quaternion.multiply(this.tmpQuat);
    }

    const clampedFov = Math.max(40, Math.min(96, targetFov));
    if (Math.abs(this.camera.fov - clampedFov) > 0.04) {
      this.camera.fov = clampedFov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }

  /**
   * Projects a 3D world point to normalized [0..1] viewport screen coordinates for HUD markers.
   */
  projectWorldToScreen(worldPos: Vec3, label?: string): ScreenProjection {
    this.tmpVec.set(worldPos.x, worldPos.y, worldPos.z);
    const distance = this.camera.position.distanceTo(this.tmpVec);
    this.tmpProj.copy(this.tmpVec).project(this.camera);

    const inFront = this.tmpProj.z >= -1 && this.tmpProj.z <= 1;
    const x = (this.tmpProj.x + 1) * 0.5;
    const y = (1 - this.tmpProj.y) * 0.5;
    const visible = inFront && x >= -0.05 && x <= 1.05 && y >= -0.05 && y <= 1.05;

    return {
      visible,
      x: Math.max(0.02, Math.min(0.98, x)),
      y: Math.max(0.04, Math.min(0.96, y)),
      distance: Math.round(distance * 10) / 10,
      label,
    };
  }

  dispose(): void {
    this.unbindEvents();
  }
}
