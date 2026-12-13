import * as THREE from 'three';
import type { AABB, SceneEnvironmentId, Vec3 } from '../game/types';

export interface GrappleAnchorPoint {
  position: Vec3;
  kind: 'tower' | 'beam' | 'cliff' | 'crane' | 'wall';
}

export interface FlightRingTarget {
  id: string;
  position: Vec3;
  normal: Vec3;
  radius: number;
  mesh: THREE.Object3D;
  passed: boolean;
}

export interface SupplyStation {
  id: string;
  position: Vec3;
  radius: number;
  mesh: THREE.Object3D;
}

export interface IGameScene {
  readonly id: SceneEnvironmentId;
  readonly opaqueGroup: THREE.Group;
  readonly vfxGroup: THREE.Group;
  readonly colliders: AABB[];
  readonly grappleAnchors: GrappleAnchorPoint[];
  readonly flightRings: FlightRingTarget[];
  readonly supplyStations: SupplyStation[];
  readonly arenaRadius: number;
  readonly spawnPoint: Vec3;
  readonly spawnYaw: number;

  /** Named interactive actors/props inside the scene (e.g. 'almirah', 'lantern', 'trainDoor', 'cannonTurret_0') */
  getNamedObject(name: string): THREE.Object3D | null;
  /** Per-frame scene ambient animation (swaying lantern, scrolling canyon cliffs outside train, beam fall, flags) */
  update(dt: number, elapsed: number): void;
  /** Strictly traverses and disposes ALL scene-owned geometries, cloned materials, and lights */
  dispose(): void;
}
