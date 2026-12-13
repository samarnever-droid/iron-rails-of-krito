import * as THREE from 'three';

export interface DisposableLike {
  dispose(): void;
}

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'bumpMap',
  'alphaMap',
  'displacementMap',
  'lightMap',
  'envMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
] as const;

export interface DisposeObjectOptions {
  /** Whether to dispose geometries found on meshes/lines/points. Default: true. */
  geometries?: boolean;
  /** Whether to dispose materials found on meshes/lines/points. Default: true. */
  materials?: boolean;
  /** Whether to dispose textures referenced by disposed materials. Default: false (shared textures stay cached). */
  textures?: boolean;
  /** Optional skip predicate for shared assets managed by MaterialLibrary / AssetRegistry. */
  isShared?: (resource: unknown) => boolean;
}

export function disposeMaterial(
  material: THREE.Material,
  options: Pick<DisposeObjectOptions, 'textures' | 'isShared'> = {},
): void {
  if (options.isShared?.(material)) return;
  if (options.textures) {
    const record = material as unknown as Record<string, unknown>;
    for (let i = 0; i < TEXTURE_SLOTS.length; i++) {
      const tex = record[TEXTURE_SLOTS[i]];
      if (tex instanceof THREE.Texture && !options.isShared?.(tex)) {
        tex.dispose();
      }
    }
  }
  material.dispose();
}

/**
 * Traverses a Three.js Object3D subtree and disposes owned GPU resources cleanly.
 * By default skips textures so shared PBR textures owned by MaterialLibrary are never invalidated prematurely.
 */
export function disposeObject3D(
  root: THREE.Object3D,
  options: DisposeObjectOptions = {},
): { geometries: number; materials: number } {
  const disposeGeo = options.geometries ?? true;
  const disposeMat = options.materials ?? true;
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();

  root.traverse((node) => {
    const renderable = node as THREE.Mesh | THREE.Line | THREE.Points | THREE.Sprite;
    if (disposeGeo && 'geometry' in renderable && renderable.geometry instanceof THREE.BufferGeometry) {
      const geo = renderable.geometry;
      if (!seenGeos.has(geo) && !options.isShared?.(geo)) {
        seenGeos.add(geo);
        geo.dispose();
      }
    }
    if (disposeMat && 'material' in renderable && renderable.material) {
      const matField = renderable.material;
      if (Array.isArray(matField)) {
        for (let i = 0; i < matField.length; i++) {
          const mat = matField[i];
          if (mat && !seenMats.has(mat) && !options.isShared?.(mat)) {
            seenMats.add(mat);
            disposeMaterial(mat, options);
          }
        }
      } else if (!seenMats.has(matField) && !options.isShared?.(matField)) {
        seenMats.add(matField);
        disposeMaterial(matField, options);
      }
    }
  });

  if (root.parent) {
    root.parent.remove(root);
  }
  root.clear();

  return { geometries: seenGeos.size, materials: seenMats.size };
}

/**
 * Scoped resource registry that tracks geometries, materials, textures, render targets,
 * Object3D trees, and custom disposables so scene/system teardowns leak zero GPU memory.
 */
export class DisposableRegistry {
  private readonly disposables = new Set<DisposableLike>();
  private readonly objectRoots = new Set<{ root: THREE.Object3D; options: DisposeObjectOptions }>();
  private readonly sharedResources = new WeakSet<object>();
  private readonly cleanupFns: Array<() => void> = [];

  markShared<T extends object>(resource: T): T {
    this.sharedResources.add(resource);
    return resource;
  }

  isShared(resource: unknown): boolean {
    return typeof resource === 'object' && resource !== null && this.sharedResources.has(resource);
  }

  track<T extends DisposableLike>(resource: T): T {
    this.disposables.add(resource);
    return resource;
  }

  trackObject3D<T extends THREE.Object3D>(root: T, options: DisposeObjectOptions = {}): T {
    this.objectRoots.add({ root, options });
    return root;
  }

  trackCleanup(fn: () => void): void {
    this.cleanupFns.push(fn);
  }

  untrack(resource: DisposableLike): void {
    this.disposables.delete(resource);
  }

  get trackedCount(): number {
    return this.disposables.size + this.objectRoots.size + this.cleanupFns.length;
  }

  disposeAll(): void {
    for (let i = this.cleanupFns.length - 1; i >= 0; i--) {
      try {
        this.cleanupFns[i]();
      } catch {
        // Keep tearing down remaining resources even if one cleanup throws
      }
    }
    this.cleanupFns.length = 0;

    for (const entry of this.objectRoots) {
      disposeObject3D(entry.root, {
        ...entry.options,
        isShared: (res) => this.isShared(res) || Boolean(entry.options.isShared?.(res)),
      });
    }
    this.objectRoots.clear();

    for (const resource of this.disposables) {
      if (!this.isShared(resource)) {
        try {
          resource.dispose();
        } catch {
          // Ignore double-dispose errors
        }
      }
    }
    this.disposables.clear();
  }
}
