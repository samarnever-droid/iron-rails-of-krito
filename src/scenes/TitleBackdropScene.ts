import * as THREE from 'three';
import type { AABB, Vec3 } from '../game/types';
import type { FlightRingTarget, GrappleAnchorPoint, SupplyStation } from './SceneContract';
import type { IRailScene } from './SceneUtils';
import type { AssetRegistry, LoadedModelInstance } from '../assets/AssetRegistry';
import { DisposableRegistry } from '../core/DisposableRegistry';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { SeededRng } from '../core/SeededRng';

/**
 * Cinematic title-screen backdrop: a slowly drifting canyon vista with ruins,
 * basalt spires and an armored train silhouette. Falls back to procedural props
 * when GLBs are unavailable.
 */
export class TitleBackdropScene implements IRailScene {
  readonly id = 'canyon_rubble' as const;
  readonly opaqueGroup = new THREE.Group();
  readonly vfxGroup = new THREE.Group();
  readonly colliders: AABB[] = [];
  readonly grappleAnchors: GrappleAnchorPoint[] = [];
  readonly flightRings: FlightRingTarget[] = [];
  readonly supplyStations: SupplyStation[] = [];
  readonly arenaRadius = 120;
  readonly spawnPoint: Vec3 = { x: 0, y: 0, z: 30 };
  readonly spawnYaw = Math.PI;

  private readonly assets: AssetRegistry;
  private readonly disposables = new DisposableRegistry();
  private readonly namedObjects = new Map<string, THREE.Object3D>();
  private readonly models: LoadedModelInstance[] = [];
  private readonly drifters: THREE.Mesh[] = [];
  private readonly driftSeeds: number[] = [];
  private disposed = false;

  constructor(assets: AssetRegistry, _bus: EventBus<GameEventMap>, rng: SeededRng) {
    this.assets = assets;
    this.opaqueGroup.name = 'TitleBackdrop_Opaque';
    this.vfxGroup.name = 'TitleBackdrop_Vfx';

    const ground = new THREE.Mesh(
      this.disposables.track(new THREE.PlaneGeometry(400, 400)),
      this.assets.materials.getMaterial('groundContact'),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.opaqueGroup.add(ground);

    const rock = this.assets.materials.getMaterial('garrisonStone');
    for (let i = 0; i < 9; i++) {
      const h = rng.range(18, 44);
      const spire = new THREE.Mesh(
        this.disposables.track(new THREE.CylinderGeometry(rng.range(3, 5), rng.range(7, 11), h, 7)),
        rock,
      );
      const side = i % 2 === 0 ? -1 : 1;
      spire.position.set(side * rng.range(28, 80), h * 0.5, -rng.range(10, 110));
      spire.castShadow = true;
      this.opaqueGroup.add(spire);
    }

    // Drifting ash motes
    const ashGeo = this.disposables.track(new THREE.SphereGeometry(0.08, 5, 4));
    const ashMat = this.disposables.track(
      new THREE.MeshBasicMaterial({ color: 0xc9a98a, transparent: true, opacity: 0.55 }),
    );
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(ashGeo, ashMat);
      m.position.set(rng.range(-40, 40), rng.range(1, 22), rng.range(-60, 30));
      this.vfxGroup.add(m);
      this.drifters.push(m);
      this.driftSeeds.push(rng.range(0, Math.PI * 2));
    }
  }

  async load(): Promise<void> {
    if (this.disposed) return;
    const settled = await Promise.allSettled([
      this.assets.loadModel('canyon_ruins', { cloneMaterials: false }),
      this.assets.loadModel('armored_train', { cloneMaterials: false }),
    ]);
    const [ruinsR, trainR] = settled;
    const loaded: LoadedModelInstance[] = [];
    if (ruinsR.status === 'fulfilled') loaded.push(ruinsR.value);
    if (trainR.status === 'fulfilled') loaded.push(trainR.value);
    if (this.disposed) {
      for (const m of loaded) m.dispose();
      return;
    }
    if (ruinsR.status === 'fulfilled') {
      const r = ruinsR.value;
      r.root.position.set(0, 0, -30);
      this.opaqueGroup.add(r.root);
      this.namedObjects.set('ruins', r.root);
      this.models.push(r);
    }
    if (trainR.status === 'fulfilled') {
      const t = trainR.value;
      t.root.position.set(-26, 0.4, -36);
      t.root.rotation.y = Math.PI * 0.5;
      this.opaqueGroup.add(t.root);
      this.namedObjects.set('train', t.root);
      this.models.push(t);
    }
  }

  getNamedObject(name: string): THREE.Object3D | null {
    return this.namedObjects.get(name) ?? null;
  }

  update(_dt: number, elapsed: number): void {
    for (let i = 0; i < this.drifters.length; i++) {
      const m = this.drifters[i];
      const s = this.driftSeeds[i];
      m.position.x += Math.sin(elapsed * 0.3 + s) * 0.004 + 0.01;
      m.position.y += Math.cos(elapsed * 0.4 + s) * 0.003 - 0.002;
      if (m.position.x > 40) m.position.x = -40;
      if (m.position.y < 0.5) m.position.y = 22;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const m of this.models) m.dispose();
    this.models.length = 0;
    this.disposables.disposeAll();
    this.namedObjects.clear();
    this.drifters.length = 0;
    if (this.opaqueGroup.parent) this.opaqueGroup.parent.remove(this.opaqueGroup);
    if (this.vfxGroup.parent) this.vfxGroup.parent.remove(this.vfxGroup);
    this.opaqueGroup.clear();
    this.vfxGroup.clear();
  }
}
