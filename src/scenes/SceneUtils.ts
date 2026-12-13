import * as THREE from 'three';
import type { AABB, Vec3 } from '../game/types';
import type { ActorPoseCue } from '../story/Act1Script';
import type { IGameScene } from './SceneContract';
import type { HallwayBeamObstacle } from '../game/physics';
import type { RailwayCannonEntity } from '../entities/RailwayCannonEntity';

/**
 * Extended interactive scene hooks implemented by IRON RAILS OF KRITO scenes
 * on top of the canonical `IGameScene` contract from `SceneContract.ts`.
 */
export interface IRailScene extends IGameScene {
  /** Optional asynchronous GLB & actor loading step invoked on chapter load. */
  load?(): Promise<void>;
  /** Applies StoryDirector actor & prop pose cues for cutscenes and QA states. */
  applyStoryPoses?(poses: readonly ActorPoseCue[]): void;
  /** Handles discrete story VFX / choreography cues (`plate_shatter`, `wall_splinter`, etc.). */
  handleStoryCue?(cue: string, position?: Vec3, intensity?: number): void;
  /** Optional hallway obstacles for Scene 1A collapsing hallway escape. */
  getHallwayObstacles?(): HallwayBeamObstacle[];
  /** Optional active armored railway cannon controller for Scene 1B / Scene 3 / Frontier modes. */
  getRailwayCannon?(): RailwayCannonEntity | null;
  /** Optional deterministic QA snapshot override for Section 9.1 test states. */
  applyQaPreset?(stateName: string): void;
}

/**
 * Creates a clean axis-aligned bounding box centered at (cx, bottomY + h/2, cz).
 */
export function makeCenteredAABB(
  cx: number,
  bottomY: number,
  cz: number,
  width: number,
  height: number,
  depth: number,
  opts: { isClimbable?: boolean; isGrappleable?: boolean; tag?: string } = {},
): AABB {
  return {
    minX: cx - width * 0.5,
    maxX: cx + width * 0.5,
    minY: bottomY,
    maxY: bottomY + height,
    minZ: cz - depth * 0.5,
    maxZ: cz + depth * 0.5,
    isClimbable: opts.isClimbable,
    isGrappleable: opts.isGrappleable,
    tag: opts.tag,
  };
}

/**
 * Computes a world-space AABB directly from an Object3D subtree if non-empty.
 */
export function extractObjectAABB(
  obj: THREE.Object3D,
  opts: { isClimbable?: boolean; isGrappleable?: boolean; tag?: string } = {},
): AABB | null {
  obj.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return null;
  return {
    minX: box.min.x,
    maxX: box.max.x,
    minY: box.min.y,
    maxY: box.max.y,
    minZ: box.min.z,
    maxZ: box.max.z,
    isClimbable: opts.isClimbable,
    isGrappleable: opts.isGrappleable,
    tag: opts.tag,
  };
}

/**
 * Builds a repeating textured ground plane with crisp shadows.
 */
export function createTexturedGround(
  size: number,
  material: THREE.MeshStandardMaterial,
  name = 'SceneGround',
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}
