import * as THREE from 'three';
import type { Vec3 } from '../game/types';
import type { EventBus, GameEventMap } from '../core/EventBus';
import { findNodeByPattern, getNodeWorldPosition } from './NodeLookup';

export type CannonPhase = 'idle' | 'charging' | 'firing' | 'cooling';

export interface CannonBarrageRequest {
  impactPos: Vec3;
  radius?: number;
  onImpact?: (impactPos: Vec3, radius: number) => void;
}

/**
 * Controls the bomb-protected armored railway artillery turret on `armored_train.glb`.
 * Drives smooth yaw/pitch tracking, barrel recoil springs, and 5-beat EventBus barrage sequences
 * (`cannon:charge` -> `cannon:fire` -> `cannon:impact` + optical shockwave & trauma shake).
 */
export class RailwayCannonEntity {
  readonly trainRoot: THREE.Object3D;
  private readonly bus: EventBus<GameEventMap>;
  private readonly turretIndex: number;

  private turretBase: THREE.Object3D | null = null;
  private barrelAssembly: THREE.Object3D | null = null;
  private barrelMesh: THREE.Object3D | null = null;
  private muzzleSocket: THREE.Object3D | null = null;

  private barrelRestZ = 0;
  private recoilOffset = 0;
  private currentYaw = 0;
  private currentPitch = 0.22;

  private phase: CannonPhase = 'idle';
  private phaseTimer = 0;
  private activeRequest: CannonBarrageRequest | null = null;
  private impactPending = false;
  private impactTimer = 0;

  private readonly tmpMuzzle: Vec3 = { x: 0, y: 5.2, z: 0 };
  private readonly tmpDir: Vec3 = { x: 0, y: 0.2, z: 1 };

  constructor(
    trainRoot: THREE.Object3D,
    bus: EventBus<GameEventMap>,
    turretIndex = 0,
    indexedNodes?: ReadonlyMap<string, THREE.Object3D>,
  ) {
    this.trainRoot = trainRoot;
    this.bus = bus;
    this.turretIndex = turretIndex;

    this.turretBase = findNodeByPattern(
      trainRoot,
      ['CannonTurretBase', 'CannonTurret', /turret/i],
      indexedNodes,
    );
    this.barrelAssembly = findNodeByPattern(
      trainRoot,
      ['CannonBarrelAssembly', 'CannonBarrel', /barrel.*assembly/i],
      indexedNodes,
    );
    this.barrelMesh = findNodeByPattern(
      trainRoot,
      ['CannonBarrel', 'CannonBarrelAssembly', /barrel/i],
      indexedNodes,
    );
    this.muzzleSocket = findNodeByPattern(
      trainRoot,
      ['Socket_CannonMuzzle', 'CannonMuzzle', /muzzle/i],
      indexedNodes,
    );

    if (this.barrelMesh) {
      this.barrelRestZ = this.barrelMesh.position.z;
    }
  }

  getPhase(): CannonPhase {
    return this.phase;
  }

  isBusy(): boolean {
    return this.phase !== 'idle';
  }

  getMuzzleWorldPos(out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    return getNodeWorldPosition(this.muzzleSocket ?? this.barrelMesh, this.trainRoot, { x: 2.0, y: 5.2, z: 0 }, out);
  }

  /** Queues a full 5-beat armored railway cannon barrage aimed at `impactPos`. */
  fireBarrage(request: CannonBarrageRequest): boolean {
    if (this.phase !== 'idle') return false;
    this.activeRequest = request;
    this.phase = 'charging';
    this.phaseTimer = 0.58;
    this.impactPending = false;

    const muzzle = this.getMuzzleWorldPos(this.tmpMuzzle);
    this.computeAimDir(muzzle, request.impactPos, this.tmpDir);

    this.bus.emit('cannon:charge', {
      muzzlePos: { ...muzzle },
      dir: { ...this.tmpDir },
      turretIndex: this.turretIndex,
    });
    return true;
  }

  /** Instant deterministic firing pose for Scene 1B / Scene 3 QA screenshot states. */
  aimImmediate(targetPos: Vec3): void {
    const muzzle = this.getMuzzleWorldPos(this.tmpMuzzle);
    const dx = targetPos.x - muzzle.x;
    const dy = targetPos.y - muzzle.y;
    const dz = targetPos.z - muzzle.z;
    const horiz = Math.hypot(dx, dz) || 1;
    this.currentYaw = Math.atan2(dx, dz);
    this.currentPitch = Math.max(-0.12, Math.min(0.68, Math.atan2(dy, horiz) + 0.16));
    this.applyTurretTransforms();
  }

  update(dt: number, trackTarget?: Vec3 | null): void {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);

    const aimTarget = this.activeRequest?.impactPos ?? trackTarget ?? null;
    if (aimTarget) {
      const muzzle = this.getMuzzleWorldPos(this.tmpMuzzle);
      const dx = aimTarget.x - muzzle.x;
      const dy = aimTarget.y - muzzle.y;
      const dz = aimTarget.z - muzzle.z;
      const horiz = Math.hypot(dx, dz) || 1;
      const desiredYaw = Math.atan2(dx, dz);
      const desiredPitch = Math.max(-0.1, Math.min(0.62, Math.atan2(dy, horiz) + 0.16));

      let yawDiff = desiredYaw - this.currentYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      this.currentYaw += yawDiff * Math.min(1, safeDt * 4.5);
      this.currentPitch += (desiredPitch - this.currentPitch) * Math.min(1, safeDt * 4.5);
    }

    // Recoil spring recovery
    this.recoilOffset *= Math.exp(-safeDt * 6.5);
    if (Math.abs(this.recoilOffset) < 0.002) this.recoilOffset = 0;

    if (this.phase === 'charging') {
      this.phaseTimer -= safeDt;
      if (this.phaseTimer <= 0 && this.activeRequest) {
        this.phase = 'firing';
        this.phaseTimer = 0.34;
        this.recoilOffset = 1.15;
        this.impactPending = true;
        this.impactTimer = 0.24;

        const muzzle = this.getMuzzleWorldPos(this.tmpMuzzle);
        this.computeAimDir(muzzle, this.activeRequest.impactPos, this.tmpDir);

        this.bus.emit('cannon:fire', {
          muzzlePos: { ...muzzle },
          dir: { ...this.tmpDir },
          impactPos: { ...this.activeRequest.impactPos },
          turretIndex: this.turretIndex,
        });
        this.bus.emit('feel:shake', { trauma: 0.72 });
        this.bus.emit('feel:fovPunch', { degrees: 5.5 });
        this.bus.emit('feel:impactPost', {
          mode: 'cannon_blast',
          worldPos: { ...muzzle },
          strength: 1.0,
        });
      }
    } else if (this.phase === 'firing') {
      this.phaseTimer -= safeDt;
      if (this.phaseTimer <= 0) {
        this.phase = 'cooling';
        this.phaseTimer = 0.95;
      }
    } else if (this.phase === 'cooling') {
      this.phaseTimer -= safeDt;
      if (this.phaseTimer <= 0) {
        this.phase = 'idle';
        this.activeRequest = null;
      }
    }

    if (this.impactPending && this.activeRequest) {
      this.impactTimer -= safeDt;
      if (this.impactTimer <= 0) {
        this.impactPending = false;
        const radius = this.activeRequest.radius ?? 14.5;
        const impact = { ...this.activeRequest.impactPos };
        this.bus.emit('cannon:impact', { position: impact, radius });
        this.bus.emit('feel:shake', { trauma: 0.58 });
        this.bus.emit('feel:impactPost', {
          mode: 'shockwave',
          worldPos: impact,
          strength: 0.95,
        });
        this.activeRequest.onImpact?.(impact, radius);
      }
    }

    this.applyTurretTransforms();
  }

  private applyTurretTransforms(): void {
    if (this.turretBase) {
      this.turretBase.rotation.y = this.currentYaw;
    }
    if (this.barrelAssembly) {
      this.barrelAssembly.rotation.x = -this.currentPitch;
    }
    if (this.barrelMesh) {
      this.barrelMesh.position.z = this.barrelRestZ - this.recoilOffset;
    }
  }

  private computeAimDir(from: Vec3, to: Vec3, out: Vec3): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    out.x = dx / len;
    out.y = dy / len;
    out.z = dz / len;
  }

  dispose(): void {
    this.activeRequest = null;
    this.impactPending = false;
    this.phase = 'idle';
  }
}
