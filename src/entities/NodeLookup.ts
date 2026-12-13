import * as THREE from 'three';
import type { Vec3 } from '../game/types';

/**
 * Resilient node lookup across Blender GLBs and procedural fallbacks.
 * Tries exact map lookup first, then case-insensitive exact match, then pattern/substring match.
 */
export function findNodeByPattern(
  root: THREE.Object3D,
  patterns: readonly (string | RegExp)[],
  indexedNodes?: ReadonlyMap<string, THREE.Object3D>,
): THREE.Object3D | null {
  if (indexedNodes) {
    for (let i = 0; i < patterns.length; i++) {
      const p = patterns[i];
      if (typeof p === 'string') {
        const direct = indexedNodes.get(p);
        if (direct) return direct;
      }
    }
    for (let i = 0; i < patterns.length; i++) {
      const p = patterns[i];
      if (typeof p === 'string') {
        const lower = p.toLowerCase();
        for (const [key, obj] of indexedNodes.entries()) {
          if (key.toLowerCase() === lower) return obj;
        }
      } else {
        for (const [key, obj] of indexedNodes.entries()) {
          if (p.test(key)) return obj;
        }
      }
    }
  }

  // Fallback full traversal if not found in index or index not provided
  for (let i = 0; i < patterns.length; i++) {
    const p = patterns[i];
    let found: THREE.Object3D | null = null;
    root.traverse((obj) => {
      if (found) return;
      if (typeof p === 'string') {
        if (obj.name === p || obj.name.toLowerCase() === p.toLowerCase()) {
          found = obj;
        }
      } else if (p.test(obj.name)) {
        found = obj;
      }
    });
    if (found) return found;
  }

  // Substring fallback for Blender duplicate suffixes like "CannonBarrel.001"
  for (let i = 0; i < patterns.length; i++) {
    const p = patterns[i];
    if (typeof p !== 'string') continue;
    const lower = p.toLowerCase();
    let found: THREE.Object3D | null = null;
    root.traverse((obj) => {
      if (found) return;
      if (obj.name.toLowerCase().includes(lower)) {
        found = obj;
      }
    });
    if (found) return found;
  }

  return null;
}

/**
 * Collects all nodes matching a prefix or RegExp (e.g. `FallingBeam_0..2` or `Plate_0..5`).
 */
export function findAllNodesByPattern(
  root: THREE.Object3D,
  pattern: RegExp,
): THREE.Object3D[] {
  const results: THREE.Object3D[] = [];
  root.traverse((obj) => {
    if (pattern.test(obj.name)) {
      results.push(obj);
    }
  });
  results.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return results;
}

const _tmpV3 = new THREE.Vector3();

/**
 * Extracts the world-space position of an optional socket/node, falling back cleanly
 * to a local offset relative to `fallbackRoot`.
 */
export function getNodeWorldPosition(
  node: THREE.Object3D | null,
  fallbackRoot: THREE.Object3D,
  fallbackLocalOffset: Vec3,
  out: Vec3 = { x: 0, y: 0, z: 0 },
): Vec3 {
  if (node) {
    node.updateWorldMatrix(true, false);
    node.getWorldPosition(_tmpV3);
  } else {
    fallbackRoot.updateWorldMatrix(true, false);
    _tmpV3.set(fallbackLocalOffset.x, fallbackLocalOffset.y, fallbackLocalOffset.z);
    fallbackRoot.localToWorld(_tmpV3);
  }
  out.x = _tmpV3.x;
  out.y = _tmpV3.y;
  out.z = _tmpV3.z;
  return out;
}

/**
 * Computes an animation clip matching any of the candidate clip name patterns.
 */
export function findAnimationClip(
  clips: readonly THREE.AnimationClip[],
  candidates: readonly string[],
): THREE.AnimationClip | null {
  if (clips.length === 0) return null;
  for (let i = 0; i < candidates.length; i++) {
    const target = candidates[i].toLowerCase();
    const exact = clips.find((c) => c.name.toLowerCase() === target);
    if (exact) return exact;
  }
  for (let i = 0; i < candidates.length; i++) {
    const target = candidates[i].toLowerCase();
    const partial = clips.find((c) => c.name.toLowerCase().includes(target));
    if (partial) return partial;
  }
  return null;
}
